"""Firestore data access layer with per-UID isolation and write-only key handling."""

import csv
from datetime import datetime, timedelta, timezone
import io
import re
import threading
import time
from typing import Any

from firebase_admin import firestore as fb_firestore
from web3 import Web3

from config import get_settings
from crypto_vault import (
    decrypt_dpapi_hex_blob,
    decrypt_secret,
    encrypt_secret,
    is_dpapi_hex_blob,
    normalize_evm_private_key,
)
from firebase_app import get_firestore_client


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _utc_iso() -> str:
    return _utc_now().isoformat()


def _today_utc_str() -> str:
    return _utc_now().strftime("%Y-%m-%d")


def _slugify(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", value.strip().lower()).strip("-")
    return slug or "project"


def _profile_doc_id(profile_name: str) -> str:
    return re.sub(r"[^a-zA-Z0-9_-]+", "_", profile_name.strip()).strip("_").lower() or "profile"


def _sanitize_profile(profile_id: str, data: dict[str, Any]) -> dict[str, Any]:
    """Return profile fields safe for API responses (never includes encrypted key)."""
    return {
        "id": profile_id,
        "profile_name": data.get("profile_name", ""),
        "chrome_dir": data.get("chrome_dir", ""),
        "email": data.get("email", ""),
        "discord_name": data.get("discord_name", ""),
        "twitter_name": data.get("twitter_name", ""),
        "metamask_address": data.get("metamask_address", ""),
        "phantom_address": data.get("phantom_address", ""),
        "has_private_key": bool(data.get("has_private_key", False)),
        "updated_at": data.get("updated_at", ""),
    }


def _user_ref(db, uid: str):
    return db.collection("users").document(uid)


def _default_account_doc(profile_id: str, default_region: str, *, is_titanx: bool = False) -> dict[str, Any]:
    base = {
        "profile_id": profile_id,
        "enabled": True,
        "total_score": 0,
        "streak": 0,
        "last_checkin_date": "",
        "last_checkin_at": "",
        "last_tx_hash": "",
        "last_status": "Pending",
        "last_error": "",
        "region": default_region,
    }
    if is_titanx:
        base.update(
            {
                "session_active": False,
                "session_id": "",
                "session_expires_at": "",
                "party": "",
                "account_id": "",
                "balance_usdcx": 0.0,
                "account_value_usdcx": 0.0,
                "daily_volume": 0.0,
                "total_volume": 0.0,
                "daily_pnl": 0.0,
                "open_positions_count": 0,
                "last_trade_date": "",
                "last_trade_at": "",
            }
        )
    return base


def _enroll_missing_profiles(
    db,
    uref,
    pdoc_ref,
    default_region: str,
    *,
    is_titanx: bool = False,
) -> list[str]:
    """Enroll any profiles missing an account doc in the target project."""
    existing_ids = {doc.id for doc in pdoc_ref.collection("accounts").stream()}
    missing_ids = [doc.id for doc in uref.collection("profiles").stream() if doc.id not in existing_ids]
    if not missing_ids:
        return []
    for start in range(0, len(missing_ids), 400):
        batch = db.batch()
        for pid in missing_ids[start : start + 400]:
            batch.set(
                pdoc_ref.collection("accounts").document(pid),
                _default_account_doc(pid, default_region, is_titanx=is_titanx),
            )
        batch.commit()
    return missing_ids


_SEEDED_LOCK = threading.Lock()
_SEEDED_CACHE: dict[tuple[int, str], float] = {}
_SEED_CACHE_TTL_SECONDS = 600.0


def invalidate_seed_cache(uid: str | None = None) -> None:
    with _SEEDED_LOCK:
        if uid is None:
            _SEEDED_CACHE.clear()
        else:
            for key in [k for k in _SEEDED_CACHE if k[1] == uid]:
                _SEEDED_CACHE.pop(key, None)


def touch_user_and_seed_defaults(uid: str, email: str, name: str) -> None:
    """Register user metadata and seed default 4DLabs, Titan X Testnet, and Kin ID projects."""
    db = get_firestore_client()
    cache_key = (id(db), uid)
    now_mono = time.monotonic()
    with _SEEDED_LOCK:
        exp = _SEEDED_CACHE.get(cache_key)
        if exp is not None and exp > now_mono:
            return

    uref = _user_ref(db, uid)
    uref.set(
        {
            "email": email,
            "name": name,
            "last_seen": _utc_iso(),
        },
        merge=True,
    )

    existing_projects = {pdoc.id: pdoc for pdoc in uref.collection("projects").stream()}

    if "4dlabs" not in existing_projects:
        uref.collection("projects").document("4dlabs").set(
            {
                "slug": "4dlabs",
                "name": "4DLabs",
                "description": "BSC Mainnet daily check-in (Asia ASN) and Prelude score tracker.",
                "chain": "BSC Mainnet",
                "contract_address": "0x654612a216517bdbbA8356Ff9462944AC5165fDc",
                "adapter": "4dlabs",
                "default_region": "ASN",
                "points_per_checkin": 5,
                "reminder_enabled": True,
                "reminder_hour_utc": 2,
                "created_at": _utc_iso(),
            }
        )

    titanx_proj = uref.collection("projects").document("titanx")
    if "titanx" not in existing_projects:
        titanx_proj.set(
            {
                "slug": "titanx",
                "name": "Titan X Testnet",
                "description": "Canton Network perpetual futures DEX — private-key login, randomized volume trading & points tracker.",
                "chain": "Canton Testnet",
                "contract_address": "",
                "adapter": "titanx",
                "default_region": "TESTNET",
                "points_per_checkin": 0,
                "reminder_enabled": False,
                "reminder_hour_utc": 2,
                "created_at": _utc_iso(),
            }
        )
        _enroll_missing_profiles(db, uref, titanx_proj, "TESTNET", is_titanx=True)

    if "kin-id" not in existing_projects:
        uref.collection("projects").document("kin-id").set(
            {
                "slug": "kin-id",
                "name": "Kin ID",
                "description": "Kin Identity (com.kin.id) 6-hour auto-mining, daily check-in & live balance dashboard.",
                "chain": "Kin Identity",
                "contract_address": "",
                "adapter": "kin",
                "default_region": "GLOBAL",
                "points_per_checkin": 0,
                "reminder_enabled": False,
                "reminder_hour_utc": 2,
                "created_at": _utc_iso(),
            }
        )

    with _SEEDED_LOCK:
        _SEEDED_CACHE[cache_key] = now_mono + _SEED_CACHE_TTL_SECONDS


def _wallet_ready(data: dict[str, Any]) -> bool:
    return bool(data.get("has_private_key") and data.get("encrypted_private_key")
                and Web3.is_address(data.get("metamask_address") or ""))


def _validate_saved_pair(uid, existing, address, new_key):
    if (not new_key and existing.get("encrypted_private_key") and address
            and address.lower() != (existing.get("metamask_address") or "").lower()):
        saved = decrypt_secret(get_settings().master_encryption_key, uid, existing["encrypted_private_key"])
        normalize_evm_private_key(saved, expected_address=address)


def _ready_ids(user_ref) -> set[str]:
    return {doc.id for doc in user_ref.collection("profiles").stream()
            if _wallet_ready(doc.to_dict() or {})}


def list_projects(uid: str) -> list[dict[str, Any]]:
    """Return all user projects enriched with live check-in & score totals."""
    db = get_firestore_client()
    uref = _user_ref(db, uid)
    today = _today_utc_str()

    ready = _ready_ids(uref)
    projects_out: list[dict[str, Any]] = []
    for pdoc in uref.collection("projects").stream():
        pdata = pdoc.to_dict() or {}
        slug = pdata.get("slug") or pdoc.id
        adapter_name = (pdata.get("adapter") or "custom").strip().lower()
        is_titanx = adapter_name == "titanx" or slug == "titanx"
        is_kin = adapter_name == "kin" or slug == "kin-id"
        if is_kin:
            kin_state = (uref.collection("kin_miner").document("state").get().to_dict() or {})
            kin_linked = bool(kin_state.get("has_kin_session"))
            kin_active = bool(kin_state.get("is_miner_active"))
            kin_bal = round(float(kin_state.get("current_balance") or 0.0), 4)
            projects_out.append(
                {
                    "slug": slug,
                    "name": pdata.get("name", slug),
                    "description": pdata.get("description", ""),
                    "chain": pdata.get("chain", "Kin Identity"),
                    "contract_address": "",
                    "adapter": "kin",
                    "default_region": "GLOBAL",
                    "points_per_checkin": 0,
                    "reminder_enabled": False,
                    "reminder_hour_utc": 2,
                    "total_accounts": 1 if kin_linked else 0,
                    "checked_in_today": 1 if (kin_state.get("last_checkin_at") or "").startswith(today) else 0,
                    "pending_today": 0 if (kin_state.get("last_checkin_at") or "").startswith(today) else (1 if kin_linked else 0),
                    "total_score": kin_bal,
                    "kin_linked": kin_linked,
                    "kin_is_mining": kin_active,
                    "kin_balance": kin_bal,
                    "kin_last_mined_at": kin_state.get("last_mined_at", ""),
                }
            )
            continue
        accounts = [adoc.to_dict() or {} for adoc in pdoc.reference.collection("accounts").stream() if adoc.id in ready]
        enabled_accounts = [a for a in accounts if a.get("enabled", True)]
        if is_titanx:
            checked_today = sum(
                1 for a in enabled_accounts if a.get("last_trade_date") == today
            )
            daily_vol = round(
                sum(
                    float(a.get("daily_volume", 0) or 0)
                    for a in enabled_accounts
                    if a.get("last_trade_date") == today
                ),
                2,
            )
            total_vol = round(sum(float(a.get("total_volume", 0) or 0) for a in enabled_accounts), 2)
            total_bal = round(sum(float(a.get("balance_usdcx", 0) or 0) for a in enabled_accounts), 2)
            logged_in_count = sum(1 for a in enabled_accounts if _is_session_active(a))
        else:
            checked_today = sum(
                1 for a in enabled_accounts if a.get("last_checkin_date") == today
            )
            daily_vol = 0.0
            total_vol = 0.0
            total_bal = 0.0
            logged_in_count = 0
        total_score = sum(float(a.get("total_score", 0) or 0) for a in enabled_accounts)
        total_score_out: int | float = int(total_score) if float(total_score).is_integer() else round(total_score, 2)
        proj_summary: dict[str, Any] = {
            "slug": slug,
            "name": pdata.get("name", slug),
            "description": pdata.get("description", ""),
            "chain": pdata.get("chain", "Custom"),
            "contract_address": pdata.get("contract_address", ""),
            "adapter": adapter_name,
            "default_region": pdata.get("default_region", "ASN"),
            "points_per_checkin": int(pdata.get("points_per_checkin", 5) or 5),
            "reminder_enabled": bool(pdata.get("reminder_enabled", True)),
            "reminder_hour_utc": int(pdata.get("reminder_hour_utc", 2) or 2),
            "total_accounts": len(enabled_accounts),
            "checked_in_today": checked_today,
            "pending_today": max(0, len(enabled_accounts) - checked_today),
            "total_score": total_score_out,
        }
        if is_titanx:
            proj_summary.update(
                {
                    "daily_volume": daily_vol,
                    "total_volume": total_vol,
                    "total_balance_usdcx": total_bal,
                    "logged_in_count": logged_in_count,
                }
            )
        projects_out.append(proj_summary)

    projects_out.sort(key=lambda item: (item["slug"] != "4dlabs", item["slug"] != "kin-id", item["slug"] != "titanx", item["name"].lower()))
    return projects_out


def create_project(uid: str, payload: dict[str, Any]) -> dict[str, Any]:
    """Create a new project and optionally enroll all existing profiles."""
    db = get_firestore_client()
    uref = _user_ref(db, uid)
    slug = _slugify(payload.get("slug") or payload["name"])
    pdoc = uref.collection("projects").document(slug)
    if pdoc.get().exists():
        raise ValueError(f"Project '{slug}' already exists.")

    doc_data = {
        "slug": slug,
        "name": payload["name"].strip(),
        "description": (payload.get("description") or "").strip(),
        "chain": (payload.get("chain") or "BSC Mainnet").strip(),
        "contract_address": (payload.get("contract_address") or "").strip(),
        "adapter": (payload.get("adapter") or "custom").strip().lower(),
        "default_region": (payload.get("default_region") or "ASN").strip().upper(),
        "points_per_checkin": int(payload.get("points_per_checkin") or 5),
        "reminder_enabled": bool(payload.get("reminder_enabled", True)),
        "reminder_hour_utc": int(payload.get("reminder_hour_utc", 2)),
        "created_at": _utc_iso(),
    }
    pdoc.set(doc_data)

    if payload.get("enroll_existing_profiles", True):
        for prof in uref.collection("profiles").stream():
            pdoc.collection("accounts").document(prof.id).set(
                {
                    "profile_id": prof.id,
                    "enabled": True,
                    "total_score": 0,
                    "streak": 0,
                    "last_checkin_date": "",
                    "last_checkin_at": "",
                    "last_tx_hash": "",
                    "last_status": "Pending",
                    "last_error": "",
                    "region": doc_data["default_region"],
                }
            )

    return {
        **doc_data,
        "total_accounts": 0,
        "checked_in_today": 0,
        "pending_today": 0,
        "total_score": 0,
    }


def _is_session_active(acct: dict[str, Any]) -> bool:
    if not acct.get("session_active") or not acct.get("session_id"):
        return False
    exp = acct.get("session_expires_at") or ""
    if not exp:
        return False
    try:
        dt = datetime.fromisoformat(exp.replace("Z", "+00:00"))
        return dt > _utc_now() + timedelta(minutes=2)
    except Exception:
        return False


def get_project_workspace(uid: str, slug: str) -> dict[str, Any]:
    """Return project details, joined profile+account rows, and recent history."""
    db = get_firestore_client()
    uref = _user_ref(db, uid)
    pdoc_ref = uref.collection("projects").document(slug)
    pdoc = pdoc_ref.get()
    if not pdoc.exists:
        raise KeyError(f"Project '{slug}' not found.")

    pdata = pdoc.to_dict() or {}
    adapter_name = (pdata.get("adapter") or "custom").strip().lower()
    is_titanx = adapter_name == "titanx" or slug == "titanx"
    default_region = pdata.get("default_region", "TESTNET" if is_titanx else "ASN")
    today = _today_utc_str()

    profiles_map: dict[str, dict[str, Any]] = {
        doc.id: _sanitize_profile(doc.id, data)
        for doc in uref.collection("profiles").stream()
        if _wallet_ready(data := doc.to_dict() or {})
    }
    accounts_map: dict[str, dict[str, Any]] = {
        doc.id: (doc.to_dict() or {})
        for doc in pdoc_ref.collection("accounts").stream()
    }

    if is_titanx:
        missing_for_titanx = [pid for pid in profiles_map if pid not in accounts_map]
        if missing_for_titanx:
            for start in range(0, len(missing_for_titanx), 400):
                batch = db.batch()
                for pid in missing_for_titanx[start : start + 400]:
                    doc_init = _default_account_doc(pid, default_region, is_titanx=True)
                    batch.set(pdoc_ref.collection("accounts").document(pid), doc_init)
                    accounts_map[pid] = doc_init
                batch.commit()

    rows: list[dict[str, Any]] = []
    for pid, prof in profiles_map.items():
        acct = accounts_map.get(pid)
        if acct is None:
            continue
        checked_today = (
            acct.get("last_trade_date") == today if is_titanx else acct.get("last_checkin_date") == today
        )
        raw_score = float(acct.get("total_score", 0) or 0)
        score_val: int | float = int(raw_score) if raw_score.is_integer() else round(raw_score, 2)
        row: dict[str, Any] = {
            **prof,
            "enabled": bool(acct.get("enabled", True)),
            "total_score": score_val,
            "checkin_score": acct.get("checkin_score"),
            "social_score": acct.get("social_score"),
            "refer_score": acct.get("refer_score"),
            "website_rank": acct.get("website_rank"),
            "last_verified_at": acct.get("last_verified_at", ""),
            "streak": int(acct.get("streak", 0) or 0),
            "last_checkin_date": acct.get("last_checkin_date", ""),
            "last_checkin_at": acct.get("last_checkin_at", ""),
            "last_tx_hash": acct.get("last_tx_hash", ""),
            "last_status": "Success" if checked_today else acct.get("last_status", "Pending"),
            "checked_in_today": checked_today,
            "last_error": acct.get("last_error", ""),
            "region": acct.get("region") or default_region,
        }
        if is_titanx:
            traded_today = acct.get("last_trade_date") == today
            row.update(
                {
                    "session_active": _is_session_active(acct),
                    "session_expires_at": acct.get("session_expires_at", ""),
                    "party": acct.get("party", ""),
                    "account_id": acct.get("account_id", ""),
                    "balance_usdcx": round(float(acct.get("balance_usdcx", 0) or 0), 4),
                    "account_value_usdcx": round(float(acct.get("account_value_usdcx", 0) or 0), 4),
                    "daily_volume": round(float(acct.get("daily_volume", 0) or 0), 2) if traded_today else 0.0,
                    "total_volume": round(float(acct.get("total_volume", 0) or 0), 2),
                    "daily_pnl": round(float(acct.get("daily_pnl", 0) or 0), 4) if traded_today else 0.0,
                    "open_positions_count": int(acct.get("open_positions_count", 0) or 0),
                    "last_trade_date": acct.get("last_trade_date", ""),
                    "last_trade_at": acct.get("last_trade_at", ""),
                    "traded_today": traded_today,
                }
            )
        rows.append(row)

    rows.sort(key=lambda r: r["profile_name"].lower())

    history_docs = (
        pdoc_ref.collection("history")
        .order_by("timestamp", direction=fb_firestore.Query.DESCENDING)
        .limit(50)
        .stream()
    )
    history = [{"id": h.id, **(h.to_dict() or {})} for h in history_docs]

    enabled_rows = [r for r in rows if r["enabled"]]
    checked_count = sum(1 for r in enabled_rows if r["checked_in_today"])

    proj_out: dict[str, Any] = {
        "slug": pdata.get("slug", slug),
        "name": pdata.get("name", slug),
        "description": pdata.get("description", ""),
        "chain": pdata.get("chain", "BSC Mainnet"),
        "contract_address": pdata.get("contract_address", ""),
        "adapter": adapter_name,
        "default_region": default_region,
        "points_per_checkin": int(pdata.get("points_per_checkin", 5) or 5),
        "reminder_enabled": bool(pdata.get("reminder_enabled", True)),
        "reminder_hour_utc": int(pdata.get("reminder_hour_utc", 2) or 2),
        "total_accounts": len(enabled_rows),
        "checked_in_today": checked_count,
        "pending_today": max(0, len(enabled_rows) - checked_count),
        "total_score": round(sum(float(r["total_score"]) for r in enabled_rows), 2),
    }
    if float(proj_out["total_score"]).is_integer():
        proj_out["total_score"] = int(proj_out["total_score"])
    if is_titanx:
        proj_out.update(
            {
                "daily_volume": round(sum(float(r.get("daily_volume", 0) or 0) for r in enabled_rows), 2),
                "total_volume": round(sum(float(r.get("total_volume", 0) or 0) for r in enabled_rows), 2),
                "total_balance_usdcx": round(sum(float(r.get("balance_usdcx", 0) or 0) for r in enabled_rows), 2),
                "logged_in_count": sum(1 for r in enabled_rows if r.get("session_active")),
            }
        )

    return {
        "project": proj_out,
        "accounts": rows,
        "history": history,
        "today_utc": today,
    }


def _clean_field(value: Any) -> str:
    """Normalize optional string fields, treating '-' placeholders as empty."""
    if value is None:
        return ""
    cleaned = str(value).strip()
    if cleaned in ("-", "--", "N/A", "n/a"):
        return ""
    return cleaned


def _parse_csv_by_profile_and_address(
    csv_text: str | None,
) -> tuple[dict[str, dict[str, str]], dict[str, dict[str, str]]]:
    """Index CSV rows by lowercase profile name and lowercase EVM address."""
    if not csv_text or not csv_text.strip():
        return {}, {}
    cleaned = csv_text.lstrip("\ufeff")
    reader = csv.DictReader(io.StringIO(cleaned))
    by_prof: dict[str, dict[str, str]] = {}
    by_addr: dict[str, dict[str, str]] = {}
    for row in reader:
        norm_row = {
            (k or "").strip().lower(): (v or "").strip()
            for k, v in row.items()
            if k is not None
        }
        prof = norm_row.get("profile") or norm_row.get("profile_name") or norm_row.get("name") or ""
        addr = (
            norm_row.get("address")
            or norm_row.get("walletaddress")
            or norm_row.get("metamask_address")
            or ""
        )
        if prof:
            by_prof[prof.lower()] = norm_row
        if addr and Web3.is_address(addr):
            by_addr[addr.lower()] = norm_row
    return by_prof, by_addr


def _extract_row_pk(row: dict[str, str]) -> str:
    return (
        row.get("privatekey")
        or row.get("private_key")
        or row.get("encryptedprivatekey")
        or row.get("encrypted_private_key")
        or row.get("key")
        or ""
    ).strip()


def import_profiles_csv(
    uid: str,
    slug: str,
    chrome_profiles_csv: str | None = None,
    metamask_csv: str | None = None,
    discord_csv: str | None = None,
    twitter_csv: str | None = None,
    private_keys_csv: str | None = None,
    auto_derive_address: bool = False,
) -> dict[str, Any]:
    """Create/update profiles and encrypt private keys from uploaded CSV files."""
    db = get_firestore_client()
    uref = _user_ref(db, uid)
    pdoc_ref = uref.collection("projects").document(slug)
    pdoc = pdoc_ref.get()
    if not pdoc.exists:
        raise KeyError(f"Project '{slug}' not found.")

    default_region = (pdoc.to_dict() or {}).get("default_region", "ASN")
    settings = get_settings()

    mm_by_prof, _ = _parse_csv_by_profile_and_address(metamask_csv)
    disc_by_prof, _ = _parse_csv_by_profile_and_address(discord_csv)
    tw_by_prof, _ = _parse_csv_by_profile_and_address(twitter_csv)
    pk_by_prof, pk_by_addr = _parse_csv_by_profile_and_address(private_keys_csv)

    created = 0
    updated = 0
    keys_saved = 0
    key_errors: list[str] = []

    if chrome_profiles_csv and chrome_profiles_csv.strip():
        cleaned = chrome_profiles_csv.lstrip("\ufeff")
        reader = csv.DictReader(io.StringIO(cleaned))

        for row in reader:
            norm = {
                (k or "").strip().lower(): (v or "").strip()
                for k, v in row.items()
                if k is not None
            }
            profile_name = norm.get("profile") or norm.get("profile_name") or norm.get("name") or ""
            if not profile_name:
                continue

            key = profile_name.lower()
            pid = _profile_doc_id(profile_name)
            prof_ref = uref.collection("profiles").document(pid)
            existing_snap = prof_ref.get()
            existing = existing_snap.to_dict() or {}

            mm_row = mm_by_prof.get(key, {})
            disc_row = disc_by_prof.get(key, {})
            tw_row = tw_by_prof.get(key, {})

            raw_mm = (
                _clean_field(norm.get("metamask"))
                or _clean_field(norm.get("metamask_address"))
                or _clean_field(norm.get("walletaddress"))
                or _clean_field(norm.get("address"))
                or _clean_field(mm_row.get("address"))
                or _clean_field(mm_row.get("walletaddress"))
                or _clean_field(mm_row.get("metamask"))
                or existing.get("metamask_address", "")
            )
            if raw_mm and Web3.is_address(raw_mm):
                raw_mm = Web3.to_checksum_address(raw_mm)

            pk_row = pk_by_prof.get(key) or (pk_by_addr.get(raw_mm.lower()) if raw_mm else None) or {}
            raw_pk = _extract_row_pk(norm) or _extract_row_pk(pk_row)

            merged_profile: dict[str, Any] = {
                "profile_name": profile_name,
                "chrome_dir": (
                    _clean_field(norm.get("directory"))
                    or _clean_field(norm.get("chrome_dir"))
                    or _clean_field(norm.get("profileid"))
                    or _clean_field(mm_row.get("directory"))
                    or _clean_field(disc_row.get("directory"))
                    or _clean_field(tw_row.get("directory"))
                    or existing.get("chrome_dir", "")
                ),
                "email": (
                    _clean_field(norm.get("email"))
                    or _clean_field(norm.get("chromeemail"))
                    or _clean_field(mm_row.get("chromeemail"))
                    or _clean_field(mm_row.get("email"))
                    or _clean_field(disc_row.get("chromeemail"))
                    or _clean_field(disc_row.get("email"))
                    or _clean_field(tw_row.get("chromeemail"))
                    or _clean_field(tw_row.get("email"))
                    or existing.get("email", "")
                ),
                "discord_name": (
                    _clean_field(norm.get("discord"))
                    or _clean_field(norm.get("discord_name"))
                    or _clean_field(norm.get("discordusername"))
                    or _clean_field(disc_row.get("username"))
                    or _clean_field(disc_row.get("discordusername"))
                    or _clean_field(disc_row.get("discord"))
                    or existing.get("discord_name", "")
                ),
                "twitter_name": (
                    _clean_field(norm.get("twitter"))
                    or _clean_field(norm.get("twitter_name"))
                    or _clean_field(norm.get("xusername"))
                    or _clean_field(norm.get("x"))
                    or _clean_field(tw_row.get("username"))
                    or _clean_field(tw_row.get("xusername"))
                    or _clean_field(tw_row.get("twitter"))
                    or existing.get("twitter_name", "")
                ),
                "metamask_address": raw_mm,
                "phantom_address": (
                    _clean_field(norm.get("phantom"))
                    or _clean_field(norm.get("phantom_address"))
                    or existing.get("phantom_address", "")
                ),
                "has_private_key": bool(existing.get("has_private_key", False)),
                "updated_at": _utc_iso(),
            }

            if raw_pk:
                try:
                    resolved = (
                        decrypt_dpapi_hex_blob(raw_pk, expected_address=raw_mm or None)
                        if is_dpapi_hex_blob(raw_pk)
                        else raw_pk
                    )
                    canonical_pk, derived_addr = normalize_evm_private_key(
                        resolved, expected_address=raw_mm or None
                    )
                    merged_profile["encrypted_private_key"] = encrypt_secret(
                        settings.master_encryption_key, uid, canonical_pk
                    )
                    merged_profile["has_private_key"] = True
                    if auto_derive_address and not raw_mm:
                        merged_profile["metamask_address"] = derived_addr
                except ValueError as exc:
                    key_errors.append(f"{profile_name}: {exc}")
                    continue

            try:
                _validate_saved_pair(uid, existing, raw_mm, merged_profile.get("encrypted_private_key"))
            except ValueError:
                key_errors.append(f"{profile_name}: saved key does not match address")
                continue
            if not _wallet_ready({**existing, **merged_profile}):
                key_errors.append(f"{profile_name}: skipped, missing address or private key")
                continue
            if not existing_snap.exists:
                merged_profile.update(created_at=_utc_iso(), referral_id=merged_profile.get("referral_id", ""),
                                      buzz_status="Skipped", last_buzz_time=None)
                created += 1
            else:
                updated += 1

            prof_ref.set(merged_profile, merge=True)
            if raw_pk:
                keys_saved += 1

            acct_ref = pdoc_ref.collection("accounts").document(pid)
            if not acct_ref.get().exists:
                acct_ref.set(
                    {
                        "profile_id": pid,
                        "enabled": True,
                        "total_score": 0,
                        "streak": 0,
                        "last_checkin_date": "",
                        "last_checkin_at": "",
                        "last_tx_hash": "",
                        "last_status": "Pending",
                        "last_error": "",
                        "region": default_region,
                    }
                )
    elif private_keys_csv and private_keys_csv.strip():
        # Update keys on existing profiles directly from a standalone Private-Keys.csv
        by_pid: dict[str, tuple[Any, dict[str, Any]]] = {}
        by_name: dict[str, tuple[Any, dict[str, Any]]] = {}
        by_addr: dict[str, tuple[Any, dict[str, Any]]] = {}
        for doc in uref.collection("profiles").stream():
            data = doc.to_dict() or {}
            by_pid[doc.id] = (doc.reference, data)
            pname = (data.get("profile_name") or "").strip().lower()
            if pname:
                by_name[pname] = (doc.reference, data)
            maddr = (data.get("metamask_address") or "").strip().lower()
            if maddr:
                by_addr[maddr] = (doc.reference, data)

        cleaned_pk_csv = private_keys_csv.lstrip("\ufeff")
        pk_reader = csv.DictReader(io.StringIO(cleaned_pk_csv))
        for row in pk_reader:
            norm = {
                (k or "").strip().lower(): (v or "").strip()
                for k, v in row.items()
                if k is not None
            }
            prof_hint = norm.get("profile") or norm.get("profile_name") or norm.get("name") or ""
            addr_hint = (
                norm.get("address")
                or norm.get("walletaddress")
                or norm.get("metamask_address")
                or ""
            )
            raw_pk = _extract_row_pk(norm)
            if not raw_pk:
                continue

            expected = Web3.to_checksum_address(addr_hint) if addr_hint and Web3.is_address(addr_hint) else None
            try:
                resolved = (
                    decrypt_dpapi_hex_blob(raw_pk, expected_address=expected)
                    if is_dpapi_hex_blob(raw_pk)
                    else raw_pk
                )
                canonical_pk, derived_addr = normalize_evm_private_key(
                    resolved, expected_address=expected
                )
            except ValueError as exc:
                key_errors.append(f"{prof_hint or addr_hint or 'row'}: {exc}")
                continue

            match = None
            if expected and expected.lower() in by_addr:
                match = by_addr[expected.lower()]
            elif derived_addr.lower() in by_addr:
                match = by_addr[derived_addr.lower()]
            elif prof_hint:
                match = by_pid.get(_profile_doc_id(prof_hint)) or by_name.get(prof_hint.lower())

            if not match:
                key_errors.append(f"{prof_hint or derived_addr}: no matching profile found")
                continue

            ref, existing = match
            existing_addr = (existing.get("metamask_address") or "").strip()
            if existing_addr and existing_addr.lower() != derived_addr.lower():
                key_errors.append(
                    f"{existing.get('profile_name', ref.id)}: key belongs to {derived_addr}, expected {existing_addr}"
                )
                continue

            updates: dict[str, Any] = {
                "encrypted_private_key": encrypt_secret(
                    settings.master_encryption_key, uid, canonical_pk
                ),
                "has_private_key": True,
                "updated_at": _utc_iso(),
            }
            if not existing_addr and not auto_derive_address:
                key_errors.append(f"{ref.id}: missing MetaMask address")
                continue
            if auto_derive_address and not existing_addr:
                updates["metamask_address"] = derived_addr
            ref.set(updates, merge=True)
            keys_saved += 1
            updated += 1
    else:
        raise ValueError("Please upload at least Chrome-Profiles.csv or Private-Keys.csv.")

    return {
        "created": created,
        "updated": updated,
        "keys_saved": keys_saved,
        "key_errors": key_errors[:20],
        "total_processed": created + updated,
    }


def update_profile_details(uid: str, profile_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    """Update profile metadata and optionally store an encrypted write-only private key."""
    db = get_firestore_client()
    prof_ref = _user_ref(db, uid).collection("profiles").document(profile_id)
    snap = prof_ref.get()
    if not snap.exists:
        raise KeyError(f"Profile '{profile_id}' not found.")

    existing = snap.to_dict() or {}
    updates: dict[str, Any] = {"updated_at": _utc_iso()}

    for field in ("profile_name", "chrome_dir", "email", "discord_name", "twitter_name", "phantom_address"):
        if payload.get(field) is not None:
            updates[field] = str(payload[field]).strip()

    target_mm = existing.get("metamask_address", "")
    if payload.get("metamask_address") is not None:
        raw_mm = str(payload["metamask_address"]).strip()
        if raw_mm:
            if not Web3.is_address(raw_mm):
                raise ValueError("Invalid MetaMask EVM address.")
            raw_mm = Web3.to_checksum_address(raw_mm)
        updates["metamask_address"] = raw_mm
        target_mm = raw_mm

    raw_pk = (payload.get("private_key") or "").strip()
    if raw_pk:
        canonical_pk, derived_addr = normalize_evm_private_key(
            raw_pk, expected_address=target_mm or None
        )
        if payload.get("auto_derive_address") and not target_mm:
            updates["metamask_address"] = derived_addr
        settings = get_settings()
        updates["encrypted_private_key"] = encrypt_secret(
            settings.master_encryption_key, uid, canonical_pk
        )
        updates["has_private_key"] = True

    _validate_saved_pair(uid, existing, target_mm, raw_pk)
    if not _wallet_ready({**existing, **updates}):
        raise ValueError("A MetaMask address and matching private key are required.")
    prof_ref.set(updates, merge=True)
    refreshed = prof_ref.get().to_dict() or {}
    return _sanitize_profile(profile_id, refreshed)


def delete_profile_private_key(uid: str, profile_id: str) -> dict[str, Any]:
    """Remove the stored encrypted private key for a profile."""
    db = get_firestore_client()
    prof_ref = _user_ref(db, uid).collection("profiles").document(profile_id)
    if not prof_ref.get().exists:
        raise KeyError(f"Profile '{profile_id}' not found.")

    prof_ref.update(
        {
            "encrypted_private_key": fb_firestore.DELETE_FIELD,
            "has_private_key": False,
            "updated_at": _utc_iso(),
        }
    )
    return _sanitize_profile(profile_id, prof_ref.get().to_dict() or {})


def get_decrypted_key_for_buzz(uid: str, profile_id: str) -> tuple[dict[str, Any], str | None]:
    """Internal-only helper to fetch profile data and decrypt private key in memory."""
    db = get_firestore_client()
    snap = _user_ref(db, uid).collection("profiles").document(profile_id).get()
    if not snap.exists:
        raise KeyError(f"Profile '{profile_id}' not found.")
    data = snap.to_dict() or {}
    token = data.get("encrypted_private_key")
    if not token:
        return data, None
    settings = get_settings()
    pk = decrypt_secret(settings.master_encryption_key, uid, token)
    return data, pk


def record_buzz_result(
    uid: str,
    slug: str,
    profile_id: str,
    profile_name: str,
    metamask_address: str,
    status: str,
    region: str,
    tx_hash: str,
    fee_bnb: str,
    score_delta: int,
    error: str,
) -> dict[str, Any]:
    """Persist check-in outcome, score, streak, and history log atomically."""
    db = get_firestore_client()
    pdoc_ref = _user_ref(db, uid).collection("projects").document(slug)
    acct_ref = pdoc_ref.collection("accounts").document(profile_id)
    acct = acct_ref.get().to_dict() or {}

    now_iso = _utc_iso()
    today = _today_utc_str()
    yesterday = (_utc_now() - timedelta(days=1)).strftime("%Y-%m-%d")

    prev_score = int(acct.get("total_score", 0) or 0)
    prev_streak = int(acct.get("streak", 0) or 0)
    prev_date = acct.get("last_checkin_date", "")

    batch = db.batch()
    if slug == "4dlabs":
        batch.update(_user_ref(db, uid).collection("profiles").document(profile_id), {
            "buzz_status": status,
            "last_buzz_time": fb_firestore.SERVER_TIMESTAMP,
        })
    if status == "Success":
        new_streak = (prev_streak + 1) if prev_date == yesterday else (
            prev_streak if prev_date == today else 1
        )
        new_score = prev_score + score_delta
        batch.set(acct_ref,
            {
                "profile_id": profile_id,
                "enabled": True,
                "total_score": new_score,
                "streak": new_streak,
                "last_checkin_date": today,
                "last_checkin_at": now_iso,
                "last_tx_hash": tx_hash,
                "last_status": "Success",
                "last_error": "",
                "region": region,
            },
            merge=True,
        )
    else:
        new_score = prev_score
        new_streak = prev_streak
        batch.set(acct_ref,
            {
                "profile_id": profile_id,
                "enabled": True,
                "last_status": status,
                "last_error": error,
                "region": region,
            },
            merge=True,
        )

    history_entry = {
        "profile_id": profile_id,
        "profile_name": profile_name,
        "metamask_address": metamask_address,
        "region": region,
        "status": status,
        "tx_hash": tx_hash,
        "fee_bnb": fee_bnb,
        "score_delta": score_delta if status == "Success" else 0,
        "error": error,
        "timestamp": now_iso,
    }
    batch.create(pdoc_ref.collection("history").document(), history_entry)
    batch.commit()

    return {
        "profile_id": profile_id,
        "profile_name": profile_name,
        "status": status,
        "region": region,
        "tx_hash": tx_hash,
        "fee_bnb": fee_bnb,
        "score_delta": score_delta if status == "Success" else 0,
        "total_score": new_score,
        "streak": new_streak,
        "error": error,
        "timestamp": now_iso,
    }


def sync_verified_checkin(
    uid: str,
    slug: str,
    profile_id: str,
    checked_in_today: bool,
    region: str = "",
    tx_hash: str = "",
    website_score: float | None = None,
    checkin_score: float | None = None,
    social_score: float | None = None,
    refer_score: float | None = None,
    cumulative_rank: int | None = None,
    consecutive_days: int | None = None,
    profile_name: str = "",
    metamask_address: str = "",
) -> dict[str, Any]:
    """Sync live 4DLabs website / on-chain verification status and real points into Firestore."""
    db = get_firestore_client()
    pdoc_ref = _user_ref(db, uid).collection("projects").document(slug)
    acct_ref = pdoc_ref.collection("accounts").document(profile_id)
    acct = acct_ref.get().to_dict() or {}

    now_iso = _utc_iso()
    today = _today_utc_str()
    yesterday = (_utc_now() - timedelta(days=1)).strftime("%Y-%m-%d")
    prev_score = float(acct.get("total_score", 0) or 0)
    prev_streak = int(acct.get("streak", 0) or 0)
    prev_date = acct.get("last_checkin_date", "")

    def _clean_num(val: float) -> int | float:
        return int(val) if float(val).is_integer() else round(float(val), 2)

    updates: dict[str, Any] = {
        "profile_id": profile_id,
        "enabled": True,
        "last_verified_at": now_iso,
    }
    if website_score is not None:
        updates["total_score"] = _clean_num(website_score)
    if checkin_score is not None:
        updates["checkin_score"] = _clean_num(checkin_score)
    if social_score is not None:
        updates["social_score"] = _clean_num(social_score)
    if refer_score is not None:
        updates["refer_score"] = _clean_num(refer_score)
    if cumulative_rank is not None:
        updates["website_rank"] = int(cumulative_rank)
    if consecutive_days is not None:
        updates["streak"] = int(consecutive_days)

    if checked_in_today:
        updates["last_checkin_date"] = today
        updates["last_checkin_at"] = acct.get("last_checkin_at") or now_iso
        updates["last_status"] = "Success"
        updates["last_error"] = ""
        if "streak" not in updates:
            updates["streak"] = (
                (prev_streak + 1)
                if prev_date == yesterday
                else (prev_streak if prev_date == today else max(1, prev_streak))
            )
        if prev_date != today and "total_score" not in updates:
            points = int((pdoc_ref.get().to_dict() or {}).get("points_per_checkin", 5) or 5)
            updates["total_score"] = _clean_num(prev_score + points)
        if region:
            updates["region"] = region
        if tx_hash:
            updates["last_tx_hash"] = tx_hash

        # Record a synced history entry once per UTC day if not already logged today
        if prev_date != today:
            points_delta = int((pdoc_ref.get().to_dict() or {}).get("points_per_checkin", 5) or 5)
            pdoc_ref.collection("history").add(
                {
                    "profile_id": profile_id,
                    "profile_name": profile_name or profile_id,
                    "metamask_address": metamask_address,
                    "region": region or acct.get("region") or "ASN",
                    "status": "Success",
                    "tx_hash": tx_hash or acct.get("last_tx_hash", ""),
                    "fee_bnb": "0",
                    "score_delta": points_delta,
                    "error": "",
                    "source": "4DLabs Sync",
                    "timestamp": now_iso,
                }
            )

    else:
        updates.update(last_status="Pending", last_error="")
        if prev_date == today:
            # A stale local completion would otherwise block a verified retry.
            updates.update(last_checkin_date="", last_checkin_at="", last_tx_hash="")

    acct_ref.set(updates, merge=True)
    refreshed = acct_ref.get().to_dict() or {}
    raw_total = float(refreshed.get("total_score", 0) or 0)
    return {
        "checked_in_today": refreshed.get("last_checkin_date") == today,
        "total_score": _clean_num(raw_total),
        "checkin_score": refreshed.get("checkin_score"),
        "social_score": refreshed.get("social_score"),
        "refer_score": refreshed.get("refer_score"),
        "website_rank": refreshed.get("website_rank"),
        "streak": int(refreshed.get("streak", 0) or 0),
    }


def create_manual_profile(
    uid: str,
    payload: dict[str, Any],
    project_slug: str | None = None,
) -> dict[str, Any]:
    """Manually create (or update) a profile without CSV and optionally enroll in a project."""
    db = get_firestore_client()
    uref = _user_ref(db, uid)
    profile_name = (payload.get("profile_name") or "").strip()
    if not profile_name:
        raise ValueError("Profile name is required.")

    pid = _profile_doc_id(profile_name)
    prof_ref = uref.collection("profiles").document(pid)
    snap = prof_ref.get()
    existing = snap.to_dict() or {}

    raw_mm = (payload.get("metamask_address") or "").strip()
    if raw_mm:
        if not Web3.is_address(raw_mm):
            raise ValueError("Invalid MetaMask EVM address.")
        raw_mm = Web3.to_checksum_address(raw_mm)

    raw_pk = (payload.get("private_key") or "").strip()
    enc_pk = existing.get("encrypted_private_key")
    has_key = bool(existing.get("has_private_key", False))
    if raw_pk:
        canonical_pk, derived_addr = normalize_evm_private_key(
            raw_pk, expected_address=raw_mm or None
        )
        if payload.get("auto_derive_address") and not raw_mm:
            raw_mm = derived_addr
        settings = get_settings()
        enc_pk = encrypt_secret(settings.master_encryption_key, uid, canonical_pk)
        has_key = True

    doc_data: dict[str, Any] = {
        "profile_name": profile_name,
        "chrome_dir": (payload.get("chrome_dir") or existing.get("chrome_dir", "")).strip(),
        "email": (payload.get("email") or existing.get("email", "")).strip(),
        "discord_name": (payload.get("discord_name") or existing.get("discord_name", "")).strip(),
        "twitter_name": (payload.get("twitter_name") or existing.get("twitter_name", "")).strip(),
        "metamask_address": raw_mm or existing.get("metamask_address", ""),
        "phantom_address": (payload.get("phantom_address") or existing.get("phantom_address", "")).strip(),
        "has_private_key": has_key,
        "updated_at": _utc_iso(),
    }
    _validate_saved_pair(uid, existing, raw_mm, raw_pk)
    if not _wallet_ready({**doc_data, "encrypted_private_key": enc_pk}):
        raise ValueError("A MetaMask address and matching private key are required.")
    if payload.get("referral_id"):
        doc_data["referral_id"] = payload["referral_id"]
    if enc_pk:
        doc_data["encrypted_private_key"] = enc_pk
    if not snap.exists:
        doc_data.update(created_at=_utc_iso(), referral_id=doc_data.get("referral_id", ""),
                        buzz_status="Skipped", last_buzz_time=None)

    batch = db.batch()
    if payload.get("referral_id"):
        batch.create(prof_ref, doc_data)
    else:
        batch.set(prof_ref, doc_data, merge=True)

    target_projects = (
        [uref.collection("projects").document(project_slug)]
        if project_slug
        else [p.reference for p in uref.collection("projects").stream()]
    )
    for pdoc_ref in target_projects:
        psnap = pdoc_ref.get()
        if not psnap.exists:
            if project_slug:
                raise KeyError(f"Project '{project_slug}' not found.")
            continue
        default_region = (psnap.to_dict() or {}).get("default_region", "ASN")
        acct_ref = pdoc_ref.collection("accounts").document(pid)
        if not acct_ref.get().exists:
            batch.set(acct_ref,
                {
                    "profile_id": pid,
                    "enabled": True,
                    "total_score": 0,
                    "streak": 0,
                    "last_checkin_date": "",
                    "last_checkin_at": "",
                    "last_tx_hash": "",
                    "last_status": "Pending",
                    "last_error": "",
                    "region": default_region,
                }
            )

    batch.commit()
    return _sanitize_profile(pid, doc_data)


def delete_profile(uid: str, profile_id: str) -> None:
    """Delete a profile and its project enrollments."""
    db = get_firestore_client()
    uref = _user_ref(db, uid)
    prof_ref = uref.collection("profiles").document(profile_id)
    if not prof_ref.get().exists:
        raise KeyError(f"Profile '{profile_id}' not found.")
    batch = db.batch()
    for pdoc in uref.collection("projects").stream():
        batch.delete(pdoc.reference.collection("accounts").document(profile_id))
    batch.delete(prof_ref)
    batch.commit()


def get_titanx_session_bundle(uid: str, slug: str, profile_id: str) -> dict[str, Any] | None:
    """Decrypt stored TitanX ephemeral session key in memory if valid."""
    db = get_firestore_client()
    acct_ref = (
        _user_ref(db, uid)
        .collection("projects")
        .document(slug)
        .collection("accounts")
        .document(profile_id)
    )
    acct = acct_ref.get().to_dict() or {}
    if not _is_session_active(acct):
        return None
    enc = acct.get("encrypted_session_key")
    if not enc:
        return None
    try:
        priv_hex = decrypt_secret(get_settings().master_encryption_key, uid, enc)
    except Exception:
        return None
    return {
        "session_id": acct.get("session_id", ""),
        "session_priv_hex": priv_hex,
        "expires_at": acct.get("session_expires_at", ""),
        "account_id": acct.get("account_id", ""),
        "party": acct.get("party", ""),
    }


def save_titanx_session_bundle(
    uid: str,
    slug: str,
    profile_id: str,
    *,
    session_id: str,
    session_priv_hex: str,
    expires_at: str,
    account_id: str,
    party: str,
) -> None:
    """Persist TitanX session metadata and AES-256-GCM encrypted Ed25519 session key."""
    db = get_firestore_client()
    acct_ref = (
        _user_ref(db, uid)
        .collection("projects")
        .document(slug)
        .collection("accounts")
        .document(profile_id)
    )
    enc = encrypt_secret(get_settings().master_encryption_key, uid, session_priv_hex)
    acct_ref.set(
        {
            "profile_id": profile_id,
            "enabled": True,
            "session_active": bool(session_id and session_priv_hex),
            "session_id": session_id,
            "encrypted_session_key": enc,
            "session_expires_at": expires_at,
            "account_id": account_id,
            "party": party or "",
            "last_verified_at": _utc_iso(),
        },
        merge=True,
    )


def clear_titanx_session(uid: str, slug: str, profile_id: str) -> None:
    db = get_firestore_client()
    acct_ref = (
        _user_ref(db, uid)
        .collection("projects")
        .document(slug)
        .collection("accounts")
        .document(profile_id)
    )
    acct_ref.set(
        {
            "session_active": False,
            "session_id": "",
            "encrypted_session_key": "",
            "session_expires_at": "",
        },
        merge=True,
    )


def sync_titanx_account_stats(
    uid: str,
    slug: str,
    profile_id: str,
    stats: dict[str, Any],
) -> dict[str, Any]:
    """Update TitanX account balances, volume, points, positions, and status."""
    db = get_firestore_client()
    acct_ref = (
        _user_ref(db, uid)
        .collection("projects")
        .document(slug)
        .collection("accounts")
        .document(profile_id)
    )
    today = _today_utc_str()
    now_iso = _utc_iso()
    updates: dict[str, Any] = {
        "profile_id": profile_id,
        "enabled": True,
        "last_verified_at": now_iso,
    }
    for key in (
        "balance_usdcx",
        "account_value_usdcx",
        "daily_volume",
        "total_volume",
        "daily_pnl",
        "open_positions_count",
        "website_rank",
        "last_status",
        "last_error",
    ):
        if key in stats and stats[key] is not None:
            updates[key] = stats[key]
    if "points_total" in stats and stats["points_total"] is not None:
        pts = float(stats["points_total"])
        updates["total_score"] = int(pts) if pts.is_integer() else round(pts, 2)
    if stats.get("traded_now") or (float(stats.get("daily_volume") or 0) > 0 and stats.get("daily_volume_is_today")):
        updates["last_trade_date"] = today
        updates["last_trade_at"] = now_iso
    acct_ref.set(updates, merge=True)
    return updates


def record_titanx_history(
    uid: str,
    slug: str,
    profile_id: str,
    profile_name: str,
    metamask_address: str,
    *,
    action: str,
    status: str,
    market: str = "",
    side: str = "",
    size: str = "",
    price: str = "",
    volume_usdcx: float = 0.0,
    fee_usdcx: float = 0.0,
    realized_pnl: float = 0.0,
    order_id: str = "",
    error: str = "",
) -> dict[str, Any]:
    """Write an isolated TitanX event entry to projects/{slug}/history."""
    db = get_firestore_client()
    pdoc_ref = _user_ref(db, uid).collection("projects").document(slug)
    now_iso = _utc_iso()
    entry = {
        "profile_id": profile_id,
        "profile_name": profile_name,
        "metamask_address": metamask_address,
        "region": market or "TESTNET",
        "action": action,
        "status": status,
        "market": market,
        "side": side,
        "size": size,
        "price": price,
        "volume_usdcx": round(float(volume_usdcx), 2),
        "fee_usdcx": round(float(fee_usdcx), 6),
        "realized_pnl": round(float(realized_pnl), 4),
        "order_id": order_id,
        "tx_hash": "",
        "fee_bnb": "",
        "score_delta": 0,
        "error": error,
        "timestamp": now_iso,
    }
    pdoc_ref.collection("history").add(entry)
    return entry


def list_all_profiles(uid: str, *, ready_only: bool = False) -> list[dict[str, Any]]:
    """Return all profiles across the account enriched with aggregated scores & projects."""
    db = get_firestore_client()
    uref = _user_ref(db, uid)
    today = _today_utc_str()

    profiles: dict[str, dict[str, Any]] = {}
    for doc in uref.collection("profiles").stream():
        data = doc.to_dict() or {}
        if ready_only and not _wallet_ready(data):
            continue
        clean = _sanitize_profile(doc.id, data)
        clean["wallet_ready"] = _wallet_ready(data)
        clean["total_score"] = 0
        clean["checkin_score"] = None
        clean["social_score"] = None
        clean["refer_score"] = None
        clean["website_rank"] = None
        clean["last_verified_at"] = ""
        clean["max_streak"] = 0
        clean["checked_in_today"] = False
        clean["titanx_points"] = 0
        clean["titanx_volume"] = 0.0
        clean["projects"] = []
        profiles[doc.id] = clean

    for pdoc in uref.collection("projects").stream():
        pdata = pdoc.to_dict() or {}
        pname = pdata.get("name", pdoc.id)
        pslug = pdata.get("slug", pdoc.id)
        adapter_name = (pdata.get("adapter") or "custom").strip().lower()
        is_titanx = adapter_name == "titanx" or pslug == "titanx"
        for adoc in pdoc.reference.collection("accounts").stream():
            adata = adoc.to_dict() or {}
            if adoc.id not in profiles:
                continue
            prof = profiles[adoc.id]
            raw_s = float(adata.get("total_score", 0) or 0)
            acct_s: int | float = int(raw_s) if raw_s.is_integer() else round(raw_s, 2)
            if is_titanx:
                prof["titanx_points"] = acct_s
                prof["titanx_volume"] = round(float(adata.get("total_volume", 0) or 0), 2)
                prof["projects"].append(
                    {
                        "slug": pslug,
                        "name": pname,
                        "score": acct_s,
                        "streak": 0,
                        "checked_in_today": adata.get("last_trade_date") == today,
                    }
                )
                continue

            prof["total_score"] = round(float(prof["total_score"]) + raw_s, 2)
            if float(prof["total_score"]).is_integer():
                prof["total_score"] = int(prof["total_score"])
            if adata.get("checkin_score") is not None:
                prof["checkin_score"] = round(
                    float(prof["checkin_score"] or 0) + float(adata.get("checkin_score") or 0), 2
                )
            if adata.get("social_score") is not None:
                prof["social_score"] = round(
                    float(prof["social_score"] or 0) + float(adata.get("social_score") or 0), 2
                )
            if adata.get("refer_score") is not None:
                prof["refer_score"] = round(
                    float(prof["refer_score"] or 0) + float(adata.get("refer_score") or 0), 2
                )
            if adata.get("website_rank") is not None:
                prof["website_rank"] = int(adata["website_rank"])
            if adata.get("last_verified_at"):
                prof["last_verified_at"] = adata["last_verified_at"]
            prof["max_streak"] = max(prof["max_streak"], int(adata.get("streak", 0) or 0))
            if adata.get("last_checkin_date") == today:
                prof["checked_in_today"] = True
            prof["projects"].append(
                {
                    "slug": pslug,
                    "name": pname,
                    "score": acct_s,
                    "streak": int(adata.get("streak", 0) or 0),
                    "checked_in_today": adata.get("last_checkin_date") == today,
                }
            )

    out = list(profiles.values())
    out.sort(key=lambda p: p["profile_name"].lower())
    return out


def list_global_history(uid: str, limit: int = 200) -> list[dict[str, Any]]:
    """Aggregate recent check-in logs across all projects."""
    db = get_firestore_client()
    uref = _user_ref(db, uid)
    rows: list[dict[str, Any]] = []
    for pdoc in uref.collection("projects").stream():
        pdata = pdoc.to_dict() or {}
        pname = pdata.get("name", pdoc.id)
        slug = pdata.get("slug", pdoc.id)
        hist_stream = (
            pdoc.reference.collection("history")
            .order_by("timestamp", direction=fb_firestore.Query.DESCENDING)
            .limit(limit)
            .stream()
        )
        for h in hist_stream:
            hdata = h.to_dict() or {}
            rows.append(
                {
                    "id": h.id,
                    "project_slug": slug,
                    "project_name": pname,
                    **hdata,
                }
            )
    rows.sort(key=lambda r: r.get("timestamp", ""), reverse=True)
    return rows[:limit]


def get_analysis_overview(uid: str) -> dict[str, Any]:
    """Compute separated project analytics, 14-day trends, fees, and leaderboards in a single Firestore pass."""
    db = get_firestore_client()
    uref = _user_ref(db, uid)
    today = _today_utc_str()

    # Single scan of ready profiles (used across project summaries and leaderboard).
    profiles: dict[str, dict[str, Any]] = {}
    for doc in uref.collection("profiles").stream():
        data = doc.to_dict() or {}
        if not _wallet_ready(data):
            continue
        clean = _sanitize_profile(doc.id, data)
        clean["wallet_ready"] = True
        clean["total_score"] = 0
        clean["checkin_score"] = None
        clean["social_score"] = None
        clean["refer_score"] = None
        clean["website_rank"] = None
        clean["last_verified_at"] = ""
        clean["max_streak"] = 0
        clean["checked_in_today"] = False
        profiles[doc.id] = clean

    projects: list[dict[str, Any]] = []
    history: list[dict[str, Any]] = []
    titanx_accounts_raw: list[dict[str, Any]] = []
    titanx_proj: dict[str, Any] | None = None

    # Single scan of projects -> single pass over accounts and history per project.
    for pdoc in uref.collection("projects").stream():
        pdata = pdoc.to_dict() or {}
        pslug = pdata.get("slug") or pdoc.id
        pname = pdata.get("name", pdoc.id)
        adapter_name = (pdata.get("adapter") or "custom").strip().lower()
        is_titanx = adapter_name == "titanx" or pslug == "titanx"
        is_kin = adapter_name == "kin" or pslug == "kin-id"

        hist_stream = (
            pdoc.reference.collection("history")
            .order_by("timestamp", direction=fb_firestore.Query.DESCENDING)
            .limit(500)
            .stream()
        )
        for h in hist_stream:
            hdata = h.to_dict() or {}
            history.append(
                {
                    "id": h.id,
                    "project_slug": pslug,
                    "project_name": pname,
                    **hdata,
                }
            )

        if is_kin:
            kin_state = uref.collection("kin_miner").document("state").get().to_dict() or {}
            kin_linked = bool(kin_state.get("has_kin_session"))
            kin_active = bool(kin_state.get("is_miner_active"))
            kin_bal = round(float(kin_state.get("current_balance") or 0.0), 4)
            projects.append(
                {
                    "slug": pslug,
                    "name": pname,
                    "description": pdata.get("description", ""),
                    "chain": pdata.get("chain", "Kin Identity"),
                    "contract_address": "",
                    "adapter": "kin",
                    "default_region": "GLOBAL",
                    "points_per_checkin": 0,
                    "reminder_enabled": False,
                    "reminder_hour_utc": 2,
                    "total_accounts": 1 if kin_linked else 0,
                    "checked_in_today": 1 if (kin_state.get("last_checkin_at") or "").startswith(today) else 0,
                    "pending_today": 0 if (kin_state.get("last_checkin_at") or "").startswith(today) else (1 if kin_linked else 0),
                    "total_score": kin_bal,
                    "kin_linked": kin_linked,
                    "kin_is_mining": kin_active,
                    "kin_balance": kin_bal,
                    "kin_last_mined_at": kin_state.get("last_mined_at", ""),
                }
            )
            continue

        enabled_accounts: list[dict[str, Any]] = []
        for adoc in pdoc.reference.collection("accounts").stream():
            if adoc.id not in profiles:
                continue
            adata = adoc.to_dict() or {}
            prof = profiles[adoc.id]
            raw_s = float(adata.get("total_score", 0) or 0)

            if adata.get("enabled", True):
                enabled_accounts.append(adata)

            if is_titanx:
                titanx_accounts_raw.append(
                    {
                        "id": adoc.id,
                        "profile_name": prof["profile_name"],
                        "metamask_address": prof["metamask_address"],
                        "total_volume": float(adata.get("total_volume") or 0),
                        "daily_volume": float(adata.get("daily_volume") or 0) if adata.get("last_trade_date") == today else 0.0,
                        "points": int(raw_s) if raw_s.is_integer() else round(raw_s, 2),
                        "balance_usdcx": float(adata.get("balance_usdcx") or 0),
                        "session_active": bool(_is_session_active(adata)),
                        "traded_today": adata.get("last_trade_date") == today,
                    }
                )
                continue

            prof["total_score"] = round(float(prof["total_score"]) + raw_s, 2)
            if float(prof["total_score"]).is_integer():
                prof["total_score"] = int(prof["total_score"])
            if adata.get("checkin_score") is not None:
                prof["checkin_score"] = round(
                    float(prof["checkin_score"] or 0) + float(adata.get("checkin_score") or 0), 2
                )
            if adata.get("social_score") is not None:
                prof["social_score"] = round(
                    float(prof["social_score"] or 0) + float(adata.get("social_score") or 0), 2
                )
            if adata.get("refer_score") is not None:
                prof["refer_score"] = round(
                    float(prof["refer_score"] or 0) + float(adata.get("refer_score") or 0), 2
                )
            if adata.get("website_rank") is not None:
                prof["website_rank"] = int(adata["website_rank"])
            if adata.get("last_verified_at"):
                prof["last_verified_at"] = adata["last_verified_at"]
            prof["max_streak"] = max(prof["max_streak"], int(adata.get("streak", 0) or 0))
            if adata.get("last_checkin_date") == today:
                prof["checked_in_today"] = True

        if is_titanx:
            checked_today = sum(1 for a in enabled_accounts if a.get("last_trade_date") == today)
            daily_vol = round(
                sum(float(a.get("daily_volume", 0) or 0) for a in enabled_accounts if a.get("last_trade_date") == today),
                2,
            )
            total_vol = round(sum(float(a.get("total_volume", 0) or 0) for a in enabled_accounts), 2)
            total_bal = round(sum(float(a.get("balance_usdcx", 0) or 0) for a in enabled_accounts), 2)
            logged_in_count = sum(1 for a in enabled_accounts if _is_session_active(a))
        else:
            checked_today = sum(1 for a in enabled_accounts if a.get("last_checkin_date") == today)
            daily_vol = 0.0
            total_vol = 0.0
            total_bal = 0.0
            logged_in_count = 0

        total_score = sum(float(a.get("total_score", 0) or 0) for a in enabled_accounts)
        total_score_out: int | float = int(total_score) if float(total_score).is_integer() else round(total_score, 2)
        proj_summary: dict[str, Any] = {
            "slug": pslug,
            "name": pname,
            "description": pdata.get("description", ""),
            "chain": pdata.get("chain", "Custom"),
            "contract_address": pdata.get("contract_address", ""),
            "adapter": adapter_name,
            "default_region": pdata.get("default_region", "ASN"),
            "points_per_checkin": int(pdata.get("points_per_checkin", 5) or 5),
            "reminder_enabled": bool(pdata.get("reminder_enabled", True)),
            "reminder_hour_utc": int(pdata.get("reminder_hour_utc", 2) or 2),
            "total_accounts": len(enabled_accounts),
            "checked_in_today": checked_today,
            "pending_today": max(0, len(enabled_accounts) - checked_today),
            "total_score": total_score_out,
        }
        if is_titanx:
            proj_summary.update(
                {
                    "daily_volume": daily_vol,
                    "total_volume": total_vol,
                    "total_balance_usdcx": total_bal,
                    "logged_in_count": logged_in_count,
                }
            )
            titanx_proj = proj_summary
        projects.append(proj_summary)

    projects.sort(key=lambda item: (item["slug"] != "4dlabs", item["slug"] != "kin-id", item["slug"] != "titanx", item["name"].lower()))
    history.sort(key=lambda r: r.get("timestamp", ""), reverse=True)
    history = history[:500]

    today_dt = _utc_now().date()
    daily_map: dict[str, dict[str, Any]] = {}
    titanx_daily_map: dict[str, dict[str, Any]] = {}
    for offset in range(13, -1, -1):
        d_str = (today_dt - timedelta(days=offset)).strftime("%Y-%m-%d")
        daily_map[d_str] = {"date": d_str, "success": 0, "failed": 0, "score": 0}
        titanx_daily_map[d_str] = {"date": d_str, "volume": 0.0, "trades": 0, "failed": 0}

    total_success = 0
    total_failed = 0
    total_fee_bnb = 0.0

    titanx_trades = 0
    titanx_failed = 0
    titanx_fees_usdcx = 0.0

    for item in history:
        if item.get("project_slug") == "kin-id":
            continue
        is_tx = item.get("project_slug") == "titanx" or bool(item.get("action"))
        status_val = item.get("status", "")
        ts_date = (item.get("timestamp") or "")[:10]
        if is_tx:
            action = item.get("action", "")
            is_trade_evt = action in ("trade_open", "trade_close")
            if status_val == "Success" and is_trade_evt:
                titanx_trades += 1
                titanx_fees_usdcx += float(item.get("fee_usdcx") or 0)
                if ts_date in titanx_daily_map:
                    titanx_daily_map[ts_date]["trades"] += 1
                    titanx_daily_map[ts_date]["volume"] = round(
                        titanx_daily_map[ts_date]["volume"] + float(item.get("volume_usdcx") or 0),
                        2,
                    )
            elif status_val == "Failed":
                titanx_failed += 1
                if ts_date in titanx_daily_map:
                    titanx_daily_map[ts_date]["failed"] += 1
            continue

        if status_val == "Success":
            total_success += 1
            try:
                total_fee_bnb += float(item.get("fee_bnb") or 0)
            except ValueError:
                pass
            if ts_date in daily_map:
                daily_map[ts_date]["success"] += 1
                daily_map[ts_date]["score"] += int(item.get("score_delta") or 0)
        elif status_val == "Failed":
            total_failed += 1
            if ts_date in daily_map:
                daily_map[ts_date]["failed"] += 1

    total_attempts = total_success + total_failed
    success_rate = round((total_success / total_attempts) * 100, 1) if total_attempts else 0.0

    checkin_projects = [p for p in projects if p.get("adapter") != "titanx" and p.get("slug") != "titanx"]

    leaderboard = sorted(
        [
            {
                "id": p["id"],
                "profile_name": p["profile_name"],
                "chrome_dir": p["chrome_dir"],
                "email": p["email"],
                "metamask_address": p["metamask_address"],
                "total_score": p["total_score"],
                "checkin_score": p["checkin_score"],
                "social_score": p["social_score"],
                "refer_score": p["refer_score"],
                "website_rank": p["website_rank"],
                "last_verified_at": p["last_verified_at"],
                "max_streak": p["max_streak"],
                "checked_in_today": p["checked_in_today"],
                "has_private_key": p["has_private_key"],
            }
            for p in profiles.values()
        ],
        key=lambda x: (-float(x["total_score"]), -x["max_streak"], x["profile_name"].lower()),
    )

    titanx_leaderboard = sorted(
        titanx_accounts_raw,
        key=lambda x: (-x["total_volume"], -float(x["points"]), x["profile_name"].lower()),
    )

    return {
        "kpis": {
            "total_projects": len(projects),
            "total_profiles": len(profiles),
            "keys_configured": sum(1 for p in profiles.values() if p["has_private_key"]),
            "total_score": sum(p["total_score"] for p in checkin_projects),
            "total_checkins": total_success,
            "total_failed": total_failed,
            "success_rate": success_rate,
            "total_fee_bnb": f"{total_fee_bnb:.8f}",
            "pending_today": sum(p["pending_today"] for p in checkin_projects),
        },
        "daily_trend": list(daily_map.values()),
        "projects": projects,
        "leaderboard": leaderboard,
        "titanx_overview": {
            "enabled": titanx_proj is not None,
            "total_wallets": titanx_proj.get("total_accounts", 0) if titanx_proj else 0,
            "logged_in_wallets": titanx_proj.get("logged_in_count", 0) if titanx_proj else 0,
            "traded_today": titanx_proj.get("checked_in_today", 0) if titanx_proj else 0,
            "total_points": titanx_proj.get("total_score", 0) if titanx_proj else 0,
            "daily_volume": titanx_proj.get("daily_volume", 0.0) if titanx_proj else 0.0,
            "total_volume": titanx_proj.get("total_volume", 0.0) if titanx_proj else 0.0,
            "total_balance_usdcx": titanx_proj.get("total_balance_usdcx", 0.0) if titanx_proj else 0.0,
            "total_trades": titanx_trades,
            "total_failed": titanx_failed,
            "total_fees_usdcx": round(titanx_fees_usdcx, 4),
            "daily_trend": list(titanx_daily_map.values()),
            "leaderboard": titanx_leaderboard,
        },
    }


def collect_pending_reminders() -> list[dict[str, Any]]:
    """Collect pending check-in counts across allowlisted users for reminder notifications."""
    db = get_firestore_client()
    today = _today_utc_str()
    alerts: list[dict[str, Any]] = []

    for udoc in db.collection("users").stream():
        udata = udoc.to_dict() or {}
        email = udata.get("email", "")
        ready = _ready_ids(udoc.reference)
        for pdoc in udoc.reference.collection("projects").stream():
            pdata = pdoc.to_dict() or {}
            if not pdata.get("reminder_enabled", True):
                continue
            accounts = [a.to_dict() or {} for a in pdoc.reference.collection("accounts").stream() if a.id in ready]
            enabled = [a for a in accounts if a.get("enabled", True)]
            pending = sum(1 for a in enabled if a.get("last_checkin_date") != today)
            if pending > 0:
                alerts.append(
                    {
                        "uid": udoc.id,
                        "email": email,
                        "project": pdata.get("name", pdoc.id),
                        "pending": pending,
                        "total": len(enabled),
                    }
                )
    return alerts


# ---------------------------------------------------------------------------
# Kin ID (com.kin.id) encrypted session & 6-hour auto-mint Firestore storage
# ---------------------------------------------------------------------------


def _kin_state_ref(db, uid: str):
    return _user_ref(db, uid).collection("kin_miner").document("state")


def get_kin_state(uid: str) -> dict[str, Any]:
    db = get_firestore_client()
    return _kin_state_ref(db, uid).get().to_dict() or {}


def get_decrypted_kin_token(uid: str) -> str:
    state = get_kin_state(uid)
    enc = state.get("encrypted_kin_session_token") or ""
    if not enc:
        return ""
    return decrypt_secret(get_settings().master_encryption_key, uid, enc)


def get_decrypted_kin_refresh_token(uid: str) -> str:
    state = get_kin_state(uid)
    enc = state.get("encrypted_kin_refresh_token") or ""
    if not enc:
        return ""
    return decrypt_secret(get_settings().master_encryption_key, uid, enc)


def save_kin_session(
    uid: str,
    raw_token: str,
    account_label: str = "",
    auto_mint_enabled: bool = True,
    *,
    refresh_token: str = "",
    expires_at: str = "",
) -> dict[str, Any]:
    token = (raw_token or "").strip()
    if not token:
        raise ValueError("Kin ID session token is required.")
    secret = get_settings().master_encryption_key
    if not secret:
        raise ValueError("MASTER_ENCRYPTION_KEY is not configured on the server.")
    encrypted = encrypt_secret(secret, uid, token)
    db = get_firestore_client()
    ref = _kin_state_ref(db, uid)
    updates: dict[str, Any] = {
        "encrypted_kin_session_token": encrypted,
        "has_kin_session": True,
        "kin_account_label": account_label or "Linked Kin ID",
        "auto_mint_enabled": bool(auto_mint_enabled),
        "kin_token_expires_at": expires_at or "",
        "last_error": "",
        "updated_at": _utc_iso(),
    }
    if refresh_token and refresh_token.strip():
        updates["encrypted_kin_refresh_token"] = encrypt_secret(secret, uid, refresh_token.strip())
        updates["has_kin_refresh_token"] = True
    ref.set(updates, merge=True)
    return ref.get().to_dict() or updates


def clear_kin_session(uid: str) -> None:
    db = get_firestore_client()
    _kin_state_ref(db, uid).set(
        {
            "encrypted_kin_session_token": "",
            "encrypted_kin_refresh_token": "",
            "has_kin_session": False,
            "has_kin_refresh_token": False,
            "kin_token_expires_at": "",
            "is_miner_active": False,
            "auto_mint_enabled": False,
            "last_error": "",
            "updated_at": _utc_iso(),
        },
        merge=True,
    )


def update_kin_state(uid: str, updates: dict[str, Any]) -> dict[str, Any]:
    db = get_firestore_client()
    ref = _kin_state_ref(db, uid)
    payload = {**updates, "updated_at": _utc_iso()}
    ref.set(payload, merge=True)
    return ref.get().to_dict() or payload


def record_kin_history(
    uid: str,
    action: str,
    status: str,
    *,
    error: str = "",
    score_delta: float = 0.0,
) -> None:
    db = get_firestore_client()
    uref = _user_ref(db, uid)
    pdoc = uref.collection("projects").document("kin-id")
    pdoc.collection("history").add(
        {
            "profile_id": "kin-main",
            "profile_name": f"Kin ID ({action})",
            "metamask_address": "",
            "region": "GLOBAL",
            "action": action,
            "status": status,
            "tx_hash": "",
            "fee_bnb": "0",
            "score_delta": score_delta,
            "error": error[:220] if error else "",
            "timestamp": _utc_iso(),
        }
    )


def list_linked_kin_users() -> list[dict[str, Any]]:
    """Return all users with an encrypted Kin ID session linked and auto-mint enabled."""
    db = get_firestore_client()
    linked: list[dict[str, Any]] = []
    for udoc in db.collection("users").stream():
        state = udoc.reference.collection("kin_miner").document("state").get().to_dict() or {}
        if state.get("has_kin_session") and state.get("encrypted_kin_session_token"):
            linked.append({"uid": udoc.id, "state": state})
    return linked
