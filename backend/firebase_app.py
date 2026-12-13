"""Firebase Admin SDK initialization shared across auth and Firestore."""

import json
from pathlib import Path

import firebase_admin
from firebase_admin import credentials, firestore

from config import get_settings

_INITIALIZED = False


def ensure_firebase() -> None:
    """Initialize Firebase Admin once from inline JSON or local credentials file."""
    global _INITIALIZED
    if _INITIALIZED or firebase_admin._apps:
        _INITIALIZED = True
        return

    settings = get_settings()
    if settings.firebase_service_account_json:
        info = json.loads(settings.firebase_service_account_json)
        cred = credentials.Certificate(info)
    else:
        cred_path = Path(settings.firebase_credentials_path)
        if not cred_path.is_absolute():
            cred_path = Path(__file__).resolve().parent / cred_path
        if not cred_path.exists():
            raise RuntimeError(
                f"Firebase credentials not found at {cred_path}. "
                "Set FIREBASE_SERVICE_ACCOUNT_JSON or add serviceAccountKey.json."
            )
        cred = credentials.Certificate(str(cred_path))

    firebase_admin.initialize_app(cred)
    _INITIALIZED = True


def get_firestore_client():
    """Return an initialized Firestore client."""
    ensure_firebase()
    return firestore.client()
