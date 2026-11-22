"""Repository for sale_returns and sale_return_items tables."""

from datetime import datetime, timezone
from decimal import Decimal
import secrets
from typing import Dict, List, Optional
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.sale_return import SaleReturn, SaleReturnItem


class SaleReturnRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def create(self, sale_return: SaleReturn) -> SaleReturn:
        self.session.add(sale_return)
        await self.session.flush()
        return sale_return

    async def get_by_idempotency_key(self, shop_id: int, key: str) -> Optional[SaleReturn]:
        stmt = (
            select(SaleReturn)
            .options(selectinload(SaleReturn.items))
            .where(SaleReturn.shop_id == shop_id, SaleReturn.idempotency_key == key)
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_by_id(self, shop_id: int, return_id: int) -> Optional[SaleReturn]:
        stmt = (
            select(SaleReturn)
            .options(selectinload(SaleReturn.items))
            .where(SaleReturn.shop_id == shop_id, SaleReturn.id == return_id)
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def list_by_shop(
        self,
        shop_id: int,
        sale_id: Optional[int] = None,
        limit: int = 100,
        offset: int = 0,
    ) -> List[SaleReturn]:
        stmt = (
            select(SaleReturn)
            .options(selectinload(SaleReturn.items))
            .where(SaleReturn.shop_id == shop_id)
        )
        if sale_id is not None:
            stmt = stmt.where(SaleReturn.sale_id == sale_id)
        stmt = stmt.order_by(SaleReturn.created_at.desc(), SaleReturn.id.desc()).limit(limit).offset(offset)
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def get_returned_quantities_by_item(self, shop_id: int, sale_id: int) -> Dict[int, Decimal]:
        """Returns map of {sale_item_id: total_returned_qty} for a sale."""
        stmt = (
            select(SaleReturnItem.sale_item_id, func.coalesce(func.sum(SaleReturnItem.quantity), Decimal("0.000")))
            .join(SaleReturn, SaleReturnItem.return_id == SaleReturn.id)
            .where(SaleReturn.shop_id == shop_id, SaleReturn.sale_id == sale_id)
            .group_by(SaleReturnItem.sale_item_id)
        )
        res = await self.session.execute(stmt)
        return {row[0]: Decimal(str(row[1])) for row in res.all()}

    async def next_return_number(self, shop_id: Optional[int] = None) -> str:
        date_str = datetime.now(timezone.utc).strftime("%Y%m%d")
        rand_suffix = secrets.token_hex(3).upper()
        if shop_id is not None:
            stmt = select(func.count(SaleReturn.id)).where(SaleReturn.shop_id == shop_id)
            res = await self.session.execute(stmt)
            count = (res.scalar_one() or 0) + 1
            return f"RET-{shop_id:04d}-{date_str}-{count:04d}-{rand_suffix}"
        else:
            stmt = select(func.count(SaleReturn.id))
            res = await self.session.execute(stmt)
            count = (res.scalar_one() or 0) + 1
            return f"RET-{date_str}-{count:06d}-{rand_suffix}"
