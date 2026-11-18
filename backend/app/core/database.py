"""Asynchronous PostgreSQL database engine and session management (SQLAlchemy 2.0 / asyncpg)."""

from typing import AsyncGenerator, Optional
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from app.core.config import settings
from app.core.logging import logger

# Module-level engine and session maker references (lazily initialized)
_async_engine: Optional[AsyncEngine] = None
_async_session_factory: Optional[async_sessionmaker[AsyncSession]] = None


def get_async_engine() -> AsyncEngine:
    """
    Retrieve or lazily construct the SQLAlchemy 2.0 asynchronous database engine.
    Does not establish an active connection upon engine construction.
    """
    global _async_engine
    if _async_engine is None:
        _async_engine = create_async_engine(
            settings.database_url,
            pool_size=settings.database_pool_size,
            max_overflow=settings.database_max_overflow,
            pool_timeout=settings.database_pool_timeout,
            pool_recycle=settings.database_pool_recycle,
            pool_pre_ping=True,
            echo=settings.database_echo,
        )
    return _async_engine


def get_session_factory() -> async_sessionmaker[AsyncSession]:
    """Retrieve or construct the async sessionmaker configured with the active engine."""
    global _async_session_factory
    if _async_session_factory is None:
        engine = get_async_engine()
        _async_session_factory = async_sessionmaker(
            bind=engine,
            class_=AsyncSession,
            expire_on_commit=False,
            autoflush=False,
        )
    return _async_session_factory


async def close_database_engine() -> None:
    """Gracefully dispose and terminate all connection pool sockets during application shutdown."""
    global _async_engine, _async_session_factory
    if _async_engine is not None:
        logger.info("Disposing PostgreSQL asynchronous connection pool")
        await _async_engine.dispose()
        _async_engine = None
        _async_session_factory = None
        logger.info("PostgreSQL connection pool disposed cleanly")


async def get_db_session() -> AsyncGenerator[AsyncSession, None]:
    """
    FastAPI dependency yielding an independent AsyncSession within an explicit context.
    Commits changes upon successful completion, and rolls back if an exception occurs.
    """
    factory = get_session_factory()
    async with factory() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
        finally:
            await session.close()
