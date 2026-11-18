"""LumaPOS FastAPI Main Application Entry Point."""

from contextlib import asynccontextmanager
from typing import AsyncGenerator
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.core.config import settings
from app.core.database import close_database_engine
from app.core.logging import logger, setup_logging
from app.core.exceptions import AppException
from app.api.v1.router import api_router
from app.api.v1.endpoints.health import check_database_readiness
from app.schemas.common import HealthResponse, ReadinessResponse


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    """Application lifespan context manager for startup and shutdown lifecycle."""
    # Startup lifecycle
    setup_logging(settings.log_level)
    logger.info("Initializing %s in %s mode (Debug=%s)", settings.app_name, settings.app_env, settings.debug)
    logger.info("Database target configured: %s", settings.sanitized_database_url)
    logger.info("Milestone 2 Database Foundation active")
    yield
    # Shutdown lifecycle: clean disposal of connection pool
    logger.info("Shutting down %s gracefully", settings.app_name)
    await close_database_engine()


app = FastAPI(
    title=settings.app_name,
    description="LumaPOS Point-of-Sale Backend Service (FastAPI / Modular Monolith)",
    version="0.2.0",
    debug=settings.debug,
    lifespan=lifespan,
)

# Cross-Origin Resource Sharing (CORS) Middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins if isinstance(settings.allowed_origins, list) else ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# Exception handler for domain/application exceptions
@app.exception_handler(AppException)
async def app_exception_handler(request: Request, exc: AppException) -> JSONResponse:
    logger.warning("Application exception on %s: %s (Status %d)", request.url.path, exc.message, exc.status_code)
    headers = {"WWW-Authenticate": "Bearer"} if exc.status_code == 401 else None
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.detail},
        headers=headers,
    )


# Unversioned infrastructure liveness health check (does NOT depend on database)
@app.get(
    "/health",
    response_model=HealthResponse,
    tags=["Health"],
    summary="Root Liveness Health Check",
    description="Unversioned infrastructure process health check returning healthy status without database dependency.",
)
async def root_health() -> HealthResponse:
    return HealthResponse(status="healthy")


# Unversioned infrastructure database readiness probe (verifies PostgreSQL 18 reachability)
@app.get(
    "/ready",
    response_model=ReadinessResponse,
    tags=["Health"],
    summary="Root Database Readiness Probe",
    description="Unversioned infrastructure probe returning 200 when PostgreSQL is reachable, 503 when disconnected.",
    responses={
        200: {"model": ReadinessResponse, "description": "Database is reachable and ready."},
        503: {"model": ReadinessResponse, "description": "Database connection failed or timed out."},
    },
)
async def root_ready() -> JSONResponse:
    return await check_database_readiness()


# Mount versioned API router under /api/v1
app.include_router(api_router, prefix=settings.api_v1_prefix)
