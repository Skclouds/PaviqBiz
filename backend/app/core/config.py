"""Application settings, loaded from environment variables (and .env in development)."""

from functools import lru_cache
from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_INSECURE_DEFAULT_SECRET = "change-me-in-development-only-not-a-real-secret"  # noqa: S105


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        # Root .env when run from backend/, local .env as an override. Real env vars win.
        env_file=("../.env", ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "PaviqBiz API"
    APP_VERSION: str = "0.1.0"
    ENVIRONMENT: Literal["development", "test", "staging", "production"] = "development"
    LOG_LEVEL: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"

    DATABASE_URL: str = "postgresql+psycopg://paviqbiz:paviqbiz@127.0.0.1:5432/paviqbiz"
    DB_POOL_SIZE: int = Field(default=5, ge=1)
    DB_MAX_OVERFLOW: int = Field(default=10, ge=0)

    SECRET_KEY: str = _INSECURE_DEFAULT_SECRET
    ACCESS_TOKEN_EXPIRE_MINUTES: int = Field(default=15, ge=1)
    REFRESH_TOKEN_EXPIRE_DAYS: int = Field(default=7, ge=1)

    # Auth cookies. COOKIE_SECURE defaults to on everywhere except development/test (plain HTTP).
    COOKIE_SECURE: bool | None = None
    COOKIE_DOMAIN: str | None = None

    # Failed logins allowed per (IP, email) within the window before returning 429.
    LOGIN_MAX_ATTEMPTS: int = Field(default=5, ge=1)
    LOGIN_WINDOW_SECONDS: int = Field(default=900, ge=1)

    # Business dates (e.g. a sale's date) are "today" in this zone, not the server's UTC date.
    BUSINESS_TIMEZONE: str = "Asia/Kolkata"

    # Folder with DejaVuSans.ttf / DejaVuSans-Bold.ttf for PDFs (₹ needs a Unicode font).
    # Unset = look in the usual system font folders (the Docker image installs DejaVu).
    PDF_FONT_DIR: str | None = None

    # The web app's public address: links in emails point here (no trailing slash).
    APP_URL: str = "http://localhost:3000"

    # Transactional email (Phase 13). "smtp" sends through any SMTP provider (SES, Brevo,
    # Zoho, Mailpit locally); "console" prints emails to the log (development only);
    # "memory" keeps them in memory (tests). Unset = console in development, memory in tests.
    EMAIL_BACKEND: Literal["smtp", "console", "memory"] | None = None
    EMAIL_FROM: str = "PaviqBiz <no-reply@localhost>"
    EMAIL_REPLY_TO: str | None = None
    SMTP_HOST: str | None = None
    SMTP_PORT: int = 587
    SMTP_USERNAME: str | None = None
    SMTP_PASSWORD: str | None = None
    # "starttls" (port 587), "ssl" (port 465) or "none" (local catchers like Mailpit only).
    SMTP_SECURITY: Literal["starttls", "ssl", "none"] = "starttls"
    SMTP_TIMEOUT_SECONDS: int = Field(default=10, ge=1, le=60)

    # Customer messaging (Phase 17). WhatsApp goes through Meta's WhatsApp Cloud API with each
    # business's own number and access token (entered in Settings → Messaging). "fake" accepts
    # messages without sending them (development / tests); "disabled" turns WhatsApp off.
    # Unset = fake in development and tests, disabled elsewhere.
    WHATSAPP_PROVIDER: Literal["meta", "fake", "disabled"] | None = None
    WHATSAPP_GRAPH_URL: str = "https://graph.facebook.com/v23.0"
    WHATSAPP_TIMEOUT_SECONDS: int = Field(default=15, ge=1, le=60)
    # Public base URL of the API, for the webhook address shown to businesses (Meta must reach
    # it over HTTPS). Unset = APP_URL (the API is served under the same domain, at /api).
    API_PUBLIC_URL: str | None = None
    # Key for encrypting stored provider secrets (Fernet, 32 url-safe base64 bytes). Unset = derived
    # from SECRET_KEY, so changing SECRET_KEY means re-entering WhatsApp tokens.
    DATA_ENCRYPTION_KEY: str | None = None

    # PaviqBiz plans and billing (Phase 19). Businesses pay PaviqLabs through Razorpay
    # (Orders + Checkout; prepaid, nothing is charged automatically). "fake" lets you complete a
    # test payment without Razorpay (development / tests); "disabled" hides online payment.
    # Unset = fake in development and tests, disabled elsewhere.
    PAYMENT_PROVIDER: Literal["razorpay", "fake", "disabled"] | None = None
    RAZORPAY_KEY_ID: str | None = None  # public: sent to the browser to open Checkout
    RAZORPAY_KEY_SECRET: str | None = None  # secret: server only
    RAZORPAY_WEBHOOK_SECRET: str | None = None  # secret: verifies Razorpay's webhook calls
    RAZORPAY_API_URL: str = "https://api.razorpay.com/v1"
    RAZORPAY_TIMEOUT_SECONDS: int = Field(default=15, ge=1, le=60)
    # Printed on PaviqBiz's invoices to businesses. With a GSTIN, billing records are GST tax
    # invoices (prices include 18% GST); without one they are plain payment receipts.
    BILLING_SELLER_NAME: str = "PaviqLabs"
    BILLING_SELLER_ADDRESS: str | None = None
    BILLING_SELLER_GSTIN: str | None = None
    BILLING_SELLER_STATE: str | None = None
    BILLING_GST_RATE: int = Field(default=18, ge=0, le=28)
    BILLING_SUPPORT_EMAIL: str | None = None  # shown to businesses for billing questions
    TRIAL_DAYS: int = Field(default=14, ge=0, le=90)
    # Show plan prices and limits on the public website (landing page). Off until PaviqLabs has
    # approved the values in the plans table, so placeholder prices never reach visitors.
    PUBLISH_PRICING: bool = False
    BILLING_GRACE_DAYS: int = Field(default=7, ge=0, le=30)
    # Platform admins (PaviqLabs staff) must sign in again after this many hours.
    PLATFORM_ADMIN_SESSION_HOURS: int = Field(default=12, ge=1, le=72)

    # AI business assistant (Phase 20). Answers come from Claude (Anthropic's API), using only
    # the results of permission-checked PaviqBiz tools. Off unless set to "anthropic" with a key:
    # there is no fake mode, so nobody ever sees invented answers.
    AI_PROVIDER: Literal["anthropic", "disabled"] = "disabled"
    ANTHROPIC_API_KEY: str | None = None  # secret: server only
    AI_MODEL: str = "claude-sonnet-5-5"
    AI_API_URL: str = "https://api.anthropic.com/v1"
    AI_TIMEOUT_SECONDS: int = Field(default=60, ge=5, le=120)
    AI_MAX_TOOL_ROUNDS: int = Field(default=6, ge=1, le=10)
    # No new model call starts after this many seconds on one question (keeps the whole answer
    # inside Nginx's 180s limit for /api/v1/assistant/ask: budget + one AI_TIMEOUT_SECONDS call).
    AI_TOTAL_BUDGET_SECONDS: int = Field(default=100, ge=10, le=600)
    AI_MAX_OUTPUT_TOKENS: int = Field(default=1200, ge=200, le=4000)
    AI_QUESTIONS_PER_MINUTE: int = Field(default=6, ge=1, le=60)  # per person

    # Background worker (Phase 16): how often an idle worker polls, and jobs per pass.
    WORKER_POLL_SECONDS: float = Field(default=2.0, gt=0, le=60)
    WORKER_BATCH_SIZE: int = Field(default=10, ge=1, le=100)

    # Comma-separated list, e.g. "http://localhost:3000,https://app.paviqbiz.com"
    CORS_ORIGINS: str = "http://localhost:3000"

    @property
    def cors_origins(self) -> list[str]:
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",") if origin.strip()]

    @property
    def cookie_secure(self) -> bool:
        if self.COOKIE_SECURE is not None:
            return self.COOKIE_SECURE
        return self.ENVIRONMENT not in ("development", "test")

    @property
    def email_backend(self) -> str:
        if self.EMAIL_BACKEND:
            return self.EMAIL_BACKEND
        return "memory" if self.ENVIRONMENT == "test" else "console"

    @property
    def whatsapp_provider(self) -> str:
        if self.WHATSAPP_PROVIDER:
            return self.WHATSAPP_PROVIDER
        return "fake" if self.ENVIRONMENT in ("development", "test") else "disabled"

    @property
    def payment_provider(self) -> str:
        if self.PAYMENT_PROVIDER:
            return self.PAYMENT_PROVIDER
        return "fake" if self.ENVIRONMENT in ("development", "test") else "disabled"

    @property
    def api_public_url(self) -> str:
        return (self.API_PUBLIC_URL or self.APP_URL).rstrip("/")

    @property
    def app_url(self) -> str:
        return self.APP_URL.rstrip("/")

    @property
    def is_production(self) -> bool:
        return self.ENVIRONMENT == "production"

    @model_validator(mode="after")
    def _check_production_secrets(self) -> "Settings":
        if self.ENVIRONMENT in ("staging", "production"):
            if self.SECRET_KEY == _INSECURE_DEFAULT_SECRET or len(self.SECRET_KEY) < 32:
                raise ValueError("SECRET_KEY must be set to a random value of 32+ characters")
            if "*" in self.cors_origins:
                raise ValueError("CORS_ORIGINS must not contain '*' outside development")
            if self.COOKIE_SECURE is False:
                raise ValueError("COOKIE_SECURE can't be turned off outside development")
            # Emails must really be delivered, and their links must point somewhere real.
            if self.email_backend != "smtp" or not self.SMTP_HOST:
                raise ValueError("Set EMAIL_BACKEND=smtp and SMTP_HOST outside development")
            if "localhost" in self.EMAIL_FROM or "localhost" in self.APP_URL:
                raise ValueError("Set EMAIL_FROM and APP_URL to your real domain")
            if self.SMTP_SECURITY == "none":
                raise ValueError("SMTP_SECURITY=none is for local mail catchers only")
            if self.whatsapp_provider == "fake":
                raise ValueError("WHATSAPP_PROVIDER=fake is for development only")
            if self.whatsapp_provider == "meta" and not self.DATA_ENCRYPTION_KEY:
                raise ValueError("Set DATA_ENCRYPTION_KEY (a Fernet key) to store WhatsApp tokens")
            if self.payment_provider == "fake":
                raise ValueError("PAYMENT_PROVIDER=fake is for development only")
        if self.payment_provider == "razorpay" and not (
            self.RAZORPAY_KEY_ID and self.RAZORPAY_KEY_SECRET and self.RAZORPAY_WEBHOOK_SECRET
        ):
            raise ValueError(
                "Set RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET for Razorpay"
            )
        if self.AI_PROVIDER == "anthropic" and not self.ANTHROPIC_API_KEY:
            raise ValueError("Set ANTHROPIC_API_KEY to use AI_PROVIDER=anthropic")
        if self.DATA_ENCRYPTION_KEY:
            from cryptography.fernet import Fernet

            try:
                Fernet(self.DATA_ENCRYPTION_KEY.encode())
            except ValueError as exc:
                raise ValueError(
                    "DATA_ENCRYPTION_KEY must be a Fernet key (see .env example)"
                ) from exc
        if self.is_production and any(not o.startswith("https://") for o in self.cors_origins):
            raise ValueError("CORS_ORIGINS must all be https:// URLs in production")
        if self.is_production and not self.APP_URL.startswith("https://"):
            raise ValueError("APP_URL must be an https:// URL in production")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
