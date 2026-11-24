"""LumaPOS FastAPI Main Application Entry Point."""

from contextlib import asynccontextmanager
from typing import AsyncGenerator
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import TimeoutError as SATimeoutError

from app.core.config import settings
from app.core.database import close_database_engine
from app.core.logging import logger, setup_logging
from app.core.exceptions import AppException
from app.middleware.version_guard import VersionGuardMiddleware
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


settings.validate_production_invariants()
is_production = settings.app_env.strip().lower() == "production"

app = FastAPI(
    title=settings.app_name,
    description="Raftaar Flow POS Backend Service (FastAPI / Modular Monolith)",
    version="0.2.0",
    debug=settings.debug,
    lifespan=lifespan,
    docs_url=None if is_production else "/docs",
    redoc_url=None if is_production else "/redoc",
    openapi_url=None if is_production else "/openapi.json",
)

# Cross-Origin Resource Sharing (CORS) Middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins if isinstance(settings.allowed_origins, list) else ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.add_middleware(VersionGuardMiddleware)


# Exception handler for domain/application exceptions
@app.exception_handler(AppException)
async def app_exception_handler(request: Request, exc: AppException) -> JSONResponse:
    logger.warning("Application exception on %s: %s (Status %d)", request.url.path, exc.message, exc.status_code)
    headers = {}
    if exc.status_code == 401:
        headers["WWW-Authenticate"] = "Bearer"
    if exc.status_code == 429 and hasattr(exc, "retry_after_seconds"):
        headers["Retry-After"] = str(exc.retry_after_seconds)
    if exc.status_code == 503 and hasattr(exc, "retry_after_seconds"):
        headers["Retry-After"] = str(exc.retry_after_seconds)
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.detail},
        headers=headers if headers else None,
    )


# Exception handler for SQLAlchemy database connection pool saturation/timeout
@app.exception_handler(SATimeoutError)
async def sa_timeout_handler(request: Request, exc: SATimeoutError) -> JSONResponse:
    logger.error("Database connection pool timeout on %s: %s", request.url.path, str(exc))
    return JSONResponse(
        status_code=503,
        content={"detail": "Database connection pool exhausted. Server is temporarily busy. Please retry."},
        headers={"Retry-After": "2"},
    )


# Global unhandled exception handler: prevents internal tracebacks or secrets from leaking to clients
@app.exception_handler(Exception)
async def generic_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.exception("Unhandled internal server exception on %s", request.url.path)
    return JSONResponse(
        status_code=500,
        content={"detail": "An internal server error occurred. Please try again later."},
    )


from app.api.deps import RequireOwner

# Security headers middleware
@app.middleware("http")
async def security_headers_middleware(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["X-XSS-Protection"] = "1; mode=block"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; "
        "img-src 'self' data: https:; "
        "style-src 'self' 'unsafe-inline'; "
        "script-src 'self'; "
        "frame-ancestors 'none'; "
        "object-src 'none'; "
        "base-uri 'self';"
    )
    if is_production or request.url.scheme == "https":
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains; preload"
    return response


@app.get(
    "/admin",
    tags=["Admin"],
    summary="Root Administrative Control Panel",
    description="Administrative entrypoint strictly restricted to shop owners. Non-admins receive 403 Forbidden.",
)
async def root_admin(current_user: RequireOwner) -> dict:
    return {
        "status": "admin_granted",
        "message": "Welcome to administrative dashboard",
        "username": current_user.username,
        "role": current_user.role,
        "shop_id": current_user.shop_id,
    }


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

import re
from fastapi.responses import FileResponse
from app.storage import path_for
from app.core.exceptions import ResourceNotFoundException

_VALID_ASSET_REGEX = re.compile(r"^[a-f0-9]{32}\.(jpe?g|png)$", re.IGNORECASE)


@app.get(
    "/uploads/{filename}",
    tags=["Assets"],
    summary="Retrieve Static Uploaded Image Asset",
    description="Securely serve validated public logo image assets strictly matching UUID filenames.",
)
async def get_uploaded_asset(filename: str):
    # 1. Strict regex validation prevents path traversal, non-UUID names, and non-image extensions
    if not _VALID_ASSET_REGEX.match(filename):
        raise ResourceNotFoundException("Asset not found")

    # 2. Path resolution ensuring confinement to UPLOAD_DIR
    try:
        file_path = path_for(filename)
    except ValueError:
        raise ResourceNotFoundException("Asset not found")

    # 3. File existence check
    if not file_path.is_file():
        raise ResourceNotFoundException("Asset not found")

    # 4. Strict MIME type determination based on extension
    ext = file_path.suffix.lower()
    media_type = "image/png" if ext == ".png" else "image/jpeg"

    # 5. Serve with secure cache headers
    return FileResponse(
        path=str(file_path),
        media_type=media_type,
        headers={
            "Cache-Control": "public, max-age=86400, immutable",
            "X-Content-Type-Options": "nosniff",
        },
    )
