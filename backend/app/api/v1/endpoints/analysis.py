"""Business performance and sales analytics endpoint (Milestone 7)."""

from datetime import datetime
from typing import Optional
from fastapi import APIRouter, HTTPException, Query, status

from app.api.deps import AuthenticatedCashier, DBSession
from app.schemas.analysis import AnalysisResponse
from app.services.analytics_service import AnalyticsService

router = APIRouter(prefix="/analysis", tags=["Analytics"])


@router.get(
    "",
    response_model=AnalysisResponse,
    status_code=status.HTTP_200_OK,
    summary="Get Business Performance Analysis",
    description=(
        "Retrieve aggregated store performance metrics (net sales, transaction count, "
        "average bill, gross margin, low-stock count, weekly trends, and category shares) "
        "scoped strictly to the authenticated cashier's shop and wall-clock timezone."
    ),
)
async def get_analysis(
    session: DBSession,
    current_cashier: AuthenticatedCashier,
    start_date: Optional[datetime] = Query(default=None, description="Start boundary for reporting period"),
    end_date: Optional[datetime] = Query(default=None, description="End boundary for reporting period"),
    period: Optional[str] = Query(default=None, description="Preset period: 'today', 'yesterday', 'week', 'month'"),
) -> AnalysisResponse:
    if start_date and end_date and start_date > end_date:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="start_date cannot be after end_date",
        )
    service = AnalyticsService(session)
    return await service.get_analysis(
        shop_id=current_cashier.shop_id,
        start_date=start_date,
        end_date=end_date,
        period=period,
    )
