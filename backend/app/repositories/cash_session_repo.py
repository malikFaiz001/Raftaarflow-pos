"""Repository for cash_sessions and cash_movements tables."""

from datetime import datetime, timezone
from decimal import Decimal
import secrets
from typing import Dict, List, Optional
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.cash_session import CashMovement, CashSession
from app.models.sale import Sale
from app.models.sale_return import SaleReturn


class CashSessionRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_open_session(self, shop_id: int) -> Optional[CashSession]:
        stmt = (
            select(CashSession)
            .options(selectinload(CashSession.movements))
            .where(CashSession.shop_id == shop_id, CashSession.status == "open")
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_by_id(self, shop_id: int, session_id: int) -> Optional[CashSession]:
        stmt = (
            select(CashSession)
            .options(selectinload(CashSession.movements))
            .where(CashSession.shop_id == shop_id, CashSession.id == session_id)
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def create_session(self, session_obj: CashSession) -> CashSession:
        self.session.add(session_obj)
        await self.session.flush()
        return session_obj

    async def create_movement(self, movement: CashMovement) -> CashMovement:
        self.session.add(movement)
        await self.session.flush()
        return movement

    async def get_movement_by_idempotency_key(self, shop_id: int, idempotency_key: str) -> Optional[CashMovement]:
        """Fetch cash movement by shop and idempotency key (PROP-13)."""
        stmt = select(CashMovement).where(
            CashMovement.shop_id == shop_id,
            CashMovement.idempotency_key == idempotency_key,
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def list_sessions(self, shop_id: int, limit: int = 100, offset: int = 0) -> List[CashSession]:
        stmt = (
            select(CashSession)
            .options(selectinload(CashSession.movements))
            .where(CashSession.shop_id == shop_id)
            .order_by(CashSession.opened_at.desc(), CashSession.id.desc())
            .limit(limit)
            .offset(offset)
        )
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def calculate_session_totals(self, shop_id: int, session_id: int) -> Dict[str, Decimal]:
        """Calculates session totals: opening_float, sales, refunds, pay_in, pay_out, and expected cash."""
        session_obj = await self.get_by_id(shop_id=shop_id, session_id=session_id)
        if not session_obj:
            return {
                "opening_float": Decimal("0.00"),
                "cash_sales_total": Decimal("0.00"),
                "pay_in_total": Decimal("0.00"),
                "pay_out_total": Decimal("0.00"),
                "refunds_total": Decimal("0.00"),
                "expected_cash": Decimal("0.00"),
            }

        # Sales linked to session
        sales_stmt = select(func.coalesce(func.sum(Sale.total_amount), Decimal("0.00"))).where(
            Sale.shop_id == shop_id, Sale.cash_session_id == session_id, Sale.status == "completed"
        )
        sales_res = await self.session.execute(sales_stmt)
        sales_cash = Decimal(str(sales_res.scalar_one() or "0.00"))

        # Refunds linked to session
        refunds_stmt = select(func.coalesce(func.sum(SaleReturn.refund_total), Decimal("0.00"))).where(
            SaleReturn.shop_id == shop_id, SaleReturn.cash_session_id == session_id
        )
        refunds_res = await self.session.execute(refunds_stmt)
        refunds_cash = Decimal(str(refunds_res.scalar_one() or "0.00"))

        # Manual movements
        movements_stmt = (
            select(CashMovement.movement_type, func.coalesce(func.sum(CashMovement.amount), Decimal("0.00")))
            .where(CashMovement.shop_id == shop_id, CashMovement.session_id == session_id)
            .group_by(CashMovement.movement_type)
        )
        movements_res = await self.session.execute(movements_stmt)
        movements_map = {row[0]: Decimal(str(row[1])) for row in movements_res.all()}

        pay_in = movements_map.get("PAY_IN", Decimal("0.00"))
        pay_out = movements_map.get("PAY_OUT", Decimal("0.00"))

        expected = session_obj.opening_float + sales_cash - refunds_cash + pay_in - pay_out
        return {
            "opening_float": session_obj.opening_float,
            "cash_sales_total": sales_cash,
            "pay_in_total": pay_in,
            "pay_out_total": pay_out,
            "refunds_total": refunds_cash,
            "expected_cash": expected,
        }

    async def calculate_expected_cash(self, shop_id: int, session_id: int) -> Decimal:
        """Calculates expected cash: opening_float + sales_cash - refunds + pay_in - pay_out."""
        totals = await self.calculate_session_totals(shop_id=shop_id, session_id=session_id)
        return totals["expected_cash"]

    async def next_session_number(self, shop_id: Optional[int] = None) -> str:
        date_str = datetime.now(timezone.utc).strftime("%Y%m%d")
        rand_suffix = secrets.token_hex(3).upper()
        if shop_id is not None:
            stmt = select(func.count(CashSession.id)).where(CashSession.shop_id == shop_id)
            res = await self.session.execute(stmt)
            count = (res.scalar_one() or 0) + 1
            return f"CS-{shop_id:04d}-{date_str}-{count:04d}-{rand_suffix}"
        else:
            stmt = select(func.count(CashSession.id))
            res = await self.session.execute(stmt)
            count = (res.scalar_one() or 0) + 1
            return f"CS-{date_str}-{count:06d}-{rand_suffix}"
