"""Itemized checkout and sales history API endpoints (Milestone 5)."""

from datetime import datetime
from typing import List, Optional
from fastapi import APIRouter, HTTPException, Query, Response, status

from app.api.deps import AuthenticatedCashier, DBSession
from app.core.retry import with_deadlock_retry
from app.schemas.checkout import CheckoutRequest, SaleDetailResponse, SaleResponse
from app.services.checkout_service import CheckoutService

router = APIRouter(tags=["Checkout & Sales"])


@router.post(
    "/checkout",
    response_model=SaleResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Process Itemized Checkout",
    description=(
        "Atomic itemized checkout transaction (Section 3.2, 9.4). Concurrency-safe "
        "stock reduction through ADR-0004 trusted function, deterministic UUIDv4 idempotency, "
        "and authoritative server-side pricing and financial calculations."
    ),
)
async def checkout(
    request: CheckoutRequest,
    session: DBSession,
    current_cashier: AuthenticatedCashier,
    response: Response,
) -> SaleResponse:
    service = CheckoutService(session)
    return await with_deadlock_retry(service.execute_checkout, request, current_cashier, response)


@router.get(
    "/sales",
    response_model=List[SaleResponse],
    summary="List Historical Sales",
    description="Retrieve paginated sales transaction history ordered newest first for current shop with optional date filtering.",
)
async def list_sales(
    session: DBSession,
    current_cashier: AuthenticatedCashier,
    limit: int = Query(default=100, ge=1, le=500, description="Pagination limit"),
    offset: int = Query(default=0, ge=0, description="Pagination offset"),
    start_date: Optional[datetime] = Query(default=None, description="Filter sales on or after this timestamp"),
    end_date: Optional[datetime] = Query(default=None, description="Filter sales on or before this timestamp"),
    sale_number: Optional[str] = Query(default=None, description="Filter sales by receipt / sale number"),
) -> List[SaleResponse]:
    if start_date and end_date and start_date > end_date:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="start_date cannot be after end_date",
        )
    service = CheckoutService(session)
    return await service.list_sales(
        shop_id=current_cashier.shop_id,
        limit=limit,
        offset=offset,
        start_date=start_date,
        end_date=end_date,
        sale_number=sale_number,
    )


@router.get(
    "/sales/{sale_id}",
    response_model=SaleDetailResponse,
    summary="Get Sale Details by ID",
    description="Retrieve detailed transaction receipt with itemized line snapshots within current shop.",
)
async def get_sale(
    sale_id: int,
    session: DBSession,
    current_cashier: AuthenticatedCashier,
) -> SaleDetailResponse:
    service = CheckoutService(session)
    return await service.get_sale(shop_id=current_cashier.shop_id, sale_id=sale_id)
