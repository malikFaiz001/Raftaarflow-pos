"""Endpoints for cash drawer sessions and movements."""

from typing import List, Optional
from fastapi import APIRouter, Query, status

from app.api.deps import AuthenticatedCashier, DBSession
from app.schemas.cash_session import (
    CashMovementRequest,
    CashMovementResponse,
    CashSessionCloseRequest,
    CashSessionDetailResponse,
    CashSessionOpenRequest,
    CashSessionResponse,
)
from app.services.cash_session_service import CashSessionService

router = APIRouter(prefix="/cash-sessions", tags=["Cash Sessions"])


@router.get(
    "/current",
    response_model=Optional[CashSessionResponse],
    summary="Get Current Open Cash Session",
    description="Retrieve the active open cash drawer session for the authenticated shop, or null if closed.",
)
async def get_current_session(
    session: DBSession,
    current_cashier: AuthenticatedCashier,
) -> Optional[CashSessionResponse]:
    service = CashSessionService(session)
    return await service.get_current_session(shop_id=current_cashier.shop_id)


@router.post(
    "/open",
    response_model=CashSessionResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Open Cash Session",
    description="Open a new daily cash drawer session with an initial cash float.",
)
async def open_session(
    session_in: CashSessionOpenRequest,
    session: DBSession,
    current_cashier: AuthenticatedCashier,
) -> CashSessionResponse:
    service = CashSessionService(session)
    return await service.open_session(
        shop_id=current_cashier.shop_id,
        cashier_id=current_cashier.id,
        data=session_in,
    )


@router.post(
    "/{session_id}/close",
    response_model=CashSessionResponse,
    summary="Close Cash Session",
    description="Close an active cash drawer session, count physical cash, and record variance. Restricted to session owner or store manager/owner.",
)
async def close_session(
    session_id: int,
    close_in: CashSessionCloseRequest,
    session: DBSession,
    current_cashier: AuthenticatedCashier,
) -> CashSessionResponse:
    service = CashSessionService(session)
    return await service.close_session(
        shop_id=current_cashier.shop_id,
        session_id=session_id,
        caller=current_cashier,
        data=close_in,
    )


@router.post(
    "/{session_id}/movements",
    response_model=CashMovementResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Record Cash Movement",
    description="Record manual cash intake (PAY_IN) or payout (PAY_OUT) against an active session. Payouts exceeding threshold require manager approval.",
)
async def record_movement(
    session_id: int,
    movement_in: CashMovementRequest,
    session: DBSession,
    current_cashier: AuthenticatedCashier,
) -> CashMovementResponse:
    service = CashSessionService(session)
    return await service.record_movement(
        shop_id=current_cashier.shop_id,
        session_id=session_id,
        caller=current_cashier,
        data=movement_in,
    )


@router.get(
    "/{session_id}",
    response_model=CashSessionDetailResponse,
    summary="Get Cash Session Details",
    description="Retrieve details and cash movements of a specific cash session.",
)
async def get_session_detail(
    session_id: int,
    session: DBSession,
    current_cashier: AuthenticatedCashier,
) -> CashSessionDetailResponse:
    service = CashSessionService(session)
    return await service.get_session_detail(
        shop_id=current_cashier.shop_id,
        session_id=session_id,
    )


@router.get(
    "",
    response_model=List[CashSessionResponse],
    summary="List Cash Sessions",
    description="List historical cash drawer sessions for the shop.",
)
async def list_sessions(
    session: DBSession,
    current_cashier: AuthenticatedCashier,
    limit: int = Query(default=100, ge=1, le=500, description="Pagination limit"),
    offset: int = Query(default=0, ge=0, description="Pagination offset"),
) -> List[CashSessionResponse]:
    service = CashSessionService(session)
    return await service.list_sessions(
        shop_id=current_cashier.shop_id,
        limit=limit,
        offset=offset,
    )
