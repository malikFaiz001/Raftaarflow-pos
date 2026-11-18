"""Repository for Category database operations."""

from typing import List, Optional
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.category import Category
from app.models.product import Product


class CategoryRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_by_id(self, shop_id: int, category_id: int) -> Optional[Category]:
        stmt = select(Category).where(Category.id == category_id, Category.shop_id == shop_id)
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def get_by_name_lower(self, shop_id: int, name: str) -> Optional[Category]:
        stmt = select(Category).where(
            Category.shop_id == shop_id,
            func.lower(func.trim(Category.name)) == func.lower(func.trim(name)),
        )
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_categories(self, shop_id: int, is_active: Optional[bool] = None) -> List[Category]:
        stmt = select(Category).where(Category.shop_id == shop_id)
        if is_active is not None:
            stmt = stmt.where(Category.is_active == is_active)
        stmt = stmt.order_by(Category.name.asc())
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    async def create(self, category: Category) -> Category:
        self.session.add(category)
        await self.session.flush()
        return category

    async def delete(self, category: Category) -> None:
        await self.session.delete(category)
        await self.session.flush()

    async def count_products_for_category(self, shop_id: int, category_id: int) -> int:
        stmt = select(func.count(Product.id)).where(
            Product.category_id == category_id,
            Product.shop_id == shop_id,
        )
        result = await self.session.execute(stmt)
        return result.scalar_one() or 0
