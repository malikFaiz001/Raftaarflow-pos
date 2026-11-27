"""Application configuration management via Pydantic Settings."""

from decimal import Decimal
import json
from pathlib import Path
import re
from typing import Any, List, Optional, Union
from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_backend_dir = Path(__file__).resolve().parent.parent.parent
_backend_env_file = _backend_dir / ".env"


class Settings(BaseSettings):
    """Application settings loaded from environment variables and .env file."""

    app_name: str = "LumaPOS"
    app_env: str = "development"
    debug: bool = True

    @field_validator("debug", mode="before")
    @classmethod
    def validate_debug(cls, value: Any) -> bool:
        """Validate and coerce debug flag. Rejects invalid string values like 'WARN' with a clear error."""
        if isinstance(value, bool):
            return value
        if isinstance(value, str):
            normalized = value.strip().lower()
            if normalized in ("true", "1", "yes", "on"):
                return True
            if normalized in ("false", "0", "no", "off"):
                return False
            raise ValueError(
                f"debug must be a boolean or a valid boolean string (true/false/yes/no/on/off/1/0), "
                f"got '{value}'. Set DEBUG=false or DEBUG=true in your environment."
            )
        if value is None:
            return True
        raise ValueError(
            f"debug must be a boolean, got {type(value).__name__}: {value}"
        )
    api_v1_prefix: str = "/api/v1"
    allowed_origins: Union[List[str], str] = ["*"]
    log_level: str = "INFO"

    # Minimum Supported Mobile App Version (PROP-14)
    min_supported_mobile_version: str = "0.2.0"

    # Database Configuration (PostgreSQL 18 via asyncpg)
    database_url: str = (
        "postgresql+asyncpg://lumapos_app:CHANGE_IN_PRODUCTION_APP_SECRET@127.0.0.1:5433/lumapos"
    )
    database_admin_url: Optional[str] = None
    # Connection pool configuration (tuned for 4 Uvicorn workers on single VPS)
    # Arithmetic:
    # 4 Uvicorn worker processes * (pool_size=5 + max_overflow=10) = 4 * 15 = 60 max connections.
    # PostgreSQL standard max_connections is 100.
    # 100 max - 60 app peak - 3 superuser_reserved = 37 connection headroom for Alembic/CLI/cron.
    # database_pool_timeout is set to 5.0s (below mobile client 10.0s HTTP timeout) to fail fast
    # with HTTP 503 before mobile client abandons connection.
    database_pool_size: int = 5
    database_max_overflow: int = 10
    database_pool_timeout: float = 5.0
    database_pool_recycle: int = 1800
    database_echo: bool = False

    # Cashier Authentication & JWT Configuration
    jwt_secret_key: str = "CHANGE_IN_PRODUCTION_JWT_SECRET_KEY_LUMAPOS_2026"
    jwt_algorithm: str = "HS256"
    jwt_access_token_expire_minutes: int = 480  # 8 hours standard cashier shift

    # Rate Limiting & Login Lockout Configuration (A2)
    lockout_duration_seconds: int = 900  # 15 minutes lockout on 5 consecutive failed attempts
    lockout_max_attempts: int = 5
    registration_max_per_ip: int = 5
    registration_window_seconds: int = 600
    trusted_proxies: Union[List[str], str] = ["127.0.0.1", "::1"]
    payout_manager_approval_threshold: Decimal = Decimal("500.00")

    @field_validator("trusted_proxies", mode="before")
    @classmethod
    def parse_trusted_proxies(cls, value: Union[List[str], str]) -> List[str]:
        if isinstance(value, str):
            value = value.strip()
            if value.startswith("[") and value.endswith("]"):
                try:
                    return json.loads(value)
                except Exception:
                    return [p.strip() for p in value[1:-1].split(",") if p.strip()]
            return [p.strip() for p in value.split(",") if p.strip()]
        return value

    @field_validator("allowed_origins", mode="before")
    @classmethod
    def parse_allowed_origins(cls, value: Union[List[str], str]) -> List[str]:
        if isinstance(value, str):
            value = value.strip()
            if value.startswith("[") and value.endswith("]"):
                try:
                    return json.loads(value)
                except Exception:
                    return [orig.strip() for orig in value[1:-1].split(",") if orig.strip()]
            return [orig.strip() for orig in value.split(",") if orig.strip()]
        return value

    @field_validator("database_url", "database_admin_url", mode="before")
    @classmethod
    def normalize_database_url(cls, value: Optional[str]) -> Optional[str]:
        """Ensure database URLs specify the asyncpg asynchronous driver."""
        if value is None:
            return None
        if isinstance(value, str):
            value = value.strip()
            if not value:
                return None
            if value.startswith("postgresql://"):
                return value.replace("postgresql://", "postgresql+asyncpg://", 1)
            if value.startswith("postgres://"):
                return value.replace("postgres://", "postgresql+asyncpg://", 1)
        return value

    @field_validator("database_pool_size")
    @classmethod
    def validate_pool_size(cls, value: int) -> int:
        """Validate connection pool size (must be a positive bounded integer)."""
        if value < 1:
            raise ValueError(f"database_pool_size must be at least 1 (got {value})")
        if value > 100:
            raise ValueError(f"database_pool_size cannot exceed 100 (got {value})")
        return value

    @field_validator("database_max_overflow")
    @classmethod
    def validate_max_overflow(cls, value: int) -> int:
        """Validate connection pool max overflow (must be a non-negative bounded integer)."""
        if value < 0:
            raise ValueError(f"database_max_overflow cannot be negative (got {value})")
        if value > 100:
            raise ValueError(f"database_max_overflow cannot exceed 100 (got {value})")
        return value

    @field_validator("database_pool_timeout")
    @classmethod
    def validate_pool_timeout(cls, value: float) -> float:
        """Validate connection pool timeout in seconds (must be positive)."""
        if value <= 0.0:
            raise ValueError(f"database_pool_timeout must be greater than 0.0 seconds (got {value})")
        if value > 300.0:
            raise ValueError(f"database_pool_timeout cannot exceed 300.0 seconds (got {value})")
        return value

    @field_validator("database_pool_recycle")
    @classmethod
    def validate_pool_recycle(cls, value: int) -> int:
        """Validate connection pool recycle duration in seconds."""
        if value < 60:
            raise ValueError(f"database_pool_recycle must be at least 60 seconds (got {value})")
        return value

    @property
    def sanitized_database_url(self) -> str:
        """Return database URL with password redacted for safe logging and diagnostics."""
        return re.sub(r"://([^:@]+):([^@]+)@", r"://\1:***@", self.database_url)

    @property
    def sanitized_database_admin_url(self) -> Optional[str]:
        """Return admin database URL with password redacted for safe logging and diagnostics."""
        if not self.database_admin_url:
            return None
        return re.sub(r"://([^:@]+):([^@]+)@", r"://\1:***@", self.database_admin_url)

    def validate_production_invariants(self) -> None:
        """Validate production configuration before service startup (B1).
        
        Refuses to start if secrets contain placeholders, debug is on, or CORS is wildcarded.
        """
        if self.app_env.strip().lower() != "production":
            return

        errors = []
        if self.debug:
            errors.append("DEBUG must be False in production mode.")
        if "CHANGE_IN_PRODUCTION" in self.jwt_secret_key:
            errors.append("JWT_SECRET_KEY contains placeholder value. A secure random secret must be configured.")
        if len(self.jwt_secret_key) < 32:
            errors.append("JWT_SECRET_KEY must be at least 32 characters long in production mode.")
        if "CHANGE_IN_PRODUCTION" in self.database_url:
            errors.append("DATABASE_URL contains placeholder credentials.")
        try:
            from sqlalchemy.engine.url import make_url
            db_url_obj = make_url(self.database_url)
            if not db_url_obj.password:
                errors.append("DATABASE_URL must contain a non-empty password in production mode.")
        except Exception:
            if "://" not in self.database_url or "@" not in self.database_url:
                errors.append("DATABASE_URL must contain a valid connection string with credentials.")
        if "*" in self.allowed_origins:
            errors.append("ALLOWED_ORIGINS cannot contain '*' wildcard in production mode.")

        if errors:
            raise ValueError(
                "[PRODUCTION SECURITY PREFLIGHT FAILED] Service cannot start in production mode:\n- "
                + "\n- ".join(errors)
            )

    model_config = SettingsConfigDict(
        env_file=(".env", str(_backend_env_file)),
        env_file_encoding="utf-8",
        extra="ignore",
    )


settings = Settings()
