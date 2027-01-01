"""FastAPI backend for the 4DLabs Multi-Project Web3 Hub (Local + Render)."""

import json
import logging
import random
import time
from typing import Any, Literal

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Query, Request, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
import httpx
from eth_account import Account
from pydantic import BaseModel, Field
from web3 import Web3

from adapters import get_adapter, kin as kin_adapter
from adapters.base import BuzzOutcome
from adapters.four_d_labs import PrivyRateLimitError, find_today_onchain_checkins
from adapters.gas_distributor import (
    build_shuffled_gas_plan,
    stream_shuffled_gas_transfers,
)
from adapters.titanx import (
    TitanXApiError,
    TitanXClient,
    close_market_position,
    ensure_wallet_session,
    run_wallet_trade_cycle,
)
from auth import AuthUser, require_allowed_user
from balances import fetch_bsc_balances_usdt
from config import get_settings
from store import (
    clear_kin_session,
    clear_titanx_session,
    collect_pending_reminders,
    create_manual_profile,
    create_project,
    delete_profile,
    delete_profile_private_key,
    get_analysis_overview,
    get_decrypted_key_for_buzz,
    get_decrypted_kin_refresh_token,
    get_decrypted_kin_token,
    get_kin_state,
    get_project_workspace,
    get_titanx_session_bundle,
    import_profiles_csv,
    list_all_profiles,
    list_global_history,
    list_linked_kin_users,
    list_projects,
    record_buzz_result,
    record_kin_history,
    record_titanx_history,
    save_kin_session,
    save_titanx_session_bundle,
    sync_titanx_account_stats,
    sync_verified_checkin,
    touch_user_and_seed_defaults,
    update_kin_state,
    update_profile_details,
)

settings = get_settings()

app = FastAPI(title="Web3 Project Hub API", version="1.0.0")
app.add_middleware(GZipMiddleware, minimum_size=500)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    return JSONResponse(
        status_code=500,
        content={"detail": f"Server error: {str(exc)}"},
    )


class CreateProjectRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=60)
    slug: str | None = None
    description: str = ""
    chain: str = "BSC Mainnet"
    contract_address: str = ""
    adapter: str = "custom"
    default_region: str = "ASN"
    points_per_checkin: int = 5
    reminder_enabled: bool = True
    reminder_hour_utc: int = 2
    enroll_existing_profiles: bool = True


class UpdateProfileRequest(BaseModel):
    profile_name: str | None = None
    chrome_dir: str | None = None
    email: str | None = None
    discord_name: str | None = None
    twitter_name: str | None = None
    metamask_address: str | None = None
    phantom_address: str | None = None
    private_key: str | None = None
    auto_derive_address: bool = False


class CreateManualProfileRequest(BaseModel):
    profile_name: str = Field(..., min_length=1, max_length=60)
    chrome_dir: str = ""
    email: str = ""
    discord_name: str = ""
    twitter_name: str = ""
    metamask_address: str = ""
    phantom_address: str = ""
    private_key: str = ""
    auto_derive_address: bool = False
    project_slug: str | None = None


class ReferralBatch(BaseModel):
    referral_code: str = Field(min_length=1, max_length=128, pattern=r"^\S+$")
    wallet_count: int = Field(strict=True, ge=1, le=10)


@app.post("/api/referral/bulk-create-and-buzz")
def bulk_create_and_buzz(body: ReferralBatch, user: AuthUser = Depends(require_allowed_user)):
    """Create locally tagged wallets. Success covers Buzz and storage only."""
    slug = "4dlabs"
    touch_user_and_seed_defaults(user.uid, user.email, user.name)
    project = get_project_workspace(user.uid, slug)["project"]
    adapter = get_adapter(slug)
    if adapter is None or project.get("adapter") != slug:
        raise HTTPException(503, "4DLabs Buzz is unavailable.")

    wallets = []
    history_saved = True
    for _ in range(body.wallet_count):
        account = Account.create()
        address = account.address
        name = f"Referral {address}"
        try:
            profile = create_manual_profile(user.uid, {
                "profile_name": name, "metamask_address": address,
                "private_key": account.key.hex(), "referral_id": body.referral_code,
            }, slug)
        except Exception:
            break

        region = project.get("default_region") or "ASN"
        try:
            result = adapter.perform_buzz(
                private_key=account.key.hex(), expected_address=address,
                region=region, points_per_checkin=int(project.get("points_per_checkin") or 5),
            )
        except Exception:
            result = BuzzOutcome("Failed", region, "", "0", 0, "Check-in could not be confirmed.")

        gas_error = result.status == "Failed" and any(
            reason in (result.error or "").lower()
            for reason in ("insufficient funds", "insufficient gas", "insufficient balance")
        )
        wallets.append({
            "address": address, "referral_id": body.referral_code,
            "tx_hash": result.tx_hash or None,
            "status": "Insufficient Gas" if gas_error else result.status,
        })
        try:
            record_buzz_result(
                user.uid, slug, profile["id"], name, address, result.status,
                result.region, result.tx_hash, result.fee_bnb, result.score_delta,
                "Insufficient Gas" if gas_error else result.error,
            )
        except Exception:
            history_saved = False
    return {
        "success": len(wallets) == body.wallet_count and history_saved
        and all(w["status"] == "Success" for w in wallets),
        "created_wallets": wallets, "history_saved": history_saved,
        "referral_submitted": False,
    }


class BuzzRequest(BaseModel):
    profile_id: str | None = None
    profile_ids: list[str] | None = None
    region: str | None = None


class GasPreviewRequest(BaseModel):
    project_slug: str = "4dlabs"
    funding_private_key: str = Field(..., min_length=16)
    min_bnb: str = "0.00010"
    max_bnb: str = "0.00018"
    skip_above_bnb: str = "0.00008"
    profile_ids: list[str] | None = None
    mode: Literal["jumbled"] = "jumbled"


class GasPlanItem(BaseModel):
    hop_id: str = ""
    depth: int = 1
    from_profile_id: str = "__funding__"
    from_profile: str = "Funding Wallet"
    from_address: str = ""
    profile_id: str = ""
    profile_name: str = ""
    address: str
    keep_bnb: str = ""
    send_bnb: str


class GasSendRequest(BaseModel):
    project_slug: str = "4dlabs"
    funding_private_key: str = Field(..., min_length=16)
    plan: list[GasPlanItem] | None = None
    min_bnb: str = "0.00010"
    max_bnb: str = "0.00018"
    skip_above_bnb: str = "0.00008"
    min_delay: float = 1.0
    max_delay: float = 2.5
    profile_ids: list[str] | None = None
    mode: Literal["jumbled"] = "jumbled"


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/me")
def get_me(user: AuthUser = Depends(require_allowed_user)) -> dict[str, Any]:
    touch_user_and_seed_defaults(user.uid, user.email, user.name)
    return {
        "uid": user.uid,
        "email": user.email,
        "name": user.name,
        "picture": user.picture,
    }


@app.get("/api/projects")
def api_list_projects(user: AuthUser = Depends(require_allowed_user)) -> dict[str, Any]:
    touch_user_and_seed_defaults(user.uid, user.email, user.name)
    return {"projects": list_projects(user.uid)}


@app.post("/api/projects", status_code=status.HTTP_201_CREATED)
def api_create_project(
    body: CreateProjectRequest,
    user: AuthUser = Depends(require_allowed_user),
) -> dict[str, Any]:
    try:
        project = create_project(user.uid, body.model_dump())
        return {"project": project}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/projects/{slug}")
def api_get_project(
    slug: str,
    user: AuthUser = Depends(require_allowed_user),
) -> dict[str, Any]:
    try:
        return get_project_workspace(user.uid, slug)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/projects/{slug}/import-csv")
async def api_import_csv(
    slug: str,
    chrome_profiles: UploadFile | None = File(default=None),
    metamask_csv: UploadFile | None = File(default=None),
    discord_csv: UploadFile | None = File(default=None),
    twitter_csv: UploadFile | None = File(default=None),
    private_keys_csv: UploadFile | None = File(default=None),
    chrome_profiles_text: str | None = Form(default=None),
    auto_derive_address: bool = Form(default=False),
    user: AuthUser = Depends(require_allowed_user),
) -> dict[str, Any]:
    chrome_text: str | None = None
    if chrome_profiles is not None:
        chrome_text = (await chrome_profiles.read()).decode("utf-8-sig", errors="replace")
    elif chrome_profiles_text:
        chrome_text = chrome_profiles_text

    mm_text = (
        (await metamask_csv.read()).decode("utf-8-sig", errors="replace")
        if metamask_csv is not None
        else None
    )
    disc_text = (
        (await discord_csv.read()).decode("utf-8-sig", errors="replace")
        if discord_csv is not None
        else None
    )
    tw_text = (
        (await twitter_csv.read()).decode("utf-8-sig", errors="replace")
        if twitter_csv is not None
        else None
    )
    pk_text = (
        (await private_keys_csv.read()).decode("utf-8-sig", errors="replace")
        if private_keys_csv is not None
        else None
    )

    try:
        summary = import_profiles_csv(
            user.uid,
            slug,
            chrome_profiles_csv=chrome_text,
            metamask_csv=mm_text,
            discord_csv=disc_text,
            twitter_csv=tw_text,
            private_keys_csv=pk_text,
            auto_derive_address=auto_derive_address,
        )
        return summary
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/profiles")
def api_list_profiles(user: AuthUser = Depends(require_allowed_user)) -> dict[str, Any]:
    touch_user_and_seed_defaults(user.uid, user.email, user.name)
    return {"profiles": list_all_profiles(user.uid)}


@app.get("/api/wallets/balances")
def api_wallet_balances(
    slug: str | None = Query(default=None),
    refresh: bool = Query(default=False),
    user: AuthUser = Depends(require_allowed_user),
) -> dict[str, Any]:
    try:
        if slug:
            rows = get_project_workspace(user.uid, slug).get("accounts", [])
        else:
            rows = list_all_profiles(user.uid)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    addrs = [str(r.get("metamask_address") or "") for r in rows if r.get("metamask_address")]
    return fetch_bsc_balances_usdt(addrs, force_refresh=refresh)


@app.post("/api/profiles", status_code=status.HTTP_201_CREATED)
def api_create_manual_profile(
    body: CreateManualProfileRequest,
    user: AuthUser = Depends(require_allowed_user),
) -> dict[str, Any]:
    try:
        profile = create_manual_profile(
            user.uid, body.model_dump(), project_slug=body.project_slug
        )
        return {"profile": profile}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/projects/{slug}/profiles", status_code=status.HTTP_201_CREATED)
def api_create_project_profile(
    slug: str,
    body: CreateManualProfileRequest,
    user: AuthUser = Depends(require_allowed_user),
) -> dict[str, Any]:
    try:
        profile = create_manual_profile(user.uid, body.model_dump(), project_slug=slug)
        return {"profile": profile}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.delete("/api/profiles/{profile_id}")
def api_delete_profile(
    profile_id: str,
    user: AuthUser = Depends(require_allowed_user),
) -> dict[str, str]:
    try:
        delete_profile(user.uid, profile_id)
        return {"deleted": profile_id}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.get("/api/history")
def api_global_history(
    limit: int = Query(default=200, ge=1, le=500),
    user: AuthUser = Depends(require_allowed_user),
) -> dict[str, Any]:
    return {"history": list_global_history(user.uid, limit=limit)}


@app.get("/api/analysis")
def api_analysis_overview(
    user: AuthUser = Depends(require_allowed_user),
) -> dict[str, Any]:
    touch_user_and_seed_defaults(user.uid, user.email, user.name)
    return get_analysis_overview(user.uid)


@app.put("/api/profiles/{profile_id}")
def api_update_profile(
    profile_id: str,
    body: UpdateProfileRequest,
    user: AuthUser = Depends(require_allowed_user),
) -> dict[str, Any]:
    try:
        profile = update_profile_details(user.uid, profile_id, body.model_dump())
        return {"profile": profile}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.delete("/api/profiles/{profile_id}/key")
def api_delete_profile_key(
    profile_id: str,
    user: AuthUser = Depends(require_allowed_user),
) -> dict[str, Any]:
    try:
        profile = delete_profile_private_key(user.uid, profile_id)
        return {"profile": profile}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


def _select_target_accounts(
    workspace: dict[str, Any],
    slug: str,
    target_profile_id: str | None,
    target_profile_ids: list[str] | None,
) -> list[dict[str, Any]]:
    accounts = workspace["accounts"]
    if target_profile_id:
        accounts = [a for a in accounts if a["id"] == target_profile_id]
        if not accounts:
            raise KeyError(f"Profile '{target_profile_id}' is not enrolled in '{slug}'.")
        return accounts
    if target_profile_ids:
        wanted = set(target_profile_ids)
        accounts = [a for a in accounts if a["id"] in wanted]
        if not accounts:
            raise KeyError("None of the selected profiles are enrolled in this project.")
        return accounts
    return [a for a in accounts if a.get("enabled", True)]


def _execute_verify_sequence(
    uid: str,
    slug: str,
    target_profile_id: str | None,
    target_profile_ids: list[str] | None,
):
    """Verify via 4DLabs website (MetaMask SIWE) + BSC logs whether wallets checked in today."""
    workspace = get_project_workspace(uid, slug)
    project = workspace["project"]
    accounts = _select_target_accounts(workspace, slug, target_profile_id, target_profile_ids)
    adapter = get_adapter(project.get("adapter", ""))

    total = len(accounts)
    yield {"type": "start", "total": total, "project": project["name"], "mode": "verify"}
    yield {"type": "log", "message": "Connecting to dapp.4dlabs.space & BSC Mainnet..."}

    onchain_today: dict[str, str] | None = None
    if adapter is not None and project.get("adapter") == "4dlabs":
        addrs = [a.get("metamask_address", "") for a in accounts if a.get("metamask_address")]
        if addrs:
            yield {"type": "log", "message": f"Scanning recent BSC check-in logs for {len(addrs)} wallets..."}
            try:
                onchain_today = find_today_onchain_checkins(addrs)
                yield {"type": "log", "message": f"BSC scan complete · {len(onchain_today)} recent check-in(s)"}
            except Exception:
                onchain_today = None
                yield {"type": "log", "message": "BSC scan skipped (RPC busy) · continuing via 4DLabs API"}

    done_count = 0
    pending_count = 0
    unready_count = 0

    for idx, acct in enumerate(accounts, start=1):
        pid = acct["id"]
        pname = acct["profile_name"]
        mm_addr = (acct.get("metamask_address") or "").strip()

        yield {
            "type": "progress",
            "index": idx,
            "total": total,
            "profile_id": pid,
            "profile_name": pname,
            "metamask_address": mm_addr,
        }

        if not mm_addr or not Web3.is_address(mm_addr) or not acct.get("has_private_key"):
            unready_count += 1
            yield {
                "type": "result",
                "profile_id": pid,
                "profile_name": pname,
                "status": "Skipped",
                "reason": "Requires both MetaMask public address and private key",
            }
            continue

        try:
            _pdata, pk = get_decrypted_key_for_buzz(uid, pid)
        except Exception as exc:
            unready_count += 1
            yield {
                "type": "result",
                "profile_id": pid,
                "profile_name": pname,
                "status": "Failed",
                "error": f"Failed to decrypt key: {exc}",
            }
            continue

        if not pk:
            unready_count += 1
            yield {
                "type": "result",
                "profile_id": pid,
                "profile_name": pname,
                "status": "Skipped",
                "reason": "Requires both MetaMask public address and private key",
            }
            continue

        if adapter is None or not hasattr(adapter, "verify_checked_in_today"):
            unready_count += 1
            yield {
                "type": "result",
                "profile_id": pid,
                "profile_name": pname,
                "status": "Skipped",
                "reason": f"Live website verification not supported for '{project.get('adapter')}'",
            }
            continue

        try:
            ver = adapter.verify_checked_in_today(pk, mm_addr, onchain_today=onchain_today)
        except PrivyRateLimitError as exc:
            # If on-chain scan already proved today's check-in, avoid blocking on Privy 429.
            onchain_hit = (onchain_today or {}).get(mm_addr.lower(), "")
            if onchain_hit:
                ver = {
                    "checked_in_today": True,
                    "onchain_tx_hash": onchain_hit,
                    "source": "BSC Mainnet",
                }
            else:
                wait_left = min(max(5, exc.retry_after + 2), 90)
                yield {
                    "type": "log",
                    "message": f"Privy rate limit (429) on {pname} · cooling down {wait_left}s...",
                }
                while wait_left > 0:
                    step = min(5, wait_left)
                    time.sleep(step)
                    wait_left -= step
                    if wait_left > 0:
                        yield {
                            "type": "log",
                            "message": f"Waiting for Privy reset ({wait_left}s left)...",
                        }
                    else:
                        yield {"type": "keepalive"}
                try:
                    ver = adapter.verify_checked_in_today(pk, mm_addr, onchain_today=onchain_today)
                except Exception as retry_exc:
                    del pk
                    unready_count += 1
                    yield {
                        "type": "result",
                        "profile_id": pid,
                        "profile_name": pname,
                        "status": "Failed",
                        "error": str(retry_exc),
                    }
                    continue
        except Exception as exc:
            del pk
            unready_count += 1
            yield {
                "type": "result",
                "profile_id": pid,
                "profile_name": pname,
                "status": "Failed",
                "error": str(exc),
            }
            continue
        del pk
        if idx < total:
            time.sleep(0.5)

        sync_verified_checkin(
            uid,
            slug,
            pid,
            checked_in_today=bool(ver.get("checked_in_today")),
            region=ver.get("last_location") or "",
            tx_hash=ver.get("onchain_tx_hash") or "",
            website_score=ver.get("website_score"),
            checkin_score=ver.get("checkin_score"),
            social_score=ver.get("social_score"),
            refer_score=ver.get("refer_score"),
            cumulative_rank=ver.get("cumulative_rank"),
            consecutive_days=ver.get("consecutive_days"),
            profile_name=pname,
            metamask_address=mm_addr,
        )

        if ver.get("checked_in_today"):
            done_count += 1
            yield {
                "type": "result",
                "profile_id": pid,
                "profile_name": pname,
                "metamask_address": mm_addr,
                "status": "VerifiedDone",
                "region": ver.get("last_location") or project.get("default_region", "ASN"),
                "tx_hash": ver.get("onchain_tx_hash") or "",
                "website_score": ver.get("website_score"),
                "checkin_score": ver.get("checkin_score"),
                "social_score": ver.get("social_score"),
                "refer_score": ver.get("refer_score"),
                "cumulative_rank": ver.get("cumulative_rank"),
                "reason": f"Completed today ({ver.get('source', 'dapp.4dlabs.space')})",
            }
        else:
            pending_count += 1
            yield {
                "type": "result",
                "profile_id": pid,
                "profile_name": pname,
                "metamask_address": mm_addr,
                "status": "VerifiedPending",
                "website_score": ver.get("website_score"),
                "checkin_score": ver.get("checkin_score"),
                "social_score": ver.get("social_score"),
                "refer_score": ver.get("refer_score"),
                "cumulative_rank": ver.get("cumulative_rank"),
                "reason": "Not checked in today on dapp.4dlabs.space — ready for Buzz",
            }

    yield {
        "type": "done",
        "mode": "verify",
        "total": total,
        "done_today": done_count,
        "pending_today": pending_count,
        "unready": unready_count,
    }


def _execute_buzz_sequence(
    uid: str,
    slug: str,
    target_profile_id: str | None,
    target_profile_ids: list[str] | None,
    override_region: str | None,
):
    """Yield live progress events while verifying both keys/addresses and avoiding duplicates."""
    workspace = get_project_workspace(uid, slug)
    project = workspace["project"]
    accounts = _select_target_accounts(workspace, slug, target_profile_id, target_profile_ids)

    adapter = get_adapter(project.get("adapter", ""))
    points_per_checkin = int(project.get("points_per_checkin", 5) or 5)
    default_region = override_region or project.get("default_region", "ASN")

    total = len(accounts)
    yield {"type": "start", "total": total, "project": project["name"], "mode": "buzz"}
    yield {"type": "log", "message": f"Booting Buzz engine ({default_region}) · {total} queued"}

    onchain_today: dict[str, str] | None = None
    if adapter is not None and project.get("adapter") == "4dlabs":
        addrs = [a.get("metamask_address", "") for a in accounts if a.get("metamask_address")]
        if addrs:
            yield {"type": "log", "message": f"Scanning recent BSC check-ins for {len(addrs)} wallet(s)..."}
            try:
                onchain_today = find_today_onchain_checkins(addrs)
                yield {"type": "log", "message": f"On-chain scan ready · {len(onchain_today)} already confirmed"}
            except Exception:
                onchain_today = None
                yield {"type": "log", "message": "BSC scan bypassed · verifying per wallet"}

    success_count = 0
    skipped_count = 0
    failed_count = 0
    website_rate_limited = False

    for idx, acct in enumerate(accounts, start=1):
        pid = acct["id"]
        pname = acct["profile_name"]
        mm_addr = (acct.get("metamask_address") or "").strip()

        yield {
            "type": "progress",
            "index": idx,
            "total": total,
            "profile_id": pid,
            "profile_name": pname,
            "metamask_address": mm_addr,
        }

        if acct.get("checked_in_today"):
            skipped_count += 1
            yield {
                "type": "result",
                "profile_id": pid,
                "profile_name": pname,
                "metamask_address": mm_addr,
                "status": "Skipped",
                "reason": "Already checked in today (UTC)",
            }
            continue

        # Strictly require BOTH submitted MetaMask public address and submitted private key.
        if not mm_addr or not Web3.is_address(mm_addr) or not acct.get("has_private_key"):
            skipped_count += 1
            yield {
                "type": "result",
                "profile_id": pid,
                "profile_name": pname,
                "status": "Skipped",
                "reason": "Requires both MetaMask public address and private key",
            }
            continue

        if adapter is None:
            failed_count += 1
            err = f"No automated check-in adapter configured for '{project.get('adapter')}'."
            res = record_buzz_result(
                uid, slug, pid, pname, mm_addr, "Failed", default_region, "", "0", 0, err
            )
            yield {"type": "result", **res}
            continue

        try:
            _pdata, pk = get_decrypted_key_for_buzz(uid, pid)
        except Exception as exc:
            failed_count += 1
            res = record_buzz_result(
                uid,
                slug,
                pid,
                pname,
                mm_addr,
                "Failed",
                default_region,
                "",
                "0",
                0,
                f"Failed to decrypt key: {exc}",
            )
            yield {"type": "result", **res}
            continue

        if not pk:
            skipped_count += 1
            yield {
                "type": "result",
                "profile_id": pid,
                "profile_name": pname,
                "status": "Skipped",
                "reason": "Requires both MetaMask public address and private key",
            }
            continue

        # Ensure private key actually corresponds to the submitted MetaMask public address.
        if Account.from_key(pk).address.lower() != mm_addr.lower():
            del pk
            failed_count += 1
            res = record_buzz_result(
                uid,
                slug,
                pid,
                pname,
                mm_addr,
                "Failed",
                default_region,
                "",
                "0",
                0,
                "Private key does not match submitted MetaMask public address.",
            )
            yield {"type": "result", **res}
            continue

        # Live verification against 4DLabs website (MetaMask SIWE) + BSC today's logs before sending tx.
        if hasattr(adapter, "verify_checked_in_today"):
            onchain_tx = (onchain_today or {}).get(mm_addr.lower(), "")
            if onchain_tx:
                sync_verified_checkin(
                    uid,
                    slug,
                    pid,
                    checked_in_today=True,
                    region=default_region,
                    tx_hash=onchain_tx,
                    profile_name=pname,
                    metamask_address=mm_addr,
                )
                del pk
                skipped_count += 1
                yield {
                    "type": "result",
                    "profile_id": pid,
                    "profile_name": pname,
                    "metamask_address": mm_addr,
                    "status": "Skipped",
                    "reason": "Verified on BSC Mainnet: already checked in today",
                }
                continue

            if not website_rate_limited:
                try:
                    ver = adapter.verify_checked_in_today(pk, mm_addr, onchain_today=onchain_today)
                    if ver.get("checked_in_today"):
                        sync_verified_checkin(
                            uid,
                            slug,
                            pid,
                            checked_in_today=True,
                            region=ver.get("last_location") or default_region,
                            tx_hash=ver.get("onchain_tx_hash") or "",
                            website_score=ver.get("website_score"),
                            checkin_score=ver.get("checkin_score"),
                            social_score=ver.get("social_score"),
                            refer_score=ver.get("refer_score"),
                            cumulative_rank=ver.get("cumulative_rank"),
                            consecutive_days=ver.get("consecutive_days"),
                            profile_name=pname,
                            metamask_address=mm_addr,
                        )
                        del pk
                        skipped_count += 1
                        yield {
                            "type": "result",
                            "profile_id": pid,
                            "profile_name": pname,
                            "metamask_address": mm_addr,
                            "status": "Skipped",
                            "reason": f"Verified on {ver.get('source', 'dapp.4dlabs.space')}: already checked in today",
                        }
                        continue
                except PrivyRateLimitError:
                    # Privy SIWE rate-limited (6 logins/min); fall through to on-chain Buzz instead of skipping remaining wallets.
                    website_rate_limited = True
                    yield {
                        "type": "log",
                        "message": "Privy limit reached · switching to direct BSC on-chain check-in",
                    }
                except Exception:
                    # Transient website error; fall through to on-chain Buzz since Firestore + onchain_today already checked.
                    pass

        yield {
            "type": "log",
            "message": f"Signing checkIn({acct.get('region') or default_region}) for {pname}...",
        }
        outcome = adapter.perform_buzz(
            private_key=pk,
            expected_address=mm_addr,
            region=acct.get("region") or default_region,
            points_per_checkin=points_per_checkin,
        )
        del pk

        if outcome.status == "Skipped":
            skipped_count += 1
            sync_verified_checkin(
                uid,
                slug,
                pid,
                checked_in_today=True,
                region=outcome.region or default_region,
                profile_name=pname,
                metamask_address=mm_addr,
            )
            yield {
                "type": "result",
                "profile_id": pid,
                "profile_name": pname,
                "metamask_address": mm_addr,
                "status": "Skipped",
                "reason": outcome.error or "Already checked in today",
            }
            continue

        res = record_buzz_result(
            uid,
            slug,
            pid,
            pname,
            mm_addr,
            outcome.status,
            outcome.region,
            outcome.tx_hash,
            outcome.fee_bnb,
            outcome.score_delta,
            outcome.error,
        )
        if outcome.status == "Success":
            success_count += 1
        else:
            failed_count += 1

        yield {"type": "result", **res}

    yield {
        "type": "done",
        "mode": "buzz",
        "total": total,
        "success": success_count,
        "skipped": skipped_count,
        "failed": failed_count,
    }


@app.post("/api/projects/{slug}/verify")
def api_verify_project(
    slug: str,
    body: BuzzRequest,
    stream: bool = Query(default=True),
    user: AuthUser = Depends(require_allowed_user),
):
    try:
        get_project_workspace(user.uid, slug)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    if stream:
        def event_stream():
            try:
                for event in _execute_verify_sequence(
                    user.uid, slug, body.profile_id, body.profile_ids
                ):
                    if event.get("type") == "keepalive":
                        yield ": keepalive\n\n"
                    else:
                        yield f"data: {json.dumps(event)}\n\n"
            except Exception as exc:
                yield f"data: {json.dumps({'type': 'error', 'detail': str(exc)})}\n\n"

        return StreamingResponse(event_stream(), media_type="text/event-stream")

    events = [
        e for e in _execute_verify_sequence(user.uid, slug, body.profile_id, body.profile_ids)
        if e.get("type") != "keepalive"
    ]
    return {"events": events}


@app.post("/api/projects/{slug}/buzz")
def api_buzz_project(
    slug: str,
    body: BuzzRequest,
    stream: bool = Query(default=True),
    user: AuthUser = Depends(require_allowed_user),
):
    try:
        # Validate project exists before opening stream
        get_project_workspace(user.uid, slug)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    if stream:
        def event_stream():
            try:
                for event in _execute_buzz_sequence(
                    user.uid, slug, body.profile_id, body.profile_ids, body.region
                ):
                    yield f"data: {json.dumps(event)}\n\n"
            except Exception as exc:
                yield f"data: {json.dumps({'type': 'error', 'detail': str(exc)})}\n\n"

        return StreamingResponse(event_stream(), media_type="text/event-stream")

    events = list(
        _execute_buzz_sequence(
            user.uid, slug, body.profile_id, body.profile_ids, body.region
        )
    )
    return {"events": events}


class TitanXLoginRequest(BaseModel):
    profile_id: str | None = None
    profile_ids: list[str] | None = None
    force_relogin: bool = False


class TitanXTradeRequest(BaseModel):
    profile_id: str | None = None
    profile_ids: list[str] | None = None
    markets: list[str] = Field(
        default_factory=lambda: ["BTC-USDCX", "ETH-USDCX", "SOL-USDCX", "CC-USDCX"],
        min_length=1,
    )
    min_leverage: int = Field(default=5, ge=1, le=20)
    max_leverage: int = Field(default=15, ge=1, le=20)
    size_pct_min: float = Field(default=80.0, ge=5.0, le=99.0)
    size_pct_max: float = Field(default=96.0, ge=5.0, le=99.0)
    min_hold_sec: float = Field(default=10.0, ge=0.0, le=3600.0)
    max_hold_sec: float = Field(default=45.0, ge=0.0, le=3600.0)
    trades_per_wallet: int = Field(default=2, ge=1, le=50)
    daily_volume_target: float = Field(default=0.0, ge=0.0)
    min_balance_usdcx: float = Field(default=25.0, ge=0.0)
    slippage_bps: int = Field(default=80, ge=5, le=500)
    min_wallet_delay_sec: float = Field(default=1.5, ge=0.0, le=300.0)
    max_wallet_delay_sec: float = Field(default=5.0, ge=0.0, le=300.0)
    shuffled: bool = True


class TitanXCloseRequest(BaseModel):
    profile_id: str | None = None
    profile_ids: list[str] | None = None
    slippage_bps: int = Field(default=100, ge=5, le=500)


def _require_titanx_workspace(uid: str, slug: str) -> dict[str, Any]:
    workspace = get_project_workspace(uid, slug)
    if workspace["project"].get("adapter") != "titanx":
        raise HTTPException(status_code=400, detail=f"Project '{slug}' is not a TitanX workspace.")
    return workspace


def _login_and_prepare_titanx(
    uid: str,
    slug: str,
    acct: dict[str, Any],
    *,
    force_relogin: bool = False,
) -> tuple[TitanXClient, dict[str, Any], dict[str, Any]]:
    pid = acct["id"]
    mm_addr = (acct.get("metamask_address") or "").strip()
    if not mm_addr or not Web3.is_address(mm_addr) or not acct.get("has_private_key"):
        raise ValueError("Requires both MetaMask public address and private key.")

    _pdata, pk = get_decrypted_key_for_buzz(uid, pid)
    if not pk:
        raise ValueError("Private key not configured.")

    cached = None if force_relogin else get_titanx_session_bundle(uid, slug, pid)
    client = TitanXClient()
    try:
        bundle, meta = ensure_wallet_session(
            client,
            pk,
            mm_addr,
            cached_bundle=cached,
        )
    except Exception:
        client.close()
        raise
    finally:
        del pk

    save_titanx_session_bundle(
        uid,
        slug,
        pid,
        session_id=bundle["session_id"],
        session_priv_hex=bundle["session_priv_hex"],
        expires_at=bundle["expires_at"],
        account_id=bundle["account_id"],
        party=bundle["party"],
    )
    bundle.pop("session_priv_hex", None)
    return client, bundle, meta


def _execute_titanx_login_sync(
    uid: str,
    slug: str,
    body: TitanXLoginRequest,
):
    workspace = _require_titanx_workspace(uid, slug)
    accounts = _select_target_accounts(workspace, slug, body.profile_id, body.profile_ids)

    total = len(accounts)
    yield {"type": "start", "mode": "titanx_login", "total": total, "project": workspace["project"]["name"]}

    ok_count = 0
    fail_count = 0

    for idx, acct in enumerate(accounts, start=1):
        pid = acct["id"]
        pname = acct["profile_name"]
        mm_addr = (acct.get("metamask_address") or "").strip()
        yield {"type": "progress", "index": idx, "total": total, "profile_id": pid, "profile_name": pname}

        client: TitanXClient | None = None
        try:
            client, _bundle, meta = _login_and_prepare_titanx(
                uid,
                slug,
                acct,
                force_relogin=body.force_relogin,
            )
            snap = client.fetch_account_snapshot()
            snap["last_status"] = "Success"
            snap["last_error"] = ""
            sync_titanx_account_stats(uid, slug, pid, snap)

            if meta.get("fresh_login"):
                record_titanx_history(
                    uid,
                    slug,
                    pid,
                    pname,
                    mm_addr,
                    action="login",
                    status="Success",
                    error="",
                )
            ok_count += 1
            yield {
                "type": "result",
                "profile_id": pid,
                "profile_name": pname,
                "status": "Success",
                "balance_usdcx": snap["balance_usdcx"],
                "daily_volume": snap["daily_volume"],
                "total_volume": snap["total_volume"],
                "points_total": snap["points_total"],
                "fresh_login": bool(meta.get("fresh_login")),
            }
        except TitanXApiError as exc:
            fail_count += 1
            if exc.is_cloudflare:
                yield {
                    "type": "error",
                    "detail": "Blocked by Cloudflare WAF on testnet-api.titanx.cc (403). Stopping batch.",
                }
                break
            clear_titanx_session(uid, slug, pid)
            sync_titanx_account_stats(uid, slug, pid, {"last_status": "Failed", "last_error": str(exc)})
            record_titanx_history(uid, slug, pid, pname, mm_addr, action="login", status="Failed", error=str(exc))
            yield {"type": "result", "profile_id": pid, "profile_name": pname, "status": "Failed", "error": str(exc)}
        except Exception as exc:
            fail_count += 1
            clear_titanx_session(uid, slug, pid)
            sync_titanx_account_stats(
                uid,
                slug,
                pid,
                {"last_status": "Failed", "last_error": str(exc)},
            )
            record_titanx_history(
                uid,
                slug,
                pid,
                pname,
                mm_addr,
                action="login",
                status="Failed",
                error=str(exc),
            )
            yield {
                "type": "result",
                "profile_id": pid,
                "profile_name": pname,
                "status": "Failed",
                "error": str(exc),
            }
        finally:
            if client is not None:
                client.close()

    yield {
        "type": "done",
        "mode": "titanx_login",
        "total": total,
        "success": ok_count,
        "skipped": 0,
        "failed": fail_count,
    }


def _execute_titanx_trade(
    uid: str,
    slug: str,
    body: TitanXTradeRequest,
):
    workspace = _require_titanx_workspace(uid, slug)
    accounts = list(_select_target_accounts(workspace, slug, body.profile_id, body.profile_ids))
    if body.shuffled and len(accounts) > 1:
        random.shuffle(accounts)

    min_lev = min(body.min_leverage, body.max_leverage)
    max_lev = max(body.min_leverage, body.max_leverage)
    pct_min = min(body.size_pct_min, body.size_pct_max)
    pct_max = max(body.size_pct_min, body.size_pct_max)
    hold_min = min(body.min_hold_sec, body.max_hold_sec)
    hold_max = max(body.min_hold_sec, body.max_hold_sec)
    delay_min = min(body.min_wallet_delay_sec, body.max_wallet_delay_sec)
    delay_max = max(body.min_wallet_delay_sec, body.max_wallet_delay_sec)

    total = len(accounts)
    yield {"type": "start", "mode": "titanx_trade", "total": total, "project": workspace["project"]["name"]}

    ok_wallets = 0
    skipped_wallets = 0
    fail_wallets = 0

    for idx, acct in enumerate(accounts, start=1):
        pid = acct["id"]
        pname = acct["profile_name"]
        mm_addr = (acct.get("metamask_address") or "").strip()
        yield {"type": "progress", "index": idx, "total": total, "profile_id": pid, "profile_name": pname}

        client: TitanXClient | None = None
        wallet_vol = 0.0
        wallet_trades = 0
        try:
            client, _bundle, _meta = _login_and_prepare_titanx(uid, slug, acct)

            for evt in run_wallet_trade_cycle(
                client,
                markets=body.markets,
                min_leverage=min_lev,
                max_leverage=max_lev,
                size_pct_min=pct_min,
                size_pct_max=pct_max,
                min_hold_sec=hold_min,
                max_hold_sec=hold_max,
                trades_count=body.trades_per_wallet,
                daily_volume_target=body.daily_volume_target,
                min_balance_usdcx=body.min_balance_usdcx,
                slippage_bps=body.slippage_bps,
            ):
                etype = evt["event"]
                if etype in ("trade_open", "trade_close", "cleanup_close"):
                    wallet_vol += float(evt.get("volume_usdcx") or 0)
                    wallet_trades += 1
                    record_titanx_history(
                        uid,
                        slug,
                        pid,
                        pname,
                        mm_addr,
                        action=etype,
                        status="Success",
                        market=evt["market"],
                        side=evt["side"],
                        size=str(evt.get("filled_size") or evt.get("size") or ""),
                        price=str(evt.get("avg_price") or evt.get("price") or ""),
                        volume_usdcx=float(evt.get("volume_usdcx") or 0),
                        fee_usdcx=float(evt.get("fee_usdcx") or 0),
                        order_id=str(evt.get("order_id") or ""),
                    )
                yield {
                    "type": "trade",
                    "profile_id": pid,
                    "profile_name": pname,
                    **evt,
                }

            snap = client.fetch_account_snapshot()
            snap["last_status"] = "Success" if wallet_trades > 0 else "Skipped"
            snap["last_error"] = ""
            if wallet_trades > 0:
                snap["traded_now"] = True
            sync_titanx_account_stats(uid, slug, pid, snap)

            if wallet_trades > 0:
                ok_wallets += 1
                yield {
                    "type": "result",
                    "profile_id": pid,
                    "profile_name": pname,
                    "status": "Success",
                    "wallet_volume": round(wallet_vol, 2),
                    "wallet_trades": wallet_trades,
                    "balance_usdcx": snap["balance_usdcx"],
                    "daily_volume": snap["daily_volume"],
                    "points_total": snap["points_total"],
                }
            else:
                skipped_wallets += 1
                yield {
                    "type": "result",
                    "profile_id": pid,
                    "profile_name": pname,
                    "status": "Skipped",
                    "reason": "Balance below floor or daily volume target already reached",
                }
        except TitanXApiError as exc:
            fail_wallets += 1
            if exc.is_cloudflare:
                yield {
                    "type": "error",
                    "detail": "Blocked by Cloudflare WAF on testnet-api.titanx.cc (403). Stopping batch.",
                }
                break
            sync_titanx_account_stats(uid, slug, pid, {"last_status": "Failed", "last_error": str(exc)})
            record_titanx_history(uid, slug, pid, pname, mm_addr, action="trade_error", status="Failed", error=str(exc))
            yield {"type": "result", "profile_id": pid, "profile_name": pname, "status": "Failed", "error": str(exc)}
        except Exception as exc:
            fail_wallets += 1
            sync_titanx_account_stats(uid, slug, pid, {"last_status": "Failed", "last_error": str(exc)})
            record_titanx_history(
                uid,
                slug,
                pid,
                pname,
                mm_addr,
                action="trade_error",
                status="Failed",
                error=str(exc),
            )
            yield {
                "type": "result",
                "profile_id": pid,
                "profile_name": pname,
                "status": "Failed",
                "error": str(exc),
            }
        finally:
            if client is not None:
                client.close()

        if idx < total and delay_max > 0:
            time.sleep(random.uniform(delay_min, delay_max))

    yield {
        "type": "done",
        "mode": "titanx_trade",
        "total": total,
        "success": ok_wallets,
        "skipped": skipped_wallets,
        "failed": fail_wallets,
    }


def _execute_titanx_close_all(
    uid: str,
    slug: str,
    body: TitanXCloseRequest,
):
    workspace = _require_titanx_workspace(uid, slug)
    accounts = _select_target_accounts(workspace, slug, body.profile_id, body.profile_ids)
    total = len(accounts)
    yield {"type": "start", "mode": "titanx_close", "total": total, "project": workspace["project"]["name"]}

    closed_wallets = 0
    skipped_wallets = 0
    fail_wallets = 0

    for idx, acct in enumerate(accounts, start=1):
        pid = acct["id"]
        pname = acct["profile_name"]
        mm_addr = (acct.get("metamask_address") or "").strip()
        yield {"type": "progress", "index": idx, "total": total, "profile_id": pid, "profile_name": pname}

        client: TitanXClient | None = None
        try:
            client, _bundle, _meta = _login_and_prepare_titanx(uid, slug, acct)

            specs = {m["market"]: m for m in client.get_markets()}
            closed_count = 0
            for pos in client.get_positions():
                pmkt = pos.get("market")
                if pmkt and pmkt in specs and abs(float(pos.get("size") or 0)) > 0:
                    res = close_market_position(client, pmkt, int(specs[pmkt].get("szDecimals") or 0), slippage_bps=body.slippage_bps)
                    if res:
                        closed_count += 1
                        record_titanx_history(
                            uid,
                            slug,
                            pid,
                            pname,
                            mm_addr,
                            action="trade_close",
                            status="Success",
                            market=res["market"],
                            side=res["side"],
                            size=str(res["filled_size"]),
                            price=str(res["avg_price"]),
                            volume_usdcx=res["volume_usdcx"],
                            fee_usdcx=res["fee_usdcx"],
                            order_id=res["order_id"],
                        )
            snap = client.fetch_account_snapshot()
            snap["traded_now"] = closed_count > 0
            snap["last_status"] = "Success" if closed_count > 0 else "Skipped"
            snap["last_error"] = ""
            sync_titanx_account_stats(uid, slug, pid, snap)
            if closed_count > 0:
                closed_wallets += 1
                yield {"type": "result", "profile_id": pid, "profile_name": pname, "status": "Success", "closed_positions": closed_count, "balance_usdcx": snap["balance_usdcx"]}
            else:
                skipped_wallets += 1
                yield {"type": "result", "profile_id": pid, "profile_name": pname, "status": "Skipped", "reason": "No open positions"}
        except TitanXApiError as exc:
            fail_wallets += 1
            if exc.is_cloudflare:
                yield {
                    "type": "error",
                    "detail": "Blocked by Cloudflare WAF on testnet-api.titanx.cc (403). Stopping batch.",
                }
                break
            yield {"type": "result", "profile_id": pid, "profile_name": pname, "status": "Failed", "error": str(exc)}
        except Exception as exc:
            fail_wallets += 1
            yield {"type": "result", "profile_id": pid, "profile_name": pname, "status": "Failed", "error": str(exc)}
        finally:
            if client is not None:
                client.close()

    yield {
        "type": "done",
        "mode": "titanx_close",
        "total": total,
        "success": closed_wallets,
        "skipped": skipped_wallets,
        "failed": fail_wallets,
    }


@app.post("/api/projects/{slug}/titanx/login-sync")
def api_titanx_login_sync(
    slug: str,
    body: TitanXLoginRequest,
    user: AuthUser = Depends(require_allowed_user),
):
    _require_titanx_workspace(user.uid, slug)

    def event_stream():
        try:
            for event in _execute_titanx_login_sync(user.uid, slug, body):
                yield f"data: {json.dumps(event)}\n\n"
        except Exception as exc:
            yield f"data: {json.dumps({'type': 'error', 'detail': str(exc)})}\n\n"

    return StreamingResponse(event_stream(), media_type="text/event-stream")


@app.post("/api/projects/{slug}/titanx/trade")
def api_titanx_trade(
    slug: str,
    body: TitanXTradeRequest,
    user: AuthUser = Depends(require_allowed_user),
):
    _require_titanx_workspace(user.uid, slug)

    def event_stream():
        try:
            for event in _execute_titanx_trade(user.uid, slug, body):
                yield f"data: {json.dumps(event)}\n\n"
        except Exception as exc:
            yield f"data: {json.dumps({'type': 'error', 'detail': str(exc)})}\n\n"

    return StreamingResponse(event_stream(), media_type="text/event-stream")


@app.post("/api/projects/{slug}/titanx/close-all")
def api_titanx_close_all(
    slug: str,
    body: TitanXCloseRequest,
    user: AuthUser = Depends(require_allowed_user),
):
    _require_titanx_workspace(user.uid, slug)

    def event_stream():
        try:
            for event in _execute_titanx_close_all(user.uid, slug, body):
                yield f"data: {json.dumps(event)}\n\n"
        except Exception as exc:
            yield f"data: {json.dumps({'type': 'error', 'detail': str(exc)})}\n\n"

    return StreamingResponse(event_stream(), media_type="text/event-stream")


@app.post("/api/tools/gas-preview")
def api_gas_preview(
    body: GasPreviewRequest,
    user: AuthUser = Depends(require_allowed_user),
) -> dict[str, Any]:
    try:
        workspace = get_project_workspace(user.uid, body.project_slug)
        return build_shuffled_gas_plan(
            accounts=workspace["accounts"],
            funding_private_key=body.funding_private_key,
            min_bnb_str=body.min_bnb,
            max_bnb_str=body.max_bnb,
            skip_above_str=body.skip_above_bnb,
            target_profile_ids=body.profile_ids,
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/tools/gas-send")
def api_gas_send(
    body: GasSendRequest,
    user: AuthUser = Depends(require_allowed_user),
):
    try:
        workspace = get_project_workspace(user.uid, body.project_slug)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    if body.plan:
        plan_items = [item.model_dump() for item in body.plan]
    else:
        try:
            preview = build_shuffled_gas_plan(
                accounts=workspace["accounts"],
                funding_private_key=body.funding_private_key,
                min_bnb_str=body.min_bnb,
                max_bnb_str=body.max_bnb,
                skip_above_str=body.skip_above_bnb,
                target_profile_ids=body.profile_ids,
            )
            plan_items = preview["plan"]
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    if plan_items:
        eligible = {a["id"]: a["metamask_address"].lower() for a in workspace["accounts"]
                    if a.get("enabled", True) and a.get("has_private_key") and a.get("metamask_address")}
        recipients = set()
        has_relay = False
        for hop in plan_items:
            if eligible.get(hop["profile_id"]) != hop["address"].lower():
                raise HTTPException(400, "Wallet unavailable or changed. Preview the route again.")
            parent = hop["from_profile_id"]
            if parent != "__funding__":
                if not parent or parent not in recipients:
                    raise HTTPException(400, "Invalid relay order. Preview the route again.")
                has_relay = True
            recipients.add(hop["profile_id"])
        if not has_relay:
            raise HTTPException(400, "Only multi-hop relay plans are supported.")

    needed_relay_ids = sorted(
        {
            item.get("from_profile_id", "")
            for item in plan_items
            if item.get("from_profile_id") and item.get("from_profile_id") != "__funding__"
        }
    )

    def event_stream():
        relay_keys: dict[str, str] = {}
        try:
            for rpid in needed_relay_ids:
                try:
                    _pdata, rpk = get_decrypted_key_for_buzz(user.uid, rpid)
                    if rpk:
                        relay_keys[rpid] = rpk
                except Exception:
                    pass

            for event in stream_shuffled_gas_transfers(
                funding_private_key=body.funding_private_key,
                plan=plan_items,
                relay_private_keys=relay_keys,
                skip_above_str=body.skip_above_bnb,
                min_delay=body.min_delay,
                max_delay=body.max_delay,
            ):
                yield f"data: {json.dumps(event)}\n\n"
        except Exception as exc:
            yield f"data: {json.dumps({'type': 'error', 'detail': str(exc)})}\n\n"
        finally:
            relay_keys.clear()

    return StreamingResponse(event_stream(), media_type="text/event-stream")


@app.post("/api/cron/reminders")
async def api_cron_reminders(
    x_cron_secret: str | None = Header(default=None),
) -> dict[str, Any]:
    if not settings.cron_secret or x_cron_secret != settings.cron_secret:
        raise HTTPException(status_code=401, detail="Invalid X-Cron-Secret.")

    alerts = collect_pending_reminders()
    webhook = settings.reminder_discord_webhook_url
    sent = False
    if alerts and webhook:
        lines = [
            f"- **{a['project']}** ({a['email']}): `{a['pending']}/{a['total']}` accounts pending today"
            for a in alerts
        ]
        payload = {
            "content": "**4DLabs Hub Daily Check-In Reminder**\n" + "\n".join(lines)
        }
        async with httpx.AsyncClient(timeout=15) as client:
            resp = await client.post(webhook, json=payload)
            sent = resp.is_success

    return {"alerts": alerts, "webhook_sent": sent}


# ---------------------------------------------------------------------------
# Kin ID (com.kin.id) proxy & 6-hour auto-mint scheduler
# ---------------------------------------------------------------------------


class KinLinkSessionRequest(BaseModel):
    session_token: str = Field(min_length=4, max_length=4096)
    refresh_token: str = ""
    auto_mint_enabled: bool = True
    account_label: str = ""


class KinOidcExchangeRequest(BaseModel):
    code: str = Field(min_length=4, max_length=4096)
    code_verifier: str = Field(min_length=32, max_length=256)
    redirect_uri: str = ""


def _apply_parsed_kin_stats(updates: dict[str, Any], parsed: dict[str, Any] | None) -> None:
    if not parsed:
        return
    if parsed.get("balance") is not None:
        updates["current_balance"] = parsed["balance"]
    if parsed.get("mining_rate") is not None:
        updates["mining_rate_per_hr"] = parsed["mining_rate"]


def _refresh_or_get_kin_token(uid: str) -> str:
    """Return a valid Kin ID access token, refreshing via Logto if expiring soon."""
    state = get_kin_state(uid)
    token = get_decrypted_kin_token(uid)
    if not token:
        return ""
    expires_at = str(state.get("kin_token_expires_at") or "")
    if (
        settings.kin_oidc_client_id
        and state.get("has_kin_refresh_token")
        and kin_adapter.is_token_expiring_soon(token, expires_at)
    ):
        refresh_tok = get_decrypted_kin_refresh_token(uid)
        if refresh_tok:
            refreshed = kin_adapter.refresh_logto_token(
                refresh_token=refresh_tok,
                client_id=settings.kin_oidc_client_id,
                client_secret=settings.kin_oidc_client_secret,
                resource=settings.kin_oidc_resource,
            )
            save_kin_session(
                uid,
                refreshed["access_token"],
                account_label=str(state.get("kin_account_label") or "Linked Kin ID"),
                auto_mint_enabled=bool(state.get("auto_mint_enabled", True)),
                refresh_token=refreshed.get("refresh_token") or refresh_tok,
                expires_at=refreshed.get("expires_at") or "",
            )
            return refreshed["access_token"]
    return token


def _build_kin_status_payload(state: dict[str, Any]) -> dict[str, Any]:
    linked = bool(state.get("has_kin_session"))
    is_mining = bool(state.get("is_miner_active")) if linked else False
    last_mined_at = str(state.get("last_mined_at") or "")
    timing = kin_adapter.compute_cycle_timing(last_mined_at, is_mining)
    return {
        "linked": linked,
        "hasRefreshToken": bool(state.get("has_kin_refresh_token")) if linked else False,
        "tokenExpiresAt": str(state.get("kin_token_expires_at") or "") if linked else "",
        "isMining": is_mining,
        "balance": round(float(state.get("current_balance") or 0.0), 4),
        "miningRate": state.get("mining_rate_per_hr"),
        "lastMinedAt": last_mined_at,
        "lastCheckinAt": str(state.get("last_checkin_at") or ""),
        "nextCheckIn": timing["next_check_in"],
        "nextMintInSeconds": timing["next_mint_in_seconds"],
        "cycleReady": timing["cycle_ready"],
        "cycleHours": timing["cycle_hours"],
        "autoMintEnabled": bool(state.get("auto_mint_enabled", True)) if linked else False,
        "accountLabel": str(state.get("kin_account_label") or "") if linked else "",
        "lastSyncedAt": str(state.get("last_synced_at") or ""),
        "lastError": str(state.get("last_error") or ""),
        "authProvider": "logto_oidc" if settings.kin_oidc_client_id else "logto_session",
    }


@app.get("/api/kin/oidc-config")
def api_kin_oidc_config(
    user: AuthUser = Depends(require_allowed_user),
) -> dict[str, Any]:
    return {
        "enabled": bool(settings.kin_oidc_client_id),
        "issuer": kin_adapter.LOGTO_ISSUER,
        "authorizationEndpoint": kin_adapter.LOGTO_AUTH_ENDPOINT,
        "discoveryUrl": kin_adapter.LOGTO_DISCOVERY_URL,
        "clientId": settings.kin_oidc_client_id,
        "redirectUri": settings.kin_oidc_redirect_uri,
        "scopes": settings.kin_oidc_scopes,
        "resource": settings.kin_oidc_resource,
    }


@app.post("/api/kin/oidc/exchange")
def api_kin_oidc_exchange(
    body: KinOidcExchangeRequest,
    user: AuthUser = Depends(require_allowed_user),
) -> dict[str, Any]:
    if not settings.kin_oidc_client_id:
        raise HTTPException(
            status_code=503,
            detail="KIN_OIDC_CLIENT_ID is not configured on the backend yet. Use manual session link meanwhile.",
        )
    touch_user_and_seed_defaults(user.uid, user.email, user.name)
    redirect_uri = body.redirect_uri.strip() or settings.kin_oidc_redirect_uri
    try:
        tokens = kin_adapter.exchange_pkce_code(
            code=body.code,
            code_verifier=body.code_verifier,
            redirect_uri=redirect_uri,
            client_id=settings.kin_oidc_client_id,
            client_secret=settings.kin_oidc_client_secret,
            resource=settings.kin_oidc_resource,
        )
        sess = kin_adapter.get_session(tokens["access_token"])
        label = sess.get("account_label") or user.email or "Linked Kin ID"
        state = save_kin_session(
            user.uid,
            tokens["access_token"],
            account_label=label,
            auto_mint_enabled=True,
            refresh_token=tokens.get("refresh_token", ""),
            expires_at=tokens.get("expires_at", ""),
        )
        sess_updates: dict[str, Any] = {}
        _apply_parsed_kin_stats(sess_updates, sess.get("parsed"))
        if sess_updates:
            state = update_kin_state(user.uid, sess_updates)
    except kin_adapter.KinApiError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    try:
        stats = kin_adapter.get_stats(tokens["access_token"])
        updates: dict[str, Any] = {"last_synced_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
        _apply_parsed_kin_stats(updates, stats)
        if stats.get("is_mining") is not None:
            updates["is_miner_active"] = stats["is_mining"]
        state = update_kin_state(user.uid, updates)
    except kin_adapter.KinApiError:
        pass
    return _build_kin_status_payload(state)


@app.post("/api/kin/link-session")
def api_kin_link_session(
    body: KinLinkSessionRequest,
    user: AuthUser = Depends(require_allowed_user),
) -> dict[str, Any]:
    touch_user_and_seed_defaults(user.uid, user.email, user.name)
    label = body.account_label.strip()
    try:
        sess = kin_adapter.get_session(body.session_token)
        label = label or sess.get("account_label") or user.email or "Linked Kin ID"
    except kin_adapter.KinApiError as exc:
        raise HTTPException(
            status_code=401 if exc.status_code == 401 else 502,
            detail=f"Could not verify Kin ID session: {exc}",
        ) from exc

    try:
        state = save_kin_session(
            user.uid,
            body.session_token,
            account_label=label,
            auto_mint_enabled=body.auto_mint_enabled,
            refresh_token=body.refresh_token.strip(),
            expires_at=kin_adapter.parse_jwt_exp_iso(body.session_token),
        )
        sess_updates = {}
        _apply_parsed_kin_stats(sess_updates, sess.get("parsed"))
        if sess_updates:
            state = update_kin_state(user.uid, sess_updates)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    # Best-effort immediate balance sync right after linking.
    try:
        stats = kin_adapter.get_stats(body.session_token)
        updates: dict[str, Any] = {"last_synced_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
        _apply_parsed_kin_stats(updates, stats)
        if stats.get("is_mining") is not None:
            updates["is_miner_active"] = stats["is_mining"]
        state = update_kin_state(user.uid, updates)
    except kin_adapter.KinApiError:
        pass

    return _build_kin_status_payload(state)


@app.delete("/api/kin/session")
def api_kin_unlink_session(
    user: AuthUser = Depends(require_allowed_user),
) -> dict[str, Any]:
    clear_kin_session(user.uid)
    return _build_kin_status_payload({})


@app.get("/api/kin/status")
def api_kin_status(
    refresh: bool = Query(default=False),
    user: AuthUser = Depends(require_allowed_user),
) -> dict[str, Any]:
    touch_user_and_seed_defaults(user.uid, user.email, user.name)
    state = get_kin_state(user.uid)
    if refresh and state.get("has_kin_session"):
        try:
            token = _refresh_or_get_kin_token(user.uid)
            stats = kin_adapter.get_stats(token)
            updates: dict[str, Any] = {
                "last_synced_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "last_error": "",
            }
            _apply_parsed_kin_stats(updates, stats)
            if stats.get("is_mining") is not None:
                updates["is_miner_active"] = stats["is_mining"]
            state = update_kin_state(user.uid, updates)
        except kin_adapter.KinApiError as exc:
            state = update_kin_state(user.uid, {"last_error": str(exc)})
    return _build_kin_status_payload(state)


@app.get("/api/kin/balance")
def api_kin_balance(
    user: AuthUser = Depends(require_allowed_user),
) -> dict[str, Any]:
    touch_user_and_seed_defaults(user.uid, user.email, user.name)
    state = get_kin_state(user.uid)
    if not state.get("has_kin_session"):
        return {
            "linked": False,
            "balance": 0.0,
            "miningRate": None,
            "isMining": False,
            "source": "",
            "syncedAt": "",
            "error": "Kin ID session not linked yet.",
        }
    now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    try:
        token = _refresh_or_get_kin_token(user.uid)
        stats = kin_adapter.get_stats(token)
        updates: dict[str, Any] = {"last_synced_at": now_iso, "last_error": ""}
        _apply_parsed_kin_stats(updates, stats)
        if stats.get("is_mining") is not None:
            updates["is_miner_active"] = stats["is_mining"]
        state = update_kin_state(user.uid, updates)
        return {
            "linked": True,
            "balance": round(float(state.get("current_balance") or 0.0), 4),
            "miningRate": state.get("mining_rate_per_hr"),
            "isMining": bool(state.get("is_miner_active")),
            "source": stats.get("source", ""),
            "syncedAt": now_iso,
            "error": "",
        }
    except kin_adapter.KinApiError as exc:
        update_kin_state(user.uid, {"last_error": str(exc)})
        return {
            "linked": True,
            "balance": round(float(state.get("current_balance") or 0.0), 4),
            "miningRate": state.get("mining_rate_per_hr"),
            "isMining": bool(state.get("is_miner_active")),
            "source": "cache",
            "syncedAt": str(state.get("last_synced_at") or ""),
            "error": str(exc),
        }


@app.post("/api/kin/start-mining")
def api_kin_start_mining(
    user: AuthUser = Depends(require_allowed_user),
) -> dict[str, Any]:
    touch_user_and_seed_defaults(user.uid, user.email, user.name)
    now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    try:
        token = _refresh_or_get_kin_token(user.uid)
        if not token:
            raise HTTPException(status_code=400, detail="Link your Kin ID session token first.")
        resp = kin_adapter.start_mining(token)
        updates: dict[str, Any] = {"is_miner_active": True, "last_mined_at": now_iso, "last_error": ""}
        _apply_parsed_kin_stats(updates, resp.get("parsed"))
        state = update_kin_state(user.uid, updates)
        record_kin_history(user.uid, "mining_start", "Success")
        return {"ok": True, "status": _build_kin_status_payload(state)}
    except kin_adapter.KinApiError as exc:
        update_kin_state(user.uid, {"last_error": str(exc)})
        record_kin_history(user.uid, "mining_start", "Failed", error=str(exc))
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/api/kin/stop-mining")
def api_kin_stop_mining(
    user: AuthUser = Depends(require_allowed_user),
) -> dict[str, Any]:
    touch_user_and_seed_defaults(user.uid, user.email, user.name)
    try:
        token = _refresh_or_get_kin_token(user.uid)
        if not token:
            raise HTTPException(status_code=400, detail="Link your Kin ID session token first.")
        resp = kin_adapter.share_mining(token)
        updates: dict[str, Any] = {"is_miner_active": False, "last_error": ""}
        _apply_parsed_kin_stats(updates, resp.get("parsed"))
        try:
            stats = kin_adapter.get_stats(token)
            _apply_parsed_kin_stats(updates, stats)
        except kin_adapter.KinApiError:
            pass
        state = update_kin_state(user.uid, updates)
        record_kin_history(user.uid, "mining_share", "Success")
        return {"ok": True, "status": _build_kin_status_payload(state)}
    except kin_adapter.KinApiError as exc:
        update_kin_state(user.uid, {"last_error": str(exc)})
        record_kin_history(user.uid, "mining_share", "Failed", error=str(exc))
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/api/kin/checkin")
def api_kin_checkin(
    user: AuthUser = Depends(require_allowed_user),
) -> dict[str, Any]:
    touch_user_and_seed_defaults(user.uid, user.email, user.name)
    now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    try:
        token = _refresh_or_get_kin_token(user.uid)
        if not token:
            raise HTTPException(status_code=400, detail="Link your Kin ID session token first.")
        resp = kin_adapter.checkin(token)
        updates: dict[str, Any] = {"last_checkin_at": now_iso, "last_error": ""}
        _apply_parsed_kin_stats(updates, resp.get("parsed"))
        state = update_kin_state(user.uid, updates)
        record_kin_history(user.uid, "checkin", "Success")
        return {"ok": True, "status": _build_kin_status_payload(state)}
    except kin_adapter.KinApiError as exc:
        update_kin_state(user.uid, {"last_error": str(exc)})
        record_kin_history(user.uid, "checkin", "Failed", error=str(exc))
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.get("/api/kin/leaderboard")
def api_kin_leaderboard(
    user: AuthUser = Depends(require_allowed_user),
) -> dict[str, Any]:
    token = _refresh_or_get_kin_token(user.uid)
    if not token:
        raise HTTPException(status_code=400, detail="Link your Kin ID session token first.")
    try:
        res = kin_adapter.get_leaderboard(token)
        return {"ok": True, "leaderboard": res["raw"], "parsed": res["parsed"]}
    except kin_adapter.KinApiError as exc:
        logging.getLogger("kin").warning("Leaderboard fetch failed for uid=%s: %s", user.uid, exc)
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/api/cron/kin-auto-mint")
def api_cron_kin_auto_mint(
    x_cron_secret: str | None = Header(default=None),
) -> dict[str, Any]:
    """Hourly cron handler driving daily check-in + 6h start / 7h share Kin ID loop."""
    if not settings.cron_secret or x_cron_secret != settings.cron_secret:
        raise HTTPException(status_code=401, detail="Invalid X-Cron-Secret.")

    now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    today_utc = now_iso[:10]
    checked_in = 0
    started = 0
    stopped = 0
    skipped = 0
    failed = 0

    for entry in list_linked_kin_users():
        uid = entry["uid"]
        state = entry["state"]
        if not state.get("auto_mint_enabled", True):
            skipped += 1
            continue

        is_mining = bool(state.get("is_miner_active"))
        last_mined_at = str(state.get("last_mined_at") or "")
        last_checkin_at = str(state.get("last_checkin_at") or "")
        needs_checkin = not last_checkin_at.startswith(today_utc)
        timing = kin_adapter.compute_cycle_timing(last_mined_at, is_mining)
        if not needs_checkin and not timing["cycle_ready"]:
            skipped += 1
            continue

        try:
            token = _refresh_or_get_kin_token(uid)
            if not token:
                skipped += 1
                continue

            if needs_checkin:
                try:
                    ci_resp = kin_adapter.checkin(token)
                    ci_updates: dict[str, Any] = {"last_checkin_at": now_iso, "last_error": ""}
                    _apply_parsed_kin_stats(ci_updates, ci_resp.get("parsed"))
                    update_kin_state(uid, ci_updates)
                    record_kin_history(uid, "auto_checkin", "Success")
                    checked_in += 1
                except Exception as ci_exc:
                    ci_err = str(ci_exc)[:200]
                    logging.getLogger("kin").warning("Kin auto-checkin failed for uid=%s: %s", uid, ci_err)
                    update_kin_state(uid, {"last_error": ci_err})
                    record_kin_history(uid, "auto_checkin", "Failed", error=ci_err)
                    failed += 1
                if not timing["cycle_ready"]:
                    continue

            if not is_mining:
                resp = kin_adapter.start_mining(token)
                updates: dict[str, Any] = {
                    "is_miner_active": True,
                    "last_mined_at": now_iso,
                    "last_error": "",
                }
                _apply_parsed_kin_stats(updates, resp.get("parsed"))
                update_kin_state(uid, updates)
                record_kin_history(uid, "auto_mining_start", "Success")
                started += 1
            else:
                resp = kin_adapter.share_mining(token)
                updates = {
                    "is_miner_active": False,
                    "last_synced_at": now_iso,
                    "last_error": "",
                }
                _apply_parsed_kin_stats(updates, resp.get("parsed"))
                try:
                    stats = kin_adapter.get_stats(token)
                    _apply_parsed_kin_stats(updates, stats)
                except kin_adapter.KinApiError:
                    pass
                update_kin_state(uid, updates)
                record_kin_history(uid, "auto_mining_share", "Success")
                stopped += 1
        except Exception as exc:
            err = str(exc)[:200]
            logging.getLogger("kin").warning(
                "Kin auto-mint %s failed for uid=%s: %s",
                "share" if is_mining else "start",
                uid,
                err,
            )
            update_kin_state(uid, {"last_error": err})
            record_kin_history(
                uid,
                "auto_mining_share" if is_mining else "auto_mining_start",
                "Failed",
                error=err,
            )
            failed += 1

    return {
        "ok": failed == 0,
        "checked_in": checked_in,
        "started": started,
        "stopped": stopped,
        "skipped": skipped,
        "failed": failed,
        "checked_at": now_iso,
    }
