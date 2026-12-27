"""Application configuration loaded from environment variables."""

from functools import lru_cache
import os
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent / ".env")


class Settings:
    """Runtime settings for both local execution and Render deployment."""

    def __init__(self) -> None:
        raw_emails = os.getenv("ALLOWED_EMAILS", "")
        self.allowed_emails: set[str] = {
            e.strip().lower() for e in raw_emails.split(",") if e.strip()
        }
        self.master_encryption_key: str = os.getenv("MASTER_ENCRYPTION_KEY", "").strip()
        self.firebase_credentials_path: str = os.getenv(
            "FIREBASE_CREDENTIALS_PATH", "./serviceAccountKey.json"
        ).strip()
        self.firebase_service_account_json: str = os.getenv(
            "FIREBASE_SERVICE_ACCOUNT_JSON", ""
        ).strip()
        raw_origins = os.getenv(
            "CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000"
        )
        self.cors_origins: list[str] = [
            o.strip() for o in raw_origins.split(",") if o.strip()
        ]
        self.cron_secret: str = os.getenv("CRON_SECRET", "").strip()
        self.reminder_discord_webhook_url: str = os.getenv(
            "REMINDER_DISCORD_WEBHOOK_URL", ""
        ).strip()
        self.bsc_rpc_urls: list[str] = [
            u.strip()
            for u in os.getenv(
                "BSC_RPC_URLS",
                "https://bsc-dataseed.binance.org/,https://bsc-dataseed.bnbchain.org,https://bsc-dataseed1.defibit.io/",
            ).split(",")
            if u.strip()
        ]
        self.kin_oidc_client_id: str = os.getenv("KIN_OIDC_CLIENT_ID", "").strip()
        self.kin_oidc_client_secret: str = os.getenv("KIN_OIDC_CLIENT_SECRET", "").strip()
        self.kin_oidc_redirect_uri: str = os.getenv(
            "KIN_OIDC_REDIRECT_URI",
            "https://sassyprojecthub.web.app/project?slug=kin-id",
        ).strip()
        self.kin_oidc_scopes: str = os.getenv(
            "KIN_OIDC_SCOPES",
            "openid profile email offline_access",
        ).strip()
        self.kin_oidc_resource: str = os.getenv(
            "KIN_OIDC_RESOURCE",
            "https://api.kinidentity.com",
        ).strip()


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
