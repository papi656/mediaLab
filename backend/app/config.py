from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# The value committed in .env.example and in this file. It is public, so anyone who
# reads the repo can mint a session token with it.
DEV_SESSION_SECRET = "dev-only-insecure-secret-change-me"
MIN_SESSION_SECRET_BYTES = 32


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # --- provider -------------------------------------------------------
    provider: Literal["fake", "openrouter"] = "fake"
    openrouter_api_key: str = ""
    openrouter_base_url: str = "https://openrouter.ai/api/v1"

    # --- auth -----------------------------------------------------------
    session_secret: str = "dev-only-insecure-secret-change-me"
    session_days: int = 7
    admin_password: str = ""  # plaintext, dev convenience only
    admin_password_hash: str = ""  # bcrypt; takes precedence when set

    # --- storage --------------------------------------------------------
    data_dir: Path = Path("./data")
    # Dev and tests migrate at startup, because nothing else will. Production sets
    # this off and runs `alembic upgrade head` as the Coolify pre-deployment command,
    # so a failed migration aborts the deploy while the old container still serves
    # (D7). With it off, startup verifies the schema is already at head and refuses
    # to boot otherwise — a skipped migration step must not become a runtime error.
    run_migrations_on_start: bool = True
    static_dir: Path | None = None  # built SPA, mounted at / when present
    # --- resource caps (D4) ---------------------------------------------
    # Per-file upload cap. Cloudflare's Free plan caps request bodies at 100 MB
    # anyway; 10 MB is generous for an img2img reference.
    max_upload_mb: int = 10
    # Total bytes of one job's references, before base64 (+33%) and the provider
    # call. A request with 20 x 10 MB references would otherwise peak near 500 MB
    # of RAM on a 2 GB box.
    max_reference_bytes: int = 40 * 1024 * 1024
    # Refuse new uploads/generations at or above this percentage of the data
    # volume. GC is the only thing that reclaims space and it runs every
    # `gc_interval_hours`, so the last 15% is headroom for WAL/GC/OS, not users.
    storage_watermark_pct: int = 85

    # --- ingress --------------------------------------------------------
    # Which peers may set X-Forwarded-For. This is uvicorn's own env var, read by
    # uvicorn itself; the field exists so an unsafe value fails at startup instead
    # of quietly handing the login rate limiter to whoever can reach the port.
    # Behind the Cloudflare Tunnel the peer is the Docker gateway that NATs the
    # loopback-published port (verified: 172.17.0.1 on the default bridge), so this
    # is one address, not "*".
    forwarded_allow_ips: str = "127.0.0.1,::1"
    # None => Secure (+ __Host- prefix) for anything that is not the fake provider,
    # so local HTTP dev keeps working without a flag and production cannot opt out
    # by accident.
    cookie_secure: bool | None = None
    enable_docs: bool = False
    # Cloudflare Access fronts the hostname (D14). Nothing in the app trusts the edge
    # — `Cf-Access-Jwt-Assertion` is never read, because a loopback caller can send it
    # too. This flag exists only so the SPA knows its "Log out" button must also end
    # the Access session, which JavaScript cannot do by clearing a cookie.
    access_enabled: bool = False

    # --- cost / limits --------------------------------------------------
    daily_budget_usd: float | None = None
    max_n_hard_cap: int = 4
    job_timeout_seconds: float = 120.0

    # --- retention ------------------------------------------------------
    soft_delete_retention_days: int = 7
    gc_interval_hours: float = 6.0

    # --- fake provider --------------------------------------------------
    fake_latency_ms: int = 50
    fake_fail: bool = False

    @field_validator("daily_budget_usd", "static_dir", "cookie_secure", mode="before")
    @classmethod
    def _blank_is_none(cls, value):
        """An env var set to the empty string means "unset", not "zero" or "cwd".

        This is not cosmetic: `backend/.env.example` ships `COOKIE_SECURE=` empty
        (the annotated "derive it from PROVIDER" shape), and a deployment UI leaves
        optional fields blank rather than absent. Without this, copying the template
        makes the process exit on a bool-parsing error before it can log anything.
        Every optional field that is not a plain string belongs in this list.
        """
        if isinstance(value, str) and not value.strip():
            return None
        return value

    @field_validator(
        "session_days",
        "run_migrations_on_start",
        "max_upload_mb",
        "max_reference_bytes",
        "storage_watermark_pct",
        "enable_docs",
        "access_enabled",
        "max_n_hard_cap",
        "job_timeout_seconds",
        "soft_delete_retention_days",
        "gc_interval_hours",
        "fake_latency_ms",
        "fake_fail",
        mode="before",
    )
    @classmethod
    def _blank_uses_default(cls, value, info):  # noqa: ANN001
        """A blank field in a deploy UI means "use the default", not a parse error.

        Same failure the optional fields above had: a Coolify variable left empty
        arrives as `", "`/`""` and pydantic exits the process on an int/bool parse
        error before uvicorn can log anything. `COOKIE_SECURE=` was the measured
        case; these are the ones that would fail the same way.
        """
        if isinstance(value, str) and not value.strip():
            return cls.model_fields[info.field_name].default
        return value

    @field_validator("max_upload_mb", "max_reference_bytes", "max_n_hard_cap")
    @classmethod
    def _caps_are_positive(cls, value: int, info) -> int:  # noqa: ANN001
        if value <= 0:
            raise ValueError(f"{info.field_name} must be > 0")
        return value

    @field_validator("storage_watermark_pct")
    @classmethod
    def _watermark_is_a_percentage(cls, value: int) -> int:
        if not 1 <= value <= 100:
            raise ValueError("STORAGE_WATERMARK_PCT must be between 1 and 100")
        return value

    @field_validator("forwarded_allow_ips")
    @classmethod
    def _never_trust_everyone(cls, value: str) -> str:
        entries = [item.strip() for item in value.split(",") if item.strip()]
        if not entries:
            raise ValueError(
                "FORWARDED_ALLOW_IPS is empty; list the proxy's address "
                "(the Docker gateway in front of the container), not nothing"
            )
        if "*" in entries:
            raise ValueError(
                "FORWARDED_ALLOW_IPS must name the proxy, never '*': any peer that "
                "can reach the port could then forge X-Forwarded-For and rotate its "
                "way past the login rate limiter"
            )
        return value

    @model_validator(mode="after")
    def _refuse_to_deploy_with_dev_defaults(self):
        """Fail at startup, not at the first request.

        `PROVIDER=fake` is a local/test configuration, so the permissive defaults are
        fine there. Anything that spends real money or faces the internet must not
        boot with a secret that is printed in the repository.
        """
        if self.provider == "fake":
            return self

        problems: list[str] = []
        if self.session_secret == DEV_SESSION_SECRET:
            problems.append(
                "SESSION_SECRET is still the public default; generate one with "
                'python -c "import secrets;print(secrets.token_urlsafe(48))"'
            )
        elif len(self.session_secret) < MIN_SESSION_SECRET_BYTES:
            problems.append(
                f"SESSION_SECRET is {len(self.session_secret)} bytes; "
                f"use at least {MIN_SESSION_SECRET_BYTES}"
            )
        if not self.admin_password_hash and not self.admin_password:
            problems.append("set ADMIN_PASSWORD_HASH (or ADMIN_PASSWORD for dev)")
        if self.provider == "openrouter" and not self.openrouter_api_key:
            problems.append("PROVIDER=openrouter needs OPENROUTER_API_KEY")
        if self.provider == "openrouter" and self.daily_budget_usd is None:
            problems.append(
                "PROVIDER=openrouter needs DAILY_BUDGET_USD; today's spend is "
                "GET /api/usage?period=day"
            )
        if self.run_migrations_on_start:
            problems.append(
                "RUN_MIGRATIONS_ON_START must be 0 in a real deployment: the schema is "
                "migrated by the pre-deployment command while the old container still "
                "serves, so a failing migration aborts the deploy instead of taking the "
                "site down (D7). With it 0, startup verifies the schema is at head."
            )

        if problems:
            raise ValueError(
                "refusing to start with an unsafe configuration:\n  - " + "\n  - ".join(problems)
            )
        return self

    @property
    def resolved_cookie_secure(self) -> bool:
        """Explicit `COOKIE_SECURE` wins; otherwise red unless we are in dev."""
        if self.cookie_secure is not None:
            return self.cookie_secure
        return self.provider != "fake"

    @property
    def trusts_only_loopback(self) -> bool:
        entries = {item.strip() for item in self.forwarded_allow_ips.split(",") if item.strip()}
        return entries <= {"127.0.0.1", "::1", "localhost"}

    @property
    def assets_dir(self) -> Path:
        return self.data_dir / "assets"

    @property
    def db_path(self) -> Path:
        return self.data_dir / "medialab.db"

    @property
    def database_url(self) -> str:
        return f"sqlite+pysqlite:///{self.db_path}"

    @property
    def catalogue_path(self) -> Path:
        return Path(__file__).resolve().parent / "data" / "models.json"

    def prepare_dirs(self) -> None:
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.assets_dir.mkdir(parents=True, exist_ok=True)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
