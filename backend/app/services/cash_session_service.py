"""Service managing cash drawer sessions, daily closing, and cash movements."""

from datetime import datetime, timezone
from decimal import Decimal
from typing import List, Optional
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.exceptions import ConflictException, ForbiddenException, ResourceNotFoundException, ValidationException
from app.models.cash_session import CashMovement, CashSession
from app.models.cashier import Cashier
from app.repositories.cash_session_repo import CashSessionRepository
from app.schemas.cash_session import (
    CashMovementRequest,
    CashMovementResponse,
    CashSessionCloseRequest,
    CashSessionDetailResponse,
    CashSessionOpenRequest,
    CashSessionResponse,
)


class CashSessionService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = CashSessionRepository(session)

    async def get_current_session(self, shop_id: int) -> Optional[CashSessionResponse]:
        active = await self.repo.get_open_session(shop_id=shop_id)
        if not active:
            return None
        totals = await self.repo.calculate_session_totals(shop_id=shop_id, session_id=active.id)
        resp = CashSessionResponse.model_validate(active)
        resp.cash_sales_total = totals["cash_sales_total"]
        resp.pay_in_total = totals["pay_in_total"]
        resp.pay_out_total = totals["pay_out_total"]
        resp.refunds_total = totals["refunds_total"]
        resp.expected_cash = totals["expected_cash"]
        resp.expected_drawer_cash = totals["expected_cash"]
        return resp

    async def open_session(
        self,
        shop_id: int,
        cashier_id: int,
        data: CashSessionOpenRequest,
    ) -> CashSessionResponse:
        active = await self.repo.get_open_session(shop_id=shop_id)
        if active:
            raise ConflictException(f"Cash session {active.session_number} is already open for this shop")

        session_number = await self.repo.next_session_number(shop_id=shop_id)
        new_session = CashSession(
            shop_id=shop_id,
            cashier_id=cashier_id,
            session_number=session_number,
            status="open",
            opening_float=data.opening_float,
            notes=data.notes,
        )
        created = await self.repo.create_session(new_session)
        resp = CashSessionResponse.model_validate(created)
        resp.cash_sales_total = Decimal("0.00")
        resp.pay_in_total = Decimal("0.00")
        resp.pay_out_total = Decimal("0.00")
        resp.refunds_total = Decimal("0.00")
        resp.expected_cash = data.opening_float
        resp.expected_drawer_cash = data.opening_float
        return resp

    async def close_session(
        self,
        shop_id: int,
        session_id: int,
        caller: Cashier,
        data: CashSessionCloseRequest,
    ) -> CashSessionResponse:
        session_obj = await self.repo.get_by_id(shop_id=shop_id, session_id=session_id)
        if not session_obj:
            raise ResourceNotFoundException(f"Cash session {session_id} not found in this shop")

        # Authorization: only the cashier who opened the session or a store manager/owner can close it
        if caller.role not in ("owner", "manager") and session_obj.cashier_id != caller.id:
            raise ForbiddenException("Only the session owner or a store manager/owner can close this cash session")

        if session_obj.status == "closed":
            raise ConflictException(f"Cash session {session_obj.session_number} is already closed")

        expected_cash = await self.repo.calculate_expected_cash(shop_id=shop_id, session_id=session_id)
        difference = data.closing_counted_cash - expected_cash

        session_obj.status = "closed"
        session_obj.closed_at = datetime.now(timezone.utc)
        session_obj.closing_counted_cash = data.closing_counted_cash
        session_obj.expected_closing_cash = expected_cash
        session_obj.closing_difference = difference
        if data.notes:
            session_obj.notes = f"{session_obj.notes or ''} | Close notes: {data.notes}".strip(" | ")

        return CashSessionResponse.model_validate(session_obj)

    async def record_movement(
        self,
        shop_id: int,
        session_id: int,
        caller: Cashier,
        data: CashMovementRequest,
    ) -> CashMovementResponse:
        session_obj = await self.repo.get_by_id(shop_id=shop_id, session_id=session_id)
        if not session_obj:
            raise ResourceNotFoundException(f"Cash session {session_id} not found in this shop")

        if session_obj.status != "open":
            raise ConflictException(f"Cannot record cash movement against a closed session ({session_obj.session_number})")

        # Payout authorization threshold: payouts exceeding threshold require manager or owner
        if data.movement_type == "PAY_OUT":
            threshold = Decimal(str(settings.payout_manager_approval_threshold))
            if data.amount > threshold and caller.role not in ("owner", "manager"):
                raise ForbiddenException(
                    f"Cash payout of {data.amount} exceeds the cashier limit of {threshold}. Manager approval required."
                )

        cashier_id = caller.id

        # Idempotency check: if key already exists, return previous movement or raise conflict on mismatch
        if data.idempotency_key:
            existing = await self.repo.get_movement_by_idempotency_key(
                shop_id=shop_id, idempotency_key=data.idempotency_key
            )
            if existing is not None:
                if existing.amount != data.amount or existing.movement_type != data.movement_type:
                    raise ConflictException(
                        f"Idempotency key '{data.idempotency_key}' reuse violation: payload differs from previous movement"
                    )
                return CashMovementResponse.model_validate(existing)

        movement = CashMovement(
            shop_id=shop_id,
            session_id=session_id,
            cashier_id=cashier_id,
            movement_type=data.movement_type,
            amount=data.amount,
            reason=data.reason,
            reference_id=data.reference_id,
            idempotency_key=data.idempotency_key,
        )
        created = await self.repo.create_movement(movement)
        return CashMovementResponse.model_validate(created)

    async def get_session_detail(self, shop_id: int, session_id: int) -> CashSessionDetailResponse:
        session_obj = await self.repo.get_by_id(shop_id=shop_id, session_id=session_id)
        if not session_obj:
            raise ResourceNotFoundException(f"Cash session {session_id} not found in this shop")
        totals = await self.repo.calculate_session_totals(shop_id=shop_id, session_id=session_id)
        resp = CashSessionDetailResponse.model_validate(session_obj)
        resp.cash_sales_total = totals["cash_sales_total"]
        resp.pay_in_total = totals["pay_in_total"]
        resp.pay_out_total = totals["pay_out_total"]
        resp.refunds_total = totals["refunds_total"]
        resp.expected_cash = totals["expected_cash"]
        resp.expected_drawer_cash = totals["expected_cash"]
        return resp

    async def list_sessions(self, shop_id: int, limit: int = 100, offset: int = 0) -> List[CashSessionResponse]:
        sessions = await self.repo.list_sessions(shop_id=shop_id, limit=limit, offset=offset)
        return [CashSessionResponse.model_validate(s) for s in sessions]
