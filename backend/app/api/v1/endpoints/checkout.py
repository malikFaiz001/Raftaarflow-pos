"""Itemized checkout and sales history API endpoints (Milestone 5)."""

import csv
from datetime import datetime
import io
from typing import List, Optional, Union
from fastapi import APIRouter, HTTPException, Query, Response, status

from app.api.deps import AuthenticatedCashier, DBSession
from app.core.retry import with_deadlock_retry
from app.schemas.checkout import (
    CheckoutRequest,
    PaginatedSalesResponse,
    SaleDetailResponse,
    SaleResponse,
)
from app.services.checkout_service import CheckoutService

router = APIRouter(tags=["Checkout & Sales"])


def _sanitize_csv(val) -> str:
    if val is None:
        return ""
    s = str(val)
    if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
        return f"'{s}"
    return s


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
    "/sales/export/csv",
    summary="Export Sales History to CSV",
    description="Export historical sales for the current shop with line items and formula injection mitigation.",
)
async def export_sales_csv(
    session: DBSession,
    current_cashier: AuthenticatedCashier,
    start_date: Optional[datetime] = Query(default=None),
    end_date: Optional[datetime] = Query(default=None),
) -> Response:
    service = CheckoutService(session)
    sales = await service.list_sales(
        shop_id=current_cashier.shop_id,
        limit=10000,
        offset=0,
        start_date=start_date,
        end_date=end_date,
    )
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow([
        "Sale Number", "Date", "Status", "Payment Method", "Items Count",
        "Total Amount", "Cash Received", "Change Due", "Cashier Reference"
    ])
    for s in sales:
        writer.writerow([
            _sanitize_csv(s.sale_number),
            _sanitize_csv(s.created_at.isoformat() if s.created_at else ""),
            _sanitize_csv(s.status),
            _sanitize_csv(s.payment_method),
            _sanitize_csv(s.items_count),
            _sanitize_csv(s.total_amount),
            _sanitize_csv(s.cash_received or ""),
            _sanitize_csv(s.change_due or ""),
            _sanitize_csv(s.cashier_reference or ""),
        ])
    csv_bytes = output.getvalue().encode("utf-8-sig")
    return Response(
        content=csv_bytes,
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="sales_export.csv"'},
    )


@router.get(
    "/sales",
    response_model=Union[PaginatedSalesResponse, List[SaleResponse]],
    summary="List Historical Sales",
    description="Retrieve paginated sales transaction history ordered newest first for current shop with optional date filtering.",
)
async def list_sales(
    session: DBSession,
    current_cashier: AuthenticatedCashier,
    page: Optional[int] = Query(default=None, ge=1, description="Page number for pagination"),
    page_size: Optional[int] = Query(default=None, ge=1, le=500, description="Page size for pagination"),
    limit: int = Query(default=100, ge=1, le=500, description="Pagination limit"),
    offset: int = Query(default=0, ge=0, description="Pagination offset"),
    start_date: Optional[datetime] = Query(default=None, description="Filter sales on or after this timestamp"),
    end_date: Optional[datetime] = Query(default=None, description="Filter sales on or before this timestamp"),
    sale_number: Optional[str] = Query(default=None, description="Filter sales by receipt / sale number"),
) -> Union[PaginatedSalesResponse, List[SaleResponse]]:
    if start_date and end_date and start_date > end_date:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="start_date cannot be after end_date",
        )
    service = CheckoutService(session)
    if page is not None:
        p_size = page_size or limit
        return await service.paginate_sales(
            shop_id=current_cashier.shop_id,
            page=page,
            page_size=p_size,
            start_date=start_date,
            end_date=end_date,
            sale_number=sale_number,
        )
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
