"""Repository for ShopSettings database operations (singleton row id=1)."""

from typing import Optional
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.settings import ShopSettings


class SettingsRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_settings(self) -> ShopSettings:
        stmt = select(ShopSettings).where(ShopSettings.id == 1)
        result = await self.session.execute(stmt)
        settings = result.scalar_one_or_none()
        if settings is None:
            # Singleton self-healing fallback
            settings = ShopSettings(
                id=1,
                shop_name="LumaPOS Store",
                phone_number="",
                shop_address="",
                tax_info="",
                timezone="Asia/Karachi",
            )
            self.session.add(settings)
            await self.session.flush()
        return settings

    async def update_settings(self, settings: ShopSettings) -> ShopSettings:
        await self.session.flush()
        await self.session.refresh(settings)
        return settings
