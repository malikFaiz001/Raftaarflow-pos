"""Service layer for business analytics and reporting (Milestone 7)."""

import calendar
from datetime import datetime, timedelta
from decimal import Decimal
from typing import List, Optional
import zoneinfo
from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.product import Product
from app.models.sale import Sale, SaleItem
from app.schemas.analysis import AnalysisResponse, CategoryShare, WeeklySales
from app.services.settings_service import SettingsService

PALETTE = ["#10A37F", "#10B981", "#8B5CF6", "#F59E0B", "#3B82F6", "#EC4899", "#6366F1", "#14B8A6"]


class AnalyticsService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_analysis(
        self,
        shop_id: int,
        start_date: Optional[datetime] = None,
        end_date: Optional[datetime] = None,
    ) -> AnalysisResponse:
        """Calculate real-time business performance analytics for the authenticated shop."""
        # 1. Resolve store timezone
        settings_service = SettingsService(self.session)
        shop_settings = await settings_service.get_settings(shop_id=shop_id)
        tz_name = shop_settings.timezone or "Asia/Karachi"
        try:
            tz = zoneinfo.ZoneInfo(tz_name)
        except Exception:
            tz = zoneinfo.ZoneInfo("Asia/Karachi")
            tz_name = "Asia/Karachi"

        # 2. Establish period boundaries
        now_tz = datetime.now(tz)
        if start_date is None:
            period_start = datetime(now_tz.year, now_tz.month, 1, 0, 0, 0, tzinfo=tz)
        else:
            period_start = start_date if start_date.tzinfo else start_date.replace(tzinfo=tz)

        if end_date is None:
            last_day = calendar.monthrange(now_tz.year, now_tz.month)[1]
            period_end = datetime(now_tz.year, now_tz.month, last_day, 23, 59, 59, 999999, tzinfo=tz)
        else:
            period_end = end_date if end_date.tzinfo else end_date.replace(tzinfo=tz)

        # 3. Aggregate sales performance metrics in range
        sales_stmt = select(
            func.coalesce(func.sum(Sale.total_amount), Decimal("0.00")),
            func.count(Sale.id),
            func.coalesce(func.sum(Sale.gross_profit), Decimal("0.00")),
            func.coalesce(func.bool_or(Sale.has_unknown_costs), False),
        ).where(
            Sale.shop_id == shop_id,
            Sale.created_at >= period_start,
            Sale.created_at <= period_end,
            Sale.status == "completed",
        )
        sales_res = (await self.session.execute(sales_stmt)).one()
        net_sales = Decimal(str(sales_res[0] or 0))
        transactions = int(sales_res[1] or 0)
        gross_profit = Decimal(str(sales_res[2] or 0))
        has_unknown = bool(sales_res[3])

        avg_bill = (net_sales / transactions).quantize(Decimal("0.01")) if transactions > 0 else Decimal("0.00")
        profit_margin = float((gross_profit / net_sales) * 100) if net_sales > 0 else 0.0
        gross_profit_is_complete = not has_unknown

        # 4. Low stock products count
        low_stock_stmt = select(func.count(Product.id)).where(
            Product.shop_id == shop_id,
            Product.is_active == True,
            Product.stock <= Product.min_stock,
        )
        low_stock_count = int((await self.session.execute(low_stock_stmt)).scalar() or 0)

        # 5. Sales by Category share
        cat_stmt = (
            select(
                func.coalesce(SaleItem.category_name_snapshot, "General"),
                func.sum(SaleItem.line_total),
            )
            .join(Sale, and_(SaleItem.sale_id == Sale.id, SaleItem.shop_id == Sale.shop_id))
            .where(
                Sale.shop_id == shop_id,
                Sale.created_at >= period_start,
                Sale.created_at <= period_end,
                Sale.status == "completed",
            )
            .group_by(SaleItem.category_name_snapshot)
            .order_by(func.sum(SaleItem.line_total).desc())
        )
        cat_rows = (await self.session.execute(cat_stmt)).all()

        by_category: List[CategoryShare] = []
        for i, (cat_name, cat_total) in enumerate(cat_rows):
            cat_amt = Decimal(str(cat_total or 0))
            cat_pct = float((cat_amt / net_sales) * 100) if net_sales > 0 else 0.0
            color = PALETTE[i % len(PALETTE)]
            by_category.append(
                CategoryShare(
                    category=cat_name or "General",
                    amount=cat_amt,
                    percentage=round(cat_pct, 1),
                    color=color,
                )
            )

        if not by_category and net_sales == 0:
            by_category.append(
                CategoryShare(
                    category="General",
                    amount=Decimal("0.00"),
                    percentage=0.0,
                    color="#10A37F",
                )
            )

        # 6. Weekly sales breakdown (4 weeks of month)
        # Week 1: days 1..7, Week 2: days 8..14, Week 3: days 15..21, Week 4: days 22..end
        days_in_month = calendar.monthrange(now_tz.year, now_tz.month)[1]
        week_ranges = [
            ("Week 1", 1, 7),
            ("Week 2", 8, 14),
            ("Week 3", 15, 21),
            ("Week 4", 22, days_in_month),
        ]

        weekly_sales: List[WeeklySales] = []
        weekly_amounts: List[Decimal] = []

        for label, start_day, end_day in week_ranges:
            w_start = datetime(now_tz.year, now_tz.month, start_day, 0, 0, 0, tzinfo=tz)
            w_end = datetime(now_tz.year, now_tz.month, end_day, 23, 59, 59, 999999, tzinfo=tz)

            w_stmt = select(func.coalesce(func.sum(Sale.total_amount), Decimal("0.00"))).where(
                Sale.shop_id == shop_id,
                Sale.created_at >= w_start,
                Sale.created_at <= w_end,
                Sale.status == "completed",
            )
            w_amt = Decimal(str((await self.session.execute(w_stmt)).scalar() or 0))
            weekly_amounts.append(w_amt)

        max_week = max(weekly_amounts) if weekly_amounts and max(weekly_amounts) > 0 else Decimal("1.00")
        for i, (label, _, _) in enumerate(week_ranges):
            amt = weekly_amounts[i]
            val = float((amt / max_week) * 100) if max_week > 0 and amt > 0 else 0.0
            weekly_sales.append(
                WeeklySales(
                    label=label,
                    value=round(val, 1),
                    amount=amt,
                )
            )

        return AnalysisResponse(
            net_sales=net_sales,
            transactions=transactions,
            avg_bill=avg_bill,
            gross_profit=gross_profit,
            profit_margin=round(profit_margin, 1),
            gross_profit_is_complete=gross_profit_is_complete,
            low_stock_count=low_stock_count,
            current_cart_profit=Decimal("0.00"),
            by_category=by_category,
            weekly_sales=weekly_sales,
            period_start=period_start.isoformat(),
            period_end=period_end.isoformat(),
            timezone=tz_name,
        )
