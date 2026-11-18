"""Repository for ShopSettings database operations scoped to shop_id."""

from typing import Optional
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.shop import Shop


class SettingsRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_settings(self, shop_id: int) -> Optional[Shop]:
        stmt = select(Shop).where(Shop.id == shop_id)
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def update_settings(self, shop: Shop) -> Shop:
        await self.session.flush()
        await self.session.refresh(shop)
        return shop
