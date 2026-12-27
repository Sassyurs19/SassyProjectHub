"""Kin ID (com.kin.id) API client for https://api.kinidentity.com.

Static inspection & live probing show Kin ID uses Logto OAuth2 backed by
Better-Auth-style session endpoints (`/api/auth/get-session`) and protected
`/api/kind/*` endpoints accepting a Bearer token or session cookie.
"""

import base64
from datetime import datetime, timezone
import json
import logging
from typing import Any

import httpx

logger = logging.getLogger("kin")

KIN_BASE_URL = "https://api.kinidentity.com"
LOGTO_ISSUER = "https://auth.kinidentity.com/oidc"
LOGTO_AUTH_ENDPOINT = f"{LOGTO_ISSUER}/auth"
LOGTO_TOKEN_ENDPOINT = f"{LOGTO_ISSUER}/token"
LOGTO_USERINFO_ENDPOINT = f"{LOGTO_ISSUER}/me"
LOGTO_DISCOVERY_URL = f"{LOGTO_ISSUER}/.well-known/openid-configuration"

MINING_CYCLE_HOURS = 6
MINING_STOP_HOURS = 7
MINING_CYCLE_SECONDS = MINING_CYCLE_HOURS * 3600
MINING_STOP_SECONDS = MINING_STOP_HOURS * 3600

SESSION_PATH = "/api/auth/get-session"
CHECKIN_PATH = "/api/kind/checkin"
MINING_START_PATH = "/api/kind/mining/start"
MINING_SHARE_PATH = "/api/kind/mining/share"
LEADERBOARD_PATH = "/api/leaderboard"
STATS_CANDIDATE_PATHS = (
    "/api/kind/stats",
    "/api/kind/status",
    "/api/kind/balance",
    "/api/kind/mining/status",
)


class KinApiError(RuntimeError):
    """Raised when api.kinidentity.com rejects or fails a request."""

    def __init__(self, message: str, status_code: int | None = None) -> None:
        super().__init__(message)
        self.status_code = status_code


def _auth_headers(session_token: str) -> dict[str, str]:
    token = (session_token or "").strip()
    if not token:
        raise KinApiError("Kin ID session token is required.", status_code=401)
    headers = {
        "Accept": "application/json",
        "Content-Type": "application/json",
    }
    if "=" in token and ";" in token or token.lower().startswith("better-auth.") or token.lower().startswith("__secure-"):
        headers["Cookie"] = token
    elif "=" in token and not token.startswith("eyJ"):
        headers["Cookie"] = token
    else:
        raw = token[7:].strip() if token.lower().startswith("bearer ") else token
        headers["Authorization"] = f"Bearer {raw}"
    return headers


def _extract_nested(payload: Any, keys: tuple[str, ...]) -> Any:
    if not isinstance(payload, dict):
        return None
    for k in keys:
        if k in payload and payload[k] is not None:
            return payload[k]
    for container in ("data", "stats", "mining", "user", "result"):
        sub = payload.get(container)
        if isinstance(sub, dict):
            found = _extract_nested(sub, keys)
            if found is not None:
                return found
    return None


def _to_float_or_none(value: Any) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _to_bool_or_none(value: Any) -> bool | None:
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)) and value in (0, 1):
        return bool(value)
    if isinstance(value, str):
        low = value.strip().lower()
        if low in ("true", "1", "active", "mining", "running"):
            return True
        if low in ("false", "0", "inactive", "idle", "stopped"):
            return False
    return None


def parse_kin_stats(payload: Any) -> dict[str, Any]:
    """Best-effort parser for Kin ID stats/balance/mining status JSON shapes."""
    balance = _to_float_or_none(
        _extract_nested(
            payload,
            ("balance", "current_balance", "kin_balance", "available_balance", "points", "total_balance", "total"),
        )
    )
    rate = _to_float_or_none(
        _extract_nested(
            payload,
            ("mining_rate", "miningRate", "rate_per_hour", "ratePerHour", "kin_per_hour", "rate"),
        )
    )
    is_mining = _to_bool_or_none(
        _extract_nested(payload, ("is_mining", "isMining", "is_miner_active", "active", "mining"))
    )
    return {
        "balance": balance,
        "mining_rate": rate,
        "is_mining": is_mining,
        "raw_keys": sorted(payload.keys()) if isinstance(payload, dict) else [],
    }


def _request(
    method: str,
    path: str,
    session_token: str,
    *,
    json_body: dict[str, Any] | None = None,
    timeout: float = 15.0,
) -> Any:
    url = f"{KIN_BASE_URL}{path}"
    headers = _auth_headers(session_token)
    try:
        with httpx.Client(timeout=timeout) as client:
            resp = client.request(method, url, headers=headers, json=json_body)
    except httpx.HTTPError as exc:
        raise KinApiError(f"Network error contacting Kin ID: {exc}") from exc

    if resp.status_code == 401:
        raise KinApiError("Kin ID session expired or unauthorized (401).", status_code=401)
    if resp.status_code >= 400:
        detail = ""
        try:
            body = resp.json()
            if isinstance(body, dict):
                detail = str(body.get("error") or body.get("message") or "")
        except Exception:
            detail = (resp.text or "")[:160]
        raise KinApiError(
            f"Kin ID returned HTTP {resp.status_code}{': ' + detail if detail else ''}",
            status_code=resp.status_code,
        )

    if not (resp.text or "").strip():
        return {}
    try:
        return resp.json()
    except Exception:
        return {"raw": resp.text[:300]}


def get_session(session_token: str) -> dict[str, Any]:
    """Validate token against GET /api/auth/get-session."""
    data = _request("GET", SESSION_PATH, session_token)
    if not data or data == "null":
        raise KinApiError("Kin ID returned no active session for this token.", status_code=401)
    label = (
        _extract_nested(data, ("email", "username", "name", "handle", "id", "sub"))
        or "Linked Kin ID"
    )
    return {
        "valid": True,
        "account_label": str(label)[:120],
        "session": data if isinstance(data, dict) else {},
        "parsed": parse_kin_stats(data),
    }


def parse_kin_leaderboard(payload: Any) -> dict[str, Any]:
    """Best-effort extractor for Kin ID rank/points from /api/leaderboard responses."""
    rank = _to_float_or_none(
        _extract_nested(payload, ("rank", "my_rank", "myRank", "position", "userRank"))
    )
    points = _to_float_or_none(
        _extract_nested(payload, ("points", "score", "balance", "total_points", "totalPoints", "myPoints"))
    )
    entries: list[Any] = []
    if isinstance(payload, list):
        entries = payload[:25]
    elif isinstance(payload, dict):
        for key in ("leaderboard", "entries", "items", "data", "ranks", "users"):
            val = payload.get(key)
            if isinstance(val, list):
                entries = val[:25]
                break
    return {
        "rank": int(rank) if rank is not None else None,
        "points": points,
        "entries_count": len(entries),
        "raw_keys": sorted(payload.keys()) if isinstance(payload, dict) else [],
    }


def get_leaderboard(session_token: str) -> dict[str, Any]:
    """Call GET /api/leaderboard (confirmed active endpoint requiring auth)."""
    raw = _request("GET", LEADERBOARD_PATH, session_token)
    return {"raw": raw, "parsed": parse_kin_leaderboard(raw)}


def get_stats(session_token: str) -> dict[str, Any]:
    """Probe candidate balance/stats endpoints until one succeeds."""
    last_err: KinApiError | None = None
    for path in STATS_CANDIDATE_PATHS:
        try:
            payload = _request("GET", path, session_token)
            parsed = parse_kin_stats(payload)
            parsed["source"] = path
            return parsed
        except KinApiError as exc:
            last_err = exc
            if exc.status_code == 401:
                raise
            continue
    if last_err is not None:
        raise last_err
    raise KinApiError("No Kin ID stats endpoint responded.")


def checkin(session_token: str) -> dict[str, Any]:
    """Call POST /api/kind/checkin and also return inferred balance/rate fields if present."""
    raw = _request("POST", CHECKIN_PATH, session_token, json_body={})
    return {"raw": raw, "parsed": parse_kin_stats(raw)}


def start_mining(session_token: str) -> dict[str, Any]:
    """Call POST /api/kind/mining/start and also return inferred balance/rate fields if present."""
    raw = _request("POST", MINING_START_PATH, session_token, json_body={})
    return {"raw": raw, "parsed": parse_kin_stats(raw)}


def share_mining(session_token: str) -> dict[str, Any]:
    """Call POST /api/kind/mining/share (end/claim 6-hour mining cycle)."""
    raw = _request("POST", MINING_SHARE_PATH, session_token, json_body={})
    return {"raw": raw, "parsed": parse_kin_stats(raw)}


def parse_jwt_exp_iso(token: str) -> str:
    """Decode JWT exp claim without signature verification to schedule proactive refreshes."""
    raw = (token or "").strip()
    if raw.lower().startswith("bearer "):
        raw = raw[7:].strip()
    parts = raw.split(".")
    if len(parts) != 3:
        return ""
    try:
        padded = parts[1] + "=" * (-len(parts[1]) % 4)
        claims = json.loads(base64.urlsafe_b64decode(padded).decode("utf-8"))
        exp = claims.get("exp")
        if exp is None:
            return ""
        return datetime.fromtimestamp(float(exp), tz=timezone.utc).isoformat()
    except Exception:
        return ""


def is_token_expiring_soon(token: str, expires_at_iso: str = "", skew_seconds: int = 120) -> bool:
    """Return True if token expiry is known and within skew_seconds of now."""
    target_iso = expires_at_iso or parse_jwt_exp_iso(token)
    if not target_iso:
        return False
    try:
        exp_dt = datetime.fromisoformat(target_iso.replace("Z", "+00:00"))
        if exp_dt.tzinfo is None:
            exp_dt = exp_dt.replace(tzinfo=timezone.utc)
        return (exp_dt - datetime.now(timezone.utc)).total_seconds() <= skew_seconds
    except ValueError:
        return False


def _token_request(form_data: dict[str, str]) -> dict[str, Any]:
    try:
        with httpx.Client(timeout=15.0) as client:
            resp = client.post(
                LOGTO_TOKEN_ENDPOINT,
                headers={"Accept": "application/json", "Content-Type": "application/x-www-form-urlencoded"},
                data=form_data,
            )
    except httpx.HTTPError as exc:
        raise KinApiError(f"Network error contacting Logto token endpoint: {exc}") from exc

    if resp.status_code >= 400:
        detail = ""
        try:
            body = resp.json()
            if isinstance(body, dict):
                detail = str(body.get("error_description") or body.get("error") or "")
        except Exception:
            detail = (resp.text or "")[:160]
        raise KinApiError(
            f"Logto token error (HTTP {resp.status_code}){': ' + detail if detail else ''}",
            status_code=resp.status_code,
        )

    data = resp.json()
    access_token = str(data.get("access_token") or "")
    if not access_token:
        raise KinApiError("Logto token response did not include an access_token.")
    expires_in = data.get("expires_in")
    expires_at = ""
    if expires_in is not None:
        try:
            expires_at = datetime.fromtimestamp(
                datetime.now(timezone.utc).timestamp() + float(expires_in), tz=timezone.utc
            ).isoformat()
        except (TypeError, ValueError):
            expires_at = ""
    if not expires_at:
        expires_at = parse_jwt_exp_iso(access_token)
    return {
        "access_token": access_token,
        "refresh_token": str(data.get("refresh_token") or ""),
        "id_token": str(data.get("id_token") or ""),
        "expires_at": expires_at,
    }


def exchange_pkce_code(
    *,
    code: str,
    code_verifier: str,
    redirect_uri: str,
    client_id: str,
    client_secret: str = "",
    resource: str = "",
) -> dict[str, Any]:
    """Exchange a Logto OIDC PKCE authorization code for access + refresh tokens."""
    form = {
        "grant_type": "authorization_code",
        "code": code.strip(),
        "code_verifier": code_verifier.strip(),
        "redirect_uri": redirect_uri.strip(),
        "client_id": client_id.strip(),
    }
    if client_secret:
        form["client_secret"] = client_secret.strip()
    if resource:
        form["resource"] = resource.strip()
    return _token_request(form)


def refresh_logto_token(
    *,
    refresh_token: str,
    client_id: str,
    client_secret: str = "",
    resource: str = "",
) -> dict[str, Any]:
    """Refresh an expired Logto access token using the stored refresh token."""
    form = {
        "grant_type": "refresh_token",
        "refresh_token": refresh_token.strip(),
        "client_id": client_id.strip(),
    }
    if client_secret:
        form["client_secret"] = client_secret.strip()
    if resource:
        form["resource"] = resource.strip()
    return _token_request(form)


def compute_cycle_timing(last_mined_at: str, is_mining: bool) -> dict[str, Any]:
    """Compute next start (6h) or stop/share (7h) timestamp & remaining seconds."""
    threshold_hours = MINING_STOP_HOURS if is_mining else MINING_CYCLE_HOURS
    threshold_seconds = threshold_hours * 3600
    if not last_mined_at:
        return {
            "next_check_in": "",
            "next_mint_in_seconds": 0,
            "cycle_ready": True,
            "cycle_hours": threshold_hours,
        }
    try:
        dt = datetime.fromisoformat(last_mined_at.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return {
            "next_check_in": "",
            "next_mint_in_seconds": 0,
            "cycle_ready": True,
            "cycle_hours": threshold_hours,
        }
    now = datetime.now(timezone.utc)
    elapsed = (now - dt).total_seconds()
    remaining = max(0, int(threshold_seconds - elapsed))
    target_ts = datetime.fromtimestamp(dt.timestamp() + threshold_seconds, tz=timezone.utc)
    return {
        "next_check_in": target_ts.isoformat(),
        "next_mint_in_seconds": remaining,
        "cycle_ready": remaining == 0,
        "cycle_hours": threshold_hours,
    }
