"""Endpoints for sales returns and refunds."""

from typing import List, Optional
from fastapi import APIRouter, Query, status

from app.api.deps import AuthenticatedCashier, DBSession
from app.schemas.sale_return import SaleReturnCreate, SaleReturnResponse
from app.services.return_service import ReturnService

router = APIRouter(prefix="/returns", tags=["Returns & Refunds"])


@router.post(
    "",
    response_model=SaleReturnResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Process Sale Return / Refund",
    description="Process an append-only return referencing original sale items with immutable price snapshots.",
)
async def create_return(
    return_in: SaleReturnCreate,
    session: DBSession,
    current_cashier: AuthenticatedCashier,
) -> SaleReturnResponse:
    service = ReturnService(session)
    return await service.create_return(
        shop_id=current_cashier.shop_id,
        cashier_id=current_cashier.id,
        cashier_username=current_cashier.username,
        data=return_in,
    )


@router.get(
    "",
    response_model=List[SaleReturnResponse],
    summary="List Returns",
    description="Query historical returns and refunds for the authenticated shop.",
)
async def list_returns(
    session: DBSession,
    current_cashier: AuthenticatedCashier,
    sale_id: Optional[int] = Query(default=None, description="Filter by original sale ID"),
    limit: int = Query(default=100, ge=1, le=500, description="Pagination limit"),
    offset: int = Query(default=0, ge=0, description="Pagination offset"),
) -> List[SaleReturnResponse]:
    service = ReturnService(session)
    return await service.list_returns(
        shop_id=current_cashier.shop_id,
        sale_id=sale_id,
        limit=limit,
        offset=offset,
    )
