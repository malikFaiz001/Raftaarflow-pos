"""Schemas for store business analytics and reporting (Milestone 7)."""

from decimal import Decimal
from typing import List, Optional
from pydantic import BaseModel, ConfigDict, Field


class CategoryShare(BaseModel):
    category: str
    amount: Decimal = Field(..., max_digits=12, decimal_places=2)
    percentage: float
    color: str
    subcategories: Optional[List[str]] = Field(default=None, description="Child subcategories under this parent category")

    model_config = ConfigDict(from_attributes=True)


class WeeklySales(BaseModel):
    label: str
    value: float
    amount: Decimal = Field(..., max_digits=12, decimal_places=2)

    model_config = ConfigDict(from_attributes=True)


class AnalysisResponse(BaseModel):
    gross_sales: Decimal = Field(default=Decimal("0.00"), max_digits=12, decimal_places=2)
    returns_total: Decimal = Field(default=Decimal("0.00"), max_digits=12, decimal_places=2)
    net_sales: Decimal = Field(..., max_digits=12, decimal_places=2)
    transactions: int
    avg_bill: Decimal = Field(..., max_digits=12, decimal_places=2)
    gross_profit: Decimal = Field(..., max_digits=12, decimal_places=2)
    profit_margin: float
    gross_profit_is_complete: bool
    low_stock_count: int
    out_of_stock_count: int = 0
    inventory_valuation: Decimal = Field(default=Decimal("0.00"), max_digits=12, decimal_places=2)
    current_cart_profit: Decimal = Field(default=Decimal("0.00"), max_digits=12, decimal_places=2)
    by_category: List[CategoryShare]
    weekly_sales: List[WeeklySales]
    period_start: str
    period_end: str
    timezone: str

    model_config = ConfigDict(from_attributes=True)
