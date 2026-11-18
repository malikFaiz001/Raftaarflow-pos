"""Shop settings API endpoints."""

from fastapi import APIRouter

from app.api.deps import AuthenticatedCashier, DBSession
from app.schemas.settings import ShopSettingsResponse, ShopSettingsUpdate
from app.services.settings_service import SettingsService

router = APIRouter(prefix="/settings", tags=["Settings"])


@router.get(
    "",
    response_model=ShopSettingsResponse,
    summary="Get Store Settings",
    description="Retrieve the global store settings singleton row.",
)
async def get_settings(
    session: DBSession,
    current_cashier: AuthenticatedCashier,
) -> ShopSettingsResponse:
    service = SettingsService(session)
    return await service.get_settings()


@router.put(
    "",
    response_model=ShopSettingsResponse,
    summary="Update Store Settings",
    description="Update store configuration (shop name, address, phone, tax info, timezone).",
)
async def update_settings(
    settings_in: ShopSettingsUpdate,
    session: DBSession,
    current_cashier: AuthenticatedCashier,
) -> ShopSettingsResponse:
    service = SettingsService(session)
    return await service.update_settings(settings_in)
