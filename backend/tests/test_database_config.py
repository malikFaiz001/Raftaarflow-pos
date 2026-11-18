"""Unit tests for database configuration, URL handling, and pool setting validation (M2 Scope)."""

import pytest
from pydantic import ValidationError

from app.core.config import Settings


def test_database_url_normalization_converts_postgresql_to_asyncpg() -> None:
    """Verify standard postgresql:// prefix is normalized to postgresql+asyncpg://."""
    s = Settings(database_url="postgresql://user:pass@127.0.0.1:5433/lumapos")
    assert s.database_url.startswith("postgresql+asyncpg://")


def test_database_url_normalization_converts_postgres_to_asyncpg() -> None:
    """Verify postgres:// shorthand prefix is normalized to postgresql+asyncpg://."""
    s = Settings(database_url="postgres://user:pass@127.0.0.1:5433/lumapos")
    assert s.database_url.startswith("postgresql+asyncpg://")


def test_database_url_preserves_asyncpg_prefix() -> None:
    """Verify postgresql+asyncpg:// prefix is preserved as-is."""
    url = "postgresql+asyncpg://lumapos_app:secret@127.0.0.1:5433/lumapos"
    s = Settings(database_url=url)
    assert s.database_url == url


def test_database_admin_url_normalization() -> None:
    """Verify database_admin_url also normalizes postgresql:// to postgresql+asyncpg://."""
    s = Settings(database_admin_url="postgresql://admin:secret@127.0.0.1:5433/lumapos")
    assert s.database_admin_url.startswith("postgresql+asyncpg://")


def test_sanitized_database_url_redacts_password() -> None:
    """Verify password is redacted from sanitized_database_url for safe diagnostics."""
    s = Settings(database_url="postgresql+asyncpg://my_user:super_secret_pw@127.0.0.1:5433/my_db")
    sanitized = s.sanitized_database_url
    assert "super_secret_pw" not in sanitized
    assert "my_user:***@" in sanitized
    assert sanitized.endswith("@127.0.0.1:5433/my_db")


def test_sanitized_database_admin_url_redacts_password() -> None:
    """Verify password is redacted from sanitized_database_admin_url."""
    s = Settings(database_admin_url="postgresql+asyncpg://admin_user:secret_admin_pw@127.0.0.1:5433/my_db")
    sanitized = s.sanitized_database_admin_url
    assert "secret_admin_pw" not in sanitized
    assert "admin_user:***@" in sanitized


def test_database_pool_configuration_defaults() -> None:
    """Verify sensible connection pool defaults are established."""
    s = Settings()
    assert s.database_pool_size == 5
    assert s.database_max_overflow == 10
    assert s.database_pool_timeout == 30.0
    assert s.database_pool_recycle == 1800
    assert s.database_echo is False


def test_database_pool_size_rejects_non_positive_values() -> None:
    """Verify pool size validation rejects 0 or negative values (F-07)."""
    with pytest.raises(ValidationError) as exc_info:
        Settings(database_pool_size=0)
    assert "database_pool_size must be at least 1" in str(exc_info.value)

    with pytest.raises(ValidationError) as exc_info:
        Settings(database_pool_size=-5)
    assert "database_pool_size must be at least 1" in str(exc_info.value)


def test_database_pool_size_rejects_excessive_values() -> None:
    """Verify pool size validation rejects values exceeding upper bound."""
    with pytest.raises(ValidationError) as exc_info:
        Settings(database_pool_size=101)
    assert "database_pool_size cannot exceed 100" in str(exc_info.value)


def test_database_max_overflow_rejects_negative_values() -> None:
    """Verify max overflow validation rejects negative values (F-07)."""
    with pytest.raises(ValidationError) as exc_info:
        Settings(database_max_overflow=-1)
    assert "database_max_overflow cannot be negative" in str(exc_info.value)


def test_database_pool_timeout_rejects_non_positive_values() -> None:
    """Verify pool timeout rejects zero or negative values (F-07)."""
    with pytest.raises(ValidationError) as exc_info:
        Settings(database_pool_timeout=0.0)
    assert "database_pool_timeout must be greater than 0.0 seconds" in str(exc_info.value)


def test_database_pool_recycle_rejects_too_small_values() -> None:
    """Verify pool recycle rejects values under 60 seconds (F-07)."""
    with pytest.raises(ValidationError) as exc_info:
        Settings(database_pool_recycle=30)
    assert "database_pool_recycle must be at least 60 seconds" in str(exc_info.value)


def test_database_pool_valid_boundary_values() -> None:
    """Verify valid boundary values are accepted cleanly."""
    s = Settings(
        database_pool_size=1,
        database_max_overflow=0,
        database_pool_timeout=0.5,
        database_pool_recycle=60,
    )
    assert s.database_pool_size == 1
    assert s.database_max_overflow == 0
    assert s.database_pool_timeout == 0.5
    assert s.database_pool_recycle == 60
