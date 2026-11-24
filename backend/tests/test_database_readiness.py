"""Unit tests for process health vs. database readiness probes (M2 Scope)."""

import asyncio
import time
from unittest.mock import AsyncMock, MagicMock, patch
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_process_health_independent_of_database() -> None:
    """Verify /health returns 200 OK healthy without contacting or requiring database."""
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "healthy"}


def test_v1_process_health_independent_of_database() -> None:
    """Verify /api/v1/health returns 200 OK healthy without contacting or requiring database."""
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    assert response.json() == {"status": "healthy"}


def test_readiness_probe_returns_200_when_database_is_connected() -> None:
    """Verify /ready returns 200 OK when PostgreSQL responds to bounded SELECT 1."""
    mock_conn = AsyncMock()
    mock_conn.execute = AsyncMock()

    mock_engine = MagicMock()
    mock_engine.connect.return_value.__aenter__ = AsyncMock(return_value=mock_conn)
    mock_engine.connect.return_value.__aexit__ = AsyncMock(return_value=None)

    with patch("app.api.v1.endpoints.health.get_async_engine", return_value=mock_engine):
        response = client.get("/ready")
        assert response.status_code == 200
        assert response.json() == {"status": "ready", "database": "connected"}


def test_readiness_probe_returns_503_when_migration_is_pending() -> None:
    """Verify /ready returns 503 Service Unavailable when DB revision is behind head (PROP-12)."""
    mock_conn = AsyncMock()
    mock_res = MagicMock()
    mock_res.scalar_one_or_none.return_value = "old_legacy_revision_12345"
    mock_conn.execute.return_value = mock_res

    mock_engine = MagicMock()
    mock_engine.connect.return_value.__aenter__ = AsyncMock(return_value=mock_conn)
    mock_engine.connect.return_value.__aexit__ = AsyncMock(return_value=None)

    with patch("app.api.v1.endpoints.health.get_async_engine", return_value=mock_engine):
        with patch("app.api.v1.endpoints.health.get_expected_migration_head", return_value="f6a7b8c9d0e1"):
            response = client.get("/ready")
            assert response.status_code == 503
            data = response.json()
            assert data["status"] == "unready"
            assert data["database"] == "migration_pending"
            assert data["current_revision"] == "old_legacy_revision_12345"
            assert data["expected_head"] == "f6a7b8c9d0e1"



def test_v1_readiness_probe_returns_200_when_database_is_connected() -> None:
    """Verify /api/v1/ready returns 200 OK when PostgreSQL responds to bounded SELECT 1."""
    mock_conn = AsyncMock()
    mock_conn.execute = AsyncMock()

    mock_engine = MagicMock()
    mock_engine.connect.return_value.__aenter__ = AsyncMock(return_value=mock_conn)
    mock_engine.connect.return_value.__aexit__ = AsyncMock(return_value=None)

    with patch("app.api.v1.endpoints.health.get_async_engine", return_value=mock_engine):
        response = client.get("/api/v1/ready")
        assert response.status_code == 200
        assert response.json() == {"status": "ready", "database": "connected"}


def test_readiness_probe_returns_503_when_database_connection_fails() -> None:
    """Verify /ready returns 503 Service Unavailable without leaking connection error details."""
    mock_engine = MagicMock()
    mock_engine.connect.side_effect = ConnectionRefusedError("Connection refused by target machine")

    with patch("app.api.v1.endpoints.health.get_async_engine", return_value=mock_engine):
        response = client.get("/ready")
        assert response.status_code == 503
        data = response.json()
        assert data == {"status": "unready", "database": "disconnected"}
        # Ensure raw internal connection string / error messages are not leaked
        assert "Connection refused" not in response.text
        assert "password" not in response.text
        assert "5433" not in response.text


def test_readiness_probe_returns_503_on_query_timeout() -> None:
    """Verify /ready returns 503 Service Unavailable when bounded check exceeds timeout."""
    mock_engine = MagicMock()

    with patch("app.api.v1.endpoints.health.get_async_engine", return_value=mock_engine):
        with patch("asyncio.wait_for", side_effect=asyncio.TimeoutError()):
            response = client.get("/ready")
            assert response.status_code == 503
            assert response.json() == {"status": "unready", "database": "disconnected"}


def test_readiness_probe_times_out_when_connection_acquisition_hangs() -> None:
    """
    Regression test for F-02:
    Verify that connection acquisition itself is strictly inside the bounded timeout.
    If engine.connect() hangs (e.g. pool exhaustion or network blackhole), the probe
    times out and returns HTTP 503 without blocking indefinitely for pool_timeout.
    """
    mock_engine = MagicMock()

    # Simulate connection acquisition hanging
    async def slow_connect():
        await asyncio.sleep(5.0)

    mock_ctx = MagicMock()
    mock_ctx.__aenter__ = slow_connect
    mock_ctx.__aexit__ = AsyncMock(return_value=None)
    mock_engine.connect.return_value = mock_ctx

    start = time.monotonic()
    # Patch the readiness probe's wait_for timeout to 0.1s for fast test execution
    original_wait_for = asyncio.wait_for

    async def fast_wait_for(fut, timeout):
        return await original_wait_for(fut, timeout=0.1)

    with patch("app.api.v1.endpoints.health.get_async_engine", return_value=mock_engine):
        with patch("asyncio.wait_for", side_effect=fast_wait_for):
            response = client.get("/ready")
            elapsed = time.monotonic() - start

            assert response.status_code == 503
            assert response.json() == {"status": "unready", "database": "disconnected"}
            # Proves timeout cancelled the hanging connect() in ~0.1s rather than blocking for 5.0s
            assert elapsed < 1.0, f"Probe took {elapsed:.2f}s; connection acquisition was not bounded by timeout"
