"""Endpoints for sales returns and refunds."""

import csv
import io
from typing import List, Optional
from fastapi import APIRouter, Query, Response, status

from app.api.deps import AuthenticatedCashier, DBSession, RequireManager
from app.schemas.sale_return import SaleReturnCreate, SaleReturnResponse
from app.services.return_service import ReturnService

router = APIRouter(prefix="/returns", tags=["Returns & Refunds"])


def _sanitize_csv(val) -> str:
    if val is None:
        return ""
    s = str(val)
    if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
        return f"'{s}"
    return s


@router.get(
    "/export/csv",
    summary="Export Returns to CSV",
    description="Export historical returns for current shop with formula injection mitigation.",
)
async def export_returns_csv(
    session: DBSession,
    current_cashier: AuthenticatedCashier,
) -> Response:
    service = ReturnService(session)
    # Bounded batched pagination to prevent unbounded single memory queries
    batch_size = 500
    offset = 0
    returns = []
    while True:
        batch = await service.list_returns(
            shop_id=current_cashier.shop_id,
            limit=batch_size,
            offset=offset,
        )
        if not batch:
            break
        returns.extend(batch)
        if len(batch) < batch_size or len(returns) >= 5000:
            break
        offset += batch_size
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow([
        "Return Number", "Original Sale ID", "Total Refund Amount",
        "Reason", "Cashier", "Date"
    ])
    for r in returns:
        writer.writerow([
            _sanitize_csv(r.return_number),
            _sanitize_csv(r.original_sale_id),
            _sanitize_csv(r.total_refund_amount),
            _sanitize_csv(r.reason or ""),
            _sanitize_csv(r.cashier_username or ""),
            _sanitize_csv(r.created_at.isoformat() if r.created_at else ""),
        ])
    csv_bytes = output.getvalue().encode("utf-8-sig")
    return Response(
        content=csv_bytes,
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="returns_export.csv"'},
    )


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
    current_cashier: RequireManager,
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
