"""API v1 root router aggregating all v1 endpoints."""

from fastapi import APIRouter
from app.api.v1.endpoints import analysis, auth, categories, checkout, health, products, settings

api_router = APIRouter()

# Mount health endpoint under /api/v1/health
api_router.include_router(health.router)

# Mount authentication endpoints under /api/v1/auth
api_router.include_router(auth.router)

# Mount catalog & settings endpoints under /api/v1
api_router.include_router(categories.router)
api_router.include_router(products.router)
api_router.include_router(settings.router)

# Mount checkout & sales endpoints under /api/v1
api_router.include_router(checkout.router)

# Mount analytics endpoints under /api/v1
api_router.include_router(analysis.router)
