"""Repository for Sales transactions and historical ledger operations."""

from datetime import datetime, timezone
from typing import List, Optional
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.sale import Sale, SaleItem


class SaleRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def next_sale_number(self) -> str:
        """Generate non-truncating unique monotonic sale number (SEQ-01)."""
        seq_val = await self.session.scalar(select(func.nextval("sale_number_seq")))
        date_str = datetime.now(timezone.utc).strftime("%Y%m%d")
        return f"SALE-{date_str}-{seq_val:06d}"

    async def get_by_id(self, sale_id: int) -> Optional[Sale]:
        stmt = (
            select(Sale)
            .options(selectinload(Sale.items))
            .where(Sale.id == sale_id)
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_by_idempotency_key(self, idempotency_key: str) -> Optional[Sale]:
        stmt = (
            select(Sale)
            .options(selectinload(Sale.items))
            .where(Sale.idempotency_key == idempotency_key)
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def create(self, sale: Sale) -> Sale:
        self.session.add(sale)
        await self.session.flush()
        return sale

    async def list_sales(self, limit: int = 100, offset: int = 0) -> List[Sale]:
        stmt = (
            select(Sale)
            .options(selectinload(Sale.items))
            .order_by(Sale.created_at.desc(), Sale.id.desc())
            .limit(limit)
            .offset(offset)
        )
        res = await self.session.execute(stmt)
        return list(res.scalars().all())
