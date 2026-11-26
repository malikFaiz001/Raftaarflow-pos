"""Service layer for business analytics and reporting (Milestone 7)."""

import calendar
from datetime import datetime, timedelta
from decimal import Decimal
from typing import List, Optional
import zoneinfo
from sqlalchemy import and_, func, select
from sqlalchemy.orm import aliased
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.category import Category
from app.models.product import Product
from app.models.sale import Sale, SaleItem
from app.models.sale_return import SaleReturn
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
        period: Optional[str] = None,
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
        if period == "today":
            period_start = datetime(now_tz.year, now_tz.month, now_tz.day, 0, 0, 0, tzinfo=tz)
            period_end = datetime(now_tz.year, now_tz.month, now_tz.day, 23, 59, 59, 999999, tzinfo=tz)
        elif period == "yesterday":
            yest = now_tz - timedelta(days=1)
            period_start = datetime(yest.year, yest.month, yest.day, 0, 0, 0, tzinfo=tz)
            period_end = datetime(yest.year, yest.month, yest.day, 23, 59, 59, 999999, tzinfo=tz)
        elif period == "week":
            start_week = now_tz - timedelta(days=now_tz.weekday())
            period_start = datetime(start_week.year, start_week.month, start_week.day, 0, 0, 0, tzinfo=tz)
            period_end = datetime(now_tz.year, now_tz.month, now_tz.day, 23, 59, 59, 999999, tzinfo=tz)
        else:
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
        gross_sales = Decimal(str(sales_res[0] or 0))
        transactions = int(sales_res[1] or 0)
        gross_profit = Decimal(str(sales_res[2] or 0))
        has_unknown = bool(sales_res[3])

        # Returns in range
        returns_stmt = select(func.coalesce(func.sum(SaleReturn.refund_total), Decimal("0.00"))).where(
            SaleReturn.shop_id == shop_id,
            SaleReturn.created_at >= period_start,
            SaleReturn.created_at <= period_end,
        )
        returns_total = Decimal(str((await self.session.execute(returns_stmt)).scalar() or "0.00"))

        net_sales = max(Decimal("0.00"), gross_sales - returns_total)
        avg_bill = (gross_sales / transactions).quantize(Decimal("0.01")) if transactions > 0 else Decimal("0.00")
        profit_margin = float((gross_profit / gross_sales) * 100) if gross_sales > 0 else 0.0
        gross_profit_is_complete = not has_unknown

        # 4. Low stock products count (0 < stock <= min_stock, excluding parent families)
        low_stock_stmt = select(func.count(Product.id)).where(
            Product.shop_id == shop_id,
            Product.is_active == True,
            Product.has_variants == False,
            Product.stock <= Product.min_stock,
            Product.stock > 0,
        )
        low_stock_count = int((await self.session.execute(low_stock_stmt)).scalar() or 0)

        # 5. Out of stock products count (stock <= 0, excluding parent families)
        out_of_stock_stmt = select(func.count(Product.id)).where(
            Product.shop_id == shop_id,
            Product.is_active == True,
            Product.has_variants == False,
            Product.stock <= 0,
        )
        out_of_stock_count = int((await self.session.execute(out_of_stock_stmt)).scalar() or 0)

        # 6. Active inventory valuation at cost (excluding parent families)
        valuation_stmt = select(func.coalesce(func.sum(Product.stock * Product.cost_price), Decimal("0.00"))).where(
            Product.shop_id == shop_id,
            Product.is_active == True,
            Product.has_variants == False,
            Product.stock > 0,
        )
        inventory_valuation = Decimal(str((await self.session.execute(valuation_stmt)).scalar() or "0.00"))

        # 5. Sales by Category share (rolls up subcategories into parent category & joins live categories)
        child_cat = aliased(Category, name="child_cat")
        parent_cat = aliased(Category, name="parent_cat")

        effective_parent = func.coalesce(
            parent_cat.name,
            child_cat.name,
            SaleItem.category_name_snapshot,
            "General",
        )

        cat_stmt = (
            select(
                effective_parent.label("parent_name"),
                child_cat.name.label("sub_name"),
                func.sum(SaleItem.line_total).label("line_total_sum"),
            )
            .join(Sale, and_(SaleItem.sale_id == Sale.id, SaleItem.shop_id == Sale.shop_id))
            .outerjoin(Product, and_(SaleItem.product_id == Product.id, SaleItem.shop_id == Product.shop_id))
            .outerjoin(child_cat, and_(Product.category_id == child_cat.id, Product.shop_id == child_cat.shop_id))
            .outerjoin(parent_cat, and_(child_cat.parent_id == parent_cat.id, child_cat.shop_id == parent_cat.shop_id))
            .where(
                Sale.shop_id == shop_id,
                Sale.created_at >= period_start,
                Sale.created_at <= period_end,
                Sale.status == "completed",
            )
            .group_by(effective_parent, child_cat.name)
            .order_by(func.sum(SaleItem.line_total).desc())
        )
        cat_rows = (await self.session.execute(cat_stmt)).all()

        parent_groups: dict = {}
        for row in cat_rows:
            p_name = (row.parent_name or "General").strip()
            sub_name = row.sub_name.strip() if row.sub_name else None
            amt = Decimal(str(row.line_total_sum or 0))

            if p_name not in parent_groups:
                parent_groups[p_name] = {"amount": Decimal("0.00"), "subcategories": set()}
            parent_groups[p_name]["amount"] += amt
            if sub_name and sub_name.lower() != p_name.lower():
                parent_groups[p_name]["subcategories"].add(sub_name)

        sorted_groups = sorted(parent_groups.items(), key=lambda x: x[1]["amount"], reverse=True)
        total_category_revenue = sum(g[1]["amount"] for g in sorted_groups)

        by_category: List[CategoryShare] = []
        for i, (cat_name, info) in enumerate(sorted_groups):
            cat_amt = info["amount"]
            if total_category_revenue > 0:
                cat_pct = float((cat_amt / total_category_revenue) * 100)
            elif net_sales > 0:
                cat_pct = float((cat_amt / net_sales) * 100)
            else:
                cat_pct = 0.0

            sub_list = sorted(list(info["subcategories"])) if info["subcategories"] else None
            color = PALETTE[i % len(PALETTE)]
            by_category.append(
                CategoryShare(
                    category=cat_name,
                    amount=cat_amt,
                    percentage=round(cat_pct, 1),
                    color=color,
                    subcategories=sub_list,
                )
            )

        if not by_category and net_sales == 0:
            by_category.append(
                CategoryShare(
                    category="General",
                    amount=Decimal("0.00"),
                    percentage=0.0,
                    color="#10A37F",
                    subcategories=None,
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
            gross_sales=gross_sales,
            returns_total=returns_total,
            net_sales=net_sales,
            transactions=transactions,
            avg_bill=avg_bill,
            gross_profit=gross_profit,
            profit_margin=round(profit_margin, 1),
            gross_profit_is_complete=gross_profit_is_complete,
            low_stock_count=low_stock_count,
            out_of_stock_count=out_of_stock_count,
            inventory_valuation=inventory_valuation,
            current_cart_profit=Decimal("0.00"),
            by_category=by_category,
            weekly_sales=weekly_sales,
            period_start=period_start.isoformat(),
            period_end=period_end.isoformat(),
            timezone=tz_name,
        )
