"""Repository for stock movements audit ledger operations."""

from typing import List, Optional
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.stock_movement import StockMovement


class StockMovementRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def mutate_stock(
        self,
        product_id: int,
        shop_id: int,
        new_stock: int,
        movement_type: str,
        reason: str,
        reference_id: Optional[str] = None,
        actor_reference: Optional[str] = None,
    ) -> int:
        """Call trusted SECURITY DEFINER function public.fn_mutate_product_stock with tenant shop scoping.

        Atomically validates, locks, updates product stock/version, and logs movement ledger entry.
        Returns the resulting new stock level.
        """
        stmt = text("""
            SELECT public.fn_mutate_product_stock(
                CAST(:product_id AS INT),
                CAST(:shop_id AS BIGINT),
                CAST(:new_stock AS NUMERIC(12, 3)),
                CAST(:movement_type AS VARCHAR),
                CAST(:reason AS VARCHAR),
                CAST(:reference_id AS VARCHAR),
                CAST(:actor_reference AS VARCHAR)
            )
        """)
        res = await self.session.execute(
            stmt,
            {
                "product_id": product_id,
                "shop_id": shop_id,
                "new_stock": new_stock,
                "movement_type": movement_type,
                "reason": reason,
                "reference_id": reference_id,
                "actor_reference": actor_reference,
            },
        )
        return res.scalar_one()

    async def create(self, movement: StockMovement) -> StockMovement:
        self.session.add(movement)
        await self.session.flush()
        return movement

    async def list_by_product_id(
        self,
        product_id: int,
        limit: int = 100,
        offset: int = 0,
        shop_id: Optional[int] = None,
    ) -> List[StockMovement]:
        conditions = [StockMovement.product_id == product_id]
        if shop_id is not None:
            conditions.append(StockMovement.shop_id == shop_id)
        stmt = (
            select(StockMovement)
            .where(*conditions)
            .order_by(StockMovement.created_at.desc(), StockMovement.id.desc())
            .limit(limit)
            .offset(offset)
        )
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def count_by_product_id(self, product_id: int, shop_id: Optional[int] = None) -> int:
        conditions = [StockMovement.product_id == product_id]
        if shop_id is not None:
            conditions.append(StockMovement.shop_id == shop_id)
        stmt = select(func.count(StockMovement.id)).where(*conditions)
        res = await self.session.execute(stmt)
        return res.scalar_one() or 0
