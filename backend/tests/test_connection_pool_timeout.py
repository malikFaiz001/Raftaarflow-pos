"""Verification tests for database connection pool timeout, saturation handling, and worker arithmetic (Step 1)."""

import asyncio
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.exc import TimeoutError as SATimeoutError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import settings
from app.core.database import get_async_engine
from app.core.exceptions import DatabasePoolExhaustedException
from app.main import app


def test_pool_configuration_and_arithmetic_invariants():
    """Verify pool timeout is aligned below mobile client 10s timeout, and 4-worker arithmetic fits within Postgres max_connections."""
    # 1. Pool timeout must be below mobile client 10.0s timeout to fail fast with 503
    assert settings.database_pool_timeout == 5.0, (
        f"Expected database_pool_timeout=5.0s, got {settings.database_pool_timeout}s"
    )

    # 2. Worker arithmetic
    # Single VPS runs 4 Uvicorn worker processes.
    # Each worker has its own independent SQLAlchemy QueuePool.
    num_uvicorn_workers = 4
    connections_per_worker = settings.database_pool_size + settings.database_max_overflow
    max_app_connections = num_uvicorn_workers * connections_per_worker

    # Standard PostgreSQL max_connections is 100 (3 reserved for superuser maintenance)
    postgres_max_connections = 100
    superuser_reserved = 3
    available_postgres_slots = postgres_max_connections - superuser_reserved

    assert settings.database_pool_size == 5
    assert settings.database_max_overflow == 10
    assert connections_per_worker == 15
    assert max_app_connections == 60, (
        f"4 workers * 15 connections must equal 60 max connections, got {max_app_connections}"
    )
    assert max_app_connections <= available_postgres_slots, (
        f"Max app connections ({max_app_connections}) must not exceed available Postgres slots ({available_postgres_slots})"
    )
    # Headroom for Alembic migrations, backup scripts, and cron maintenance
    headroom = available_postgres_slots - max_app_connections
    assert headroom >= 30, f"Expected at least 30 connection headroom for admin/cron, got {headroom}"


@pytest.mark.asyncio
async def test_database_pool_exhaustion_returns_clean_503():
    """Saturate the connection pool using the real configuration values (size 5 + overflow 10 = 15)

    and assert that subsequent request returns a clean HTTP 503 with Retry-After.
    """
    engine = get_async_engine()
    total_pool_capacity = settings.database_pool_size + settings.database_max_overflow
    assert total_pool_capacity == 15

    # Create holding connections to fill all 15 pool slots
    holding_sessions = []
    release_event = asyncio.Event()

    async def hold_connection():
        # Raw checkout of connection by starting transaction
        conn = await engine.connect()
        try:
            await release_event.wait()
        finally:
            await conn.close()

    tasks = []
    try:
        # Checkout all 15 connections concurrently
        for _ in range(total_pool_capacity):
            tasks.append(asyncio.create_task(hold_connection()))

        # Give tasks a short moment to checkout all connections
        await asyncio.sleep(0.3)

        # Now all 15 connections are checked out.
        # Issue an HTTP request to an endpoint requiring database session (POST /api/v1/auth/login)
        # It must wait for database_pool_timeout (5.0s) and then receive HTTP 503 with Retry-After.
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
            t_start = asyncio.get_running_loop().time()
            resp = await ac.post("/api/v1/auth/login", json={"username": "pool_test_user", "password": "any_password"})
            t_elapsed = asyncio.get_running_loop().time() - t_start

            # Must return 503 Service Unavailable
            assert resp.status_code == 503, f"Expected 503, got {resp.status_code}: {resp.text}"
            assert resp.headers.get("Retry-After") == "2"
            data = resp.json()
            assert "Database connection pool exhausted" in data["detail"]
            # Verify elapsed time is around pool_timeout (~5.0s)
            assert t_elapsed >= 4.5, f"Expected at least 4.5s wait before timeout, took {t_elapsed:.2f}s"

    finally:
        # Release all held connections
        release_event.set()
        await asyncio.gather(*tasks, return_exceptions=True)
