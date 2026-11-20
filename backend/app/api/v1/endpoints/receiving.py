"""Endpoints for stock receiving and purchasing operations."""

from typing import List, Optional
from fastapi import APIRouter, Query, status

from app.api.deps import AuthenticatedCashier, DBSession
from app.schemas.receiving import ReceivingCreate, ReceivingResponse
from app.services.receiving_service import ReceivingService

router = APIRouter(prefix="/receiving", tags=["Stock Receiving"])


@router.post(
    "",
    response_model=ReceivingResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Record Stock Receiving",
    description="Receive inventory from supplier, update weighted average cost, and append to stock ledger.",
)
async def receive_stock(
    receiving_in: ReceivingCreate,
    session: DBSession,
    current_cashier: AuthenticatedCashier,
) -> ReceivingResponse:
    service = ReceivingService(session)
    return await service.receive_stock(
        shop_id=current_cashier.shop_id,
        data=receiving_in,
        actor_reference=f"cashier:{current_cashier.username}",
    )


@router.get(
    "",
    response_model=List[ReceivingResponse],
    summary="List Receiving Records",
    description="List inventory receiving batches for the authenticated shop.",
)
async def list_receiving(
    session: DBSession,
    current_cashier: AuthenticatedCashier,
    product_id: Optional[int] = Query(default=None, description="Filter by product ID"),
    limit: int = Query(default=100, ge=1, le=500, description="Pagination limit"),
    offset: int = Query(default=0, ge=0, description="Pagination offset"),
) -> List[ReceivingResponse]:
    service = ReceivingService(session)
    return await service.list_receiving(
        shop_id=current_cashier.shop_id,
        product_id=product_id,
        limit=limit,
        offset=offset,
    )
