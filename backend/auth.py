"""Firebase Google ID token verification and 3-user email allowlist enforcement."""

from dataclasses import dataclass

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from firebase_admin import auth as fb_auth

from config import get_settings
from firebase_app import ensure_firebase

_bearer = HTTPBearer(auto_error=False)


@dataclass(frozen=True)
class AuthUser:
    uid: str
    email: str
    name: str
    picture: str


def require_allowed_user(
    creds: HTTPAuthorizationCredentials | None = Depends(_bearer),
) -> AuthUser:
    """Verify the Firebase Google ID token and enforce the 3-email allowlist."""
    if creds is None or not creds.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Authorization Bearer token.",
        )

    ensure_firebase()
    try:
        decoded = fb_auth.verify_id_token(creds.credentials)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Invalid or expired auth token: {exc}",
        ) from exc

    email = (decoded.get("email") or "").strip().lower()
    if not email or not decoded.get("email_verified", False):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="A verified Google email is required.",
        )

    settings = get_settings()
    if settings.allowed_emails and email not in settings.allowed_emails:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Private Beta: this Google account is not on the 3-user allowlist.",
        )

    return AuthUser(
        uid=decoded["uid"],
        email=email,
        name=(decoded.get("name") or email.split("@")[0]),
        picture=(decoded.get("picture") or ""),
    )
