"""Unit tests for async database engine construction and session lifecycle (M2 Scope)."""

import pytest
from unittest.mock import AsyncMock, MagicMock, patch
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

import app.core.database as db_module
from app.core.database import (
    close_database_engine,
    get_async_engine,
    get_db_session,
    get_session_factory,
)


@pytest.fixture(autouse=True)
async def reset_engine() -> None:
    """Ensure engine references are cleanly reset before and after each test."""
    await close_database_engine()
    yield
    await close_database_engine()


def test_get_async_engine_returns_async_engine() -> None:
    """Verify get_async_engine constructs and caches a valid SQLAlchemy AsyncEngine."""
    engine = get_async_engine()
    assert isinstance(engine, AsyncEngine)
    assert get_async_engine() is engine


def test_get_session_factory_returns_configured_sessionmaker() -> None:
    """Verify get_session_factory configures an AsyncSession factory."""
    factory = get_session_factory()
    assert callable(factory)
    assert get_session_factory() is factory


@pytest.mark.asyncio
async def test_close_database_engine_disposes_cleanly() -> None:
    """Verify close_database_engine disposes the engine and resets references."""
    engine = get_async_engine()
    assert db_module._async_engine is not None
    await close_database_engine()
    assert db_module._async_engine is None
    assert db_module._async_session_factory is None


@pytest.mark.asyncio
async def test_get_db_session_lifecycle_successful() -> None:
    """Verify get_db_session yields an AsyncSession and closes it on clean exit."""
    mock_session = AsyncMock(spec=AsyncSession)
    mock_session.rollback = AsyncMock()
    mock_session.close = AsyncMock()

    mock_factory = MagicMock()
    mock_factory.return_value.__aenter__ = AsyncMock(return_value=mock_session)
    mock_factory.return_value.__aexit__ = AsyncMock(return_value=None)

    with patch.object(db_module, "get_session_factory", return_value=mock_factory):
        async for session in get_db_session():
            assert session is mock_session

        mock_session.close.assert_awaited_once()
        mock_session.rollback.assert_not_awaited()


@pytest.mark.asyncio
async def test_get_db_session_lifecycle_rolls_back_on_error() -> None:
    """Verify get_db_session issues rollback when an exception occurs inside the context."""
    mock_session = AsyncMock(spec=AsyncSession)
    mock_session.rollback = AsyncMock()
    mock_session.close = AsyncMock()

    mock_factory = MagicMock()
    mock_factory.return_value.__aenter__ = AsyncMock(return_value=mock_session)
    mock_factory.return_value.__aexit__ = AsyncMock(return_value=None)

    with patch.object(db_module, "get_session_factory", return_value=mock_factory):
        gen = get_db_session()
        session = await anext(gen)
        assert session is mock_session

        with pytest.raises(RuntimeError, match="Simulated error"):
            await gen.athrow(RuntimeError("Simulated error"))

        mock_session.rollback.assert_awaited_once()
        mock_session.close.assert_awaited_once()
