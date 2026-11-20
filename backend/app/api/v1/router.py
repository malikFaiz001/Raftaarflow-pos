"""API v1 root router aggregating all v1 endpoints."""

from fastapi import APIRouter
from app.api.v1.endpoints import (
    analysis,
    auth,
    cash_sessions,
    categories,
    checkout,
    health,
    products,
    receiving,
    returns,
    settings,
)

api_router = APIRouter()

# Mount health endpoint under /api/v1/health
api_router.include_router(health.router)

# Mount authentication endpoints under /api/v1/auth
api_router.include_router(auth.router)

# Mount catalog & settings endpoints under /api/v1
api_router.include_router(categories.router)
api_router.include_router(products.router)
api_router.include_router(settings.router)

# Mount inventory receiving & adjustments under /api/v1
api_router.include_router(receiving.router)

# Mount checkout, returns, and sales endpoints under /api/v1
api_router.include_router(checkout.router)
api_router.include_router(returns.router)

# Mount cash drawer session endpoints under /api/v1
api_router.include_router(cash_sessions.router)

# Mount analytics endpoints under /api/v1
api_router.include_router(analysis.router)
