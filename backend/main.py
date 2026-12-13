"""FastAPI backend for the 4DLabs Multi-Project Web3 Hub (Local + Render)."""

import json
from typing import Any

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Query, Request, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
import httpx
from pydantic import BaseModel, Field

from adapters import get_adapter
from auth import AuthUser, require_allowed_user
from config import get_settings
from store import (
    collect_pending_reminders,
    create_manual_profile,
    create_project,
    delete_profile,
    delete_profile_private_key,
    get_analysis_overview,
    get_decrypted_key_for_buzz,
    get_project_workspace,
    import_profiles_csv,
    list_all_profiles,
    list_global_history,
    list_projects,
    record_buzz_result,
    touch_user_and_seed_defaults,
    update_profile_details,
)

settings = get_settings()

app = FastAPI(title="Web3 Project Hub API", version="1.0.0")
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


class CreateManualProfileRequest(BaseModel):
    profile_name: str = Field(..., min_length=1, max_length=60)
    chrome_dir: str = ""
    email: str = ""
    discord_name: str = ""
    twitter_name: str = ""
    metamask_address: str = ""
    phantom_address: str = ""
    private_key: str = ""
    project_slug: str | None = None


class BuzzRequest(BaseModel):
    profile_id: str | None = None
    profile_ids: list[str] | None = None
    region: str | None = None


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


def _execute_buzz_sequence(
    uid: str,
    slug: str,
    target_profile_id: str | None,
    target_profile_ids: list[str] | None,
    override_region: str | None,
):
    """Yield live progress events while executing non-duplicate check-ins."""
    workspace = get_project_workspace(uid, slug)
    project = workspace["project"]
    accounts = workspace["accounts"]

    if target_profile_id:
        accounts = [a for a in accounts if a["id"] == target_profile_id]
        if not accounts:
            raise KeyError(f"Profile '{target_profile_id}' is not enrolled in '{slug}'.")
    elif target_profile_ids:
        wanted = set(target_profile_ids)
        accounts = [a for a in accounts if a["id"] in wanted]
        if not accounts:
            raise KeyError("None of the selected profiles are enrolled in this project.")
    else:
        accounts = [a for a in accounts if a.get("enabled", True)]

    adapter = get_adapter(project.get("adapter", ""))
    points_per_checkin = int(project.get("points_per_checkin", 5) or 5)
    default_region = override_region or project.get("default_region", "ASN")

    total = len(accounts)
    yield {"type": "start", "total": total, "project": project["name"]}

    success_count = 0
    skipped_count = 0
    failed_count = 0

    for idx, acct in enumerate(accounts, start=1):
        pid = acct["id"]
        pname = acct["profile_name"]
        mm_addr = acct.get("metamask_address", "")

        yield {
            "type": "progress",
            "index": idx,
            "total": total,
            "profile_id": pid,
            "profile_name": pname,
        }

        if acct.get("checked_in_today"):
            skipped_count += 1
            yield {
                "type": "result",
                "profile_id": pid,
                "profile_name": pname,
                "status": "Skipped",
                "reason": "Already checked in today (UTC)",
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
                "Missing private key (add it in profile drawer)",
            )
            yield {"type": "result", **res}
            continue

        outcome = adapter.perform_buzz(
            private_key=pk,
            expected_address=mm_addr,
            region=acct.get("region") or default_region,
            points_per_checkin=points_per_checkin,
        )
        del pk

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
        "total": total,
        "success": success_count,
        "skipped": skipped_count,
        "failed": failed_count,
    }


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
