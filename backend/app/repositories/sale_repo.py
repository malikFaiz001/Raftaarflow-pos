"""Repository for Sales transactions and historical ledger operations."""

from datetime import datetime, timezone
from typing import List, Optional
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.sale import Sale


class SaleRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def next_sale_number(self) -> str:
        """Generate non-truncating unique monotonic sale number (SEQ-01)."""
        seq_val = await self.session.scalar(select(func.nextval("sale_number_seq")))
        date_str = datetime.now(timezone.utc).strftime("%Y%m%d")
        return f"SALE-{date_str}-{seq_val:06d}"

    async def get_by_id(self, shop_id: int, sale_id: int) -> Optional[Sale]:
        stmt = (
            select(Sale)
            .options(selectinload(Sale.items), selectinload(Sale.shop))
            .where(Sale.id == sale_id, Sale.shop_id == shop_id)
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_by_idempotency_key(self, shop_id: int, idempotency_key: str) -> Optional[Sale]:
        stmt = (
            select(Sale)
            .options(selectinload(Sale.items))
            .where(Sale.idempotency_key == idempotency_key, Sale.shop_id == shop_id)
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def create(self, sale: Sale) -> Sale:
        self.session.add(sale)
        await self.session.flush()
        return sale

    async def list_sales(
        self,
        shop_id: int,
        limit: int = 100,
        offset: int = 0,
        start_date: Optional[datetime] = None,
        end_date: Optional[datetime] = None,
        sale_number: Optional[str] = None,
    ) -> List[Sale]:
        stmt = (
            select(Sale)
            .options(selectinload(Sale.items))
            .where(Sale.shop_id == shop_id)
        )
        if sale_number is not None and sale_number.strip():
            stmt = stmt.where(Sale.sale_number.ilike(f"%{sale_number.strip()}%"))
        if start_date is not None:
            stmt = stmt.where(Sale.created_at >= start_date)
        if end_date is not None:
            stmt = stmt.where(Sale.created_at <= end_date)
        stmt = (
            stmt.order_by(Sale.created_at.desc(), Sale.id.desc())
            .limit(limit)
            .offset(offset)
        )
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def count_sales(
        self,
        shop_id: int,
        start_date: Optional[datetime] = None,
        end_date: Optional[datetime] = None,
        sale_number: Optional[str] = None,
    ) -> int:
        stmt = select(func.count(Sale.id)).where(Sale.shop_id == shop_id)
        if sale_number is not None and sale_number.strip():
            stmt = stmt.where(Sale.sale_number.ilike(f"%{sale_number.strip()}%"))
        if start_date is not None:
            stmt = stmt.where(Sale.created_at >= start_date)
        if end_date is not None:
            stmt = stmt.where(Sale.created_at <= end_date)
        res = await self.session.execute(stmt)
        return int(res.scalar_one() or 0)
