"""Health check and readiness probe endpoints."""

import asyncio
from fastapi import APIRouter
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.database import get_async_engine
from app.core.logging import logger
from app.schemas.common import HealthResponse, ReadinessResponse

router = APIRouter(tags=["Health"])


async def _probe_database_connection(engine: AsyncEngine) -> Optional[str]:
    """
    Acquire a connection from the pool, execute a probe query, and check migration revision.
    Executed inside asyncio.wait_for so that connection acquisition, execution, and cleanup
    are strictly bounded by the configured readiness timeout.
    """
    async with engine.connect() as conn:
        await conn.execute(text("SELECT 1"))
        try:
            res = await conn.execute(text("SELECT version_num FROM alembic_version LIMIT 1"))
            return res.scalar_one_or_none()
        except Exception:
            return None


def get_expected_migration_head() -> Optional[str]:
    """Return the expected Alembic migration head revision."""
    try:
        from pathlib import Path
        from alembic.config import Config
        from alembic.script import ScriptDirectory
        backend_dir = Path(__file__).resolve().parent.parent.parent.parent
        alembic_cfg = Config(str(backend_dir / "alembic.ini"))
        alembic_cfg.set_main_option("script_location", str(backend_dir / "alembic"))
        script = ScriptDirectory.from_config(alembic_cfg)
        return script.get_current_head()
    except Exception:
        return None


async def check_database_readiness() -> JSONResponse:
    """
    Perform a bounded connectivity check against PostgreSQL 18.
    The entire operation (connection acquisition, query execution, connection release)
    is strictly bounded by a 3.0-second timeout.
    Returns HTTP 200 with {"status": "ready", "database": "connected"} when accessible and migrated.
    Returns HTTP 503 with {"status": "unready", "database": "migration_pending"} when DB is behind head.
    Returns HTTP 503 with {"status": "unready", "database": "disconnected"} on timeout or failure.
    Does NOT leak connection strings, internal exception messages, or database credentials.
    """
    try:
        engine = get_async_engine()
        db_version = await asyncio.wait_for(_probe_database_connection(engine), timeout=3.0)
        expected_head = get_expected_migration_head()

        if db_version is not None and expected_head and db_version != expected_head:
            logger.warning(
                "Database readiness rejected: migration pending (DB revision: %s, Head: %s)",
                db_version,
                expected_head,
            )
            return JSONResponse(
                status_code=503,
                content={
                    "status": "unready",
                    "database": "migration_pending",
                    "current_revision": db_version,
                    "expected_head": expected_head,
                },
            )

        return JSONResponse(
            status_code=200,
            content={"status": "ready", "database": "connected"},
        )
    except Exception as exc:
        logger.warning("Database readiness check failed: %s", type(exc).__name__)
        return JSONResponse(
            status_code=503,
            content={"status": "unready", "database": "disconnected"},
        )


@router.get(
    "/health",
    response_model=HealthResponse,
    summary="Versioned Liveness Health Check",
    description="Application process liveness check confirming runtime availability without database dependency.",
)
async def get_health() -> HealthResponse:
    """Return application liveness status without database dependency (M1 invariant preserved)."""
    return HealthResponse(status="healthy")


@router.get(
    "/ready",
    response_model=ReadinessResponse,
    summary="Versioned Database Readiness Probe",
    description="Verifies real PostgreSQL 18 connectivity with a bounded timeout covering connection and execution.",
    responses={
        200: {"model": ReadinessResponse, "description": "Database is reachable and ready."},
        503: {"model": ReadinessResponse, "description": "Database connection failed or timed out."},
    },
)
async def get_ready() -> JSONResponse:
    """Return database readiness status via bounded SELECT 1 probe."""
    return await check_database_readiness()
