"""Repository for Product database operations."""

from typing import List, Optional
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.product import Product


class ProductRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_by_id(self, shop_id: int, product_id: int) -> Optional[Product]:
        stmt = (
            select(Product)
            .options(selectinload(Product.category))
            .where(Product.id == product_id, Product.shop_id == shop_id)
        )
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def get_by_id_for_update(self, shop_id: int, product_id: int) -> Optional[Product]:
        stmt = (
            select(Product)
            .options(selectinload(Product.category))
            .where(Product.id == product_id, Product.shop_id == shop_id)
            .with_for_update()
        )
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def get_by_sku_upper(self, shop_id: int, sku: str, active_only: bool = True) -> Optional[Product]:
        stmt = (
            select(Product)
            .options(selectinload(Product.category))
            .where(
                Product.shop_id == shop_id,
                func.upper(func.trim(Product.sku)) == func.upper(func.trim(sku)),
            )
        )
        if active_only:
            stmt = stmt.where(Product.is_active.is_(True))
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_products(
        self,
        shop_id: int,
        category_id: Optional[int] = None,
        is_active: Optional[bool] = None,
        search_query: Optional[str] = None,
        low_stock: Optional[bool] = None,
        limit: int = 100,
        offset: int = 0,
    ) -> List[Product]:
        stmt = (
            select(Product)
            .options(selectinload(Product.category))
            .where(Product.shop_id == shop_id)
        )

        if category_id is not None:
            stmt = stmt.where(Product.category_id == category_id)

        if is_active is not None:
            stmt = stmt.where(Product.is_active == is_active)

        if low_stock is not None:
            if low_stock:
                stmt = stmt.where(Product.stock <= Product.min_stock)
            else:
                stmt = stmt.where(Product.stock > Product.min_stock)

        if search_query:
            clean_search = f"%{search_query.strip()}%"
            stmt = stmt.where(
                or_(
                    Product.name.ilike(clean_search),
                    Product.sku.ilike(clean_search),
                )
            )

        # Deterministic tie-breaking sort order (AUD-01)
        stmt = stmt.order_by(Product.name.asc(), Product.id.asc())
        stmt = stmt.limit(limit).offset(offset)

        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    async def create(self, product: Product) -> Product:
        self.session.add(product)
        await self.session.flush()
        if product.category_id is not None and product.category is None:
            stmt = (
                select(Product)
                .options(selectinload(Product.category))
                .where(Product.id == product.id)
                .execution_options(populate_existing=True)
            )
            res = await self.session.execute(stmt)
            return res.scalar_one()
        return product

    async def update(self, product: Product) -> Product:
        await self.session.flush()
        stmt = (
            select(Product)
            .options(selectinload(Product.category))
            .where(Product.id == product.id)
        )
        res = await self.session.execute(stmt)
        return res.scalar_one()
