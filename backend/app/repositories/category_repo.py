"""Repository for Category database operations."""

from typing import List, Optional, Tuple
from sqlalchemy import and_, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.category import Category
from app.models.product import Product


class CategoryRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_by_id(self, shop_id: int, category_id: int) -> Optional[Category]:
        stmt = (
            select(Category)
            .where(Category.id == category_id, Category.shop_id == shop_id)
        )
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def get_by_name_lower(self, shop_id: int, name: str, parent_id: Optional[int] = None) -> Optional[Category]:
        stmt = select(Category).where(
            Category.shop_id == shop_id,
            func.lower(func.trim(Category.name)) == func.lower(func.trim(name)),
        )
        if parent_id is None:
            stmt = stmt.where(Category.parent_id.is_(None))
        else:
            stmt = stmt.where(Category.parent_id == parent_id)
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_categories(
        self,
        shop_id: int,
        is_active: Optional[bool] = None,
        query: Optional[str] = None,
        parents_only: Optional[bool] = None,
    ) -> List[Category]:
        stmt = (
            select(Category)
            .where(Category.shop_id == shop_id)
        )
        if is_active is not None:
            stmt = stmt.where(Category.is_active == is_active)
        if parents_only is True:
            stmt = stmt.where(Category.parent_id.is_(None))
        elif parents_only is False:
            stmt = stmt.where(Category.parent_id.is_not(None))
        if query:
            clean_q = f"%{query.strip()}%"
            stmt = stmt.where(Category.name.ilike(clean_q))
        stmt = stmt.order_by(Category.name.asc())
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    async def list_categories_with_counts(
        self,
        shop_id: int,
        is_active: Optional[bool] = None,
        query: Optional[str] = None,
    ) -> List[Tuple[Category, int]]:
        stmt = (
            select(Category, func.count(Product.id).label("product_count"))
            .outerjoin(
                Product,
                and_(
                    Category.id == Product.category_id,
                    Category.shop_id == Product.shop_id,
                    Product.is_active == True,
                ),
            )
            .where(Category.shop_id == shop_id)
        )
        if is_active is not None:
            stmt = stmt.where(Category.is_active == is_active)
        if query:
            clean_q = f"%{query.strip()}%"
            stmt = stmt.where(Category.name.ilike(clean_q))
        stmt = stmt.group_by(Category.id).order_by(Category.name.asc())
        result = await self.session.execute(stmt)
        return [(row[0], row[1]) for row in result.all()]

    async def get_active_descendant_ids(self, shop_id: int, category_id: int) -> List[int]:
        """Return IDs of active child subcategories under the given category."""
        stmt = select(Category.id).where(
            Category.shop_id == shop_id,
            Category.parent_id == category_id,
            Category.is_active == True,
        )
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    async def count_children(self, shop_id: int, category_id: int) -> int:
        stmt = select(func.count(Category.id)).where(
            Category.parent_id == category_id,
            Category.shop_id == shop_id,
        )
        result = await self.session.execute(stmt)
        return result.scalar_one() or 0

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

    async def get_by_name(self, shop_id: int, name: str) -> Optional[Category]:
        stmt = select(Category).where(
            Category.shop_id == shop_id,
            func.lower(func.trim(Category.name)) == func.lower(func.trim(name)),
        )
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def get_child_categories(self, shop_id: int, category_id: int) -> List[Category]:
        stmt = select(Category).where(
            Category.shop_id == shop_id,
            Category.parent_id == category_id,
        )
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    async def count_products_for_category_ids(self, shop_id: int, category_ids: List[int]) -> int:
        if not category_ids:
            return 0
        stmt = select(func.count(Product.id)).where(
            Product.category_id.in_(category_ids),
            Product.shop_id == shop_id,
        )
        result = await self.session.execute(stmt)
        return result.scalar_one() or 0

    async def reassign_products_to_category(self, shop_id: int, old_category_id: int, new_category_id: int) -> int:
        stmt = (
            update(Product)
            .where(Product.category_id == old_category_id, Product.shop_id == shop_id)
            .values(category_id=new_category_id)
        )
        result = await self.session.execute(stmt)
        await self.session.flush()
        return result.rowcount

    async def reassign_products_for_categories(
        self, shop_id: int, category_ids: List[int], new_category_id: Optional[int]
    ) -> int:
        if not category_ids:
            return 0
        stmt = (
            update(Product)
            .where(Product.category_id.in_(category_ids), Product.shop_id == shop_id)
            .values(category_id=new_category_id)
        )
        result = await self.session.execute(stmt)
        await self.session.flush()
        return result.rowcount

    async def archive_products_for_categories(
        self, shop_id: int, category_ids: List[int], fallback_category_id: Optional[int] = None
    ) -> int:
        if not category_ids:
            return 0
        stmt = (
            update(Product)
            .where(Product.category_id.in_(category_ids), Product.shop_id == shop_id)
            .values(is_active=False, category_id=fallback_category_id)
        )
        result = await self.session.execute(stmt)
        await self.session.flush()
        return result.rowcount

    async def detach_children(self, shop_id: int, category_id: int) -> int:
        stmt = (
            update(Category)
            .where(Category.parent_id == category_id, Category.shop_id == shop_id)
            .values(parent_id=None)
        )
        result = await self.session.execute(stmt)
        await self.session.flush()
        return result.rowcount
