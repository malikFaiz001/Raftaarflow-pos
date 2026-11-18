"""Unit tests for the health check endpoints (Database-Free M1 Scope)."""

from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_root_health_returns_200_ok() -> None:
    """Verify unversioned GET /health returns 200 OK with healthy status."""
    response = client.get("/health")
    assert response.status_code == 200
    data = response.json()
    assert data == {"status": "healthy"}


def test_v1_health_returns_200_ok() -> None:
    """Verify versioned GET /api/v1/health returns 200 OK with healthy status."""
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    data = response.json()
    assert data == {"status": "healthy"}


def test_health_response_contains_no_premature_db_field() -> None:
    """Verify M1 liveness probe does not expose premature database field."""
    response = client.get("/health")
    data = response.json()
    assert "database" not in data, "Database status field belongs to Milestone 2 readiness check"
