"""Repository for receiving_records table."""

from typing import List, Optional
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.receiving import ReceivingRecord


class ReceivingRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def create(self, record: ReceivingRecord) -> ReceivingRecord:
        self.session.add(record)
        await self.session.flush()
        return record

    async def get_by_idempotency_key(self, shop_id: int, key: str) -> Optional[ReceivingRecord]:
        stmt = (
            select(ReceivingRecord)
            .options(selectinload(ReceivingRecord.product))
            .where(ReceivingRecord.shop_id == shop_id, ReceivingRecord.idempotency_key == key)
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def list_by_shop(
        self,
        shop_id: int,
        product_id: Optional[int] = None,
        limit: int = 100,
        offset: int = 0,
    ) -> List[ReceivingRecord]:
        stmt = (
            select(ReceivingRecord)
            .options(selectinload(ReceivingRecord.product))
            .where(ReceivingRecord.shop_id == shop_id)
        )
        if product_id is not None:
            stmt = stmt.where(ReceivingRecord.product_id == product_id)
        stmt = stmt.order_by(ReceivingRecord.created_at.desc(), ReceivingRecord.id.desc()).limit(limit).offset(offset)
        res = await self.session.execute(stmt)
        return list(res.scalars().all())
