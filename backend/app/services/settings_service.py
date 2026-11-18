"""Service layer for Shop Settings operations."""

from sqlalchemy.ext.asyncio import AsyncSession

from app.repositories.settings_repo import SettingsRepository
from app.schemas.settings import ShopSettingsResponse, ShopSettingsUpdate


class SettingsService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = SettingsRepository(session)

    async def get_settings(self) -> ShopSettingsResponse:
        settings = await self.repo.get_settings()
        return ShopSettingsResponse.model_validate(settings)

    async def update_settings(self, data: ShopSettingsUpdate) -> ShopSettingsResponse:
        settings = await self.repo.get_settings()

        if data.shop_name is not None:
            settings.shop_name = data.shop_name
        if data.phone_number is not None:
            settings.phone_number = data.phone_number
        if data.shop_address is not None:
            settings.shop_address = data.shop_address
        if data.tax_info is not None:
            settings.tax_info = data.tax_info
        if data.timezone is not None:
            settings.timezone = data.timezone

        updated = await self.repo.update_settings(settings)
        return ShopSettingsResponse.model_validate(updated)
