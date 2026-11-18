"""Repository for Shop database operations."""

from typing import Optional
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.shop import Shop


class ShopRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_by_id(self, shop_id: int) -> Optional[Shop]:
        stmt = select(Shop).where(Shop.id == shop_id)
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def create(self, shop: Shop) -> Shop:
        self.session.add(shop)
        await self.session.flush()
        return shop

    async def update(self, shop: Shop) -> Shop:
        await self.session.flush()
        await self.session.refresh(shop)
        return shop
