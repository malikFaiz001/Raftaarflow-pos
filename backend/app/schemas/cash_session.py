"""Pydantic schemas for cash drawer sessions and movements."""

from datetime import datetime
from decimal import Decimal
from typing import Any, List, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.common import MoneyAmount


class CashSessionOpenRequest(BaseModel):
    """Payload to open a daily cash drawer session."""

    opening_float: MoneyAmount = Field(default=Decimal("0.00"), description="Opening cash float amount (>= 0.00)")
    notes: Optional[str] = Field(default=None, max_length=500, description="Optional opening notes")

    model_config = ConfigDict(extra="forbid")


class CashSessionCloseRequest(BaseModel):
    """Payload to close an active cash drawer session and count cash."""

    closing_counted_cash: Optional[MoneyAmount] = Field(
        default=None,
        description="Actual cash physically counted in the drawer (>= 0.00)"
    )
    closing_count: Optional[MoneyAmount] = Field(
        default=None,
        description="Alias for closing_counted_cash sent by mobile clients"
    )
    notes: Optional[str] = Field(default=None, max_length=500, description="Optional closing notes")

    model_config = ConfigDict(extra="forbid")

    @model_validator(mode="after")
    def validate_and_resolve_count(self) -> "CashSessionCloseRequest":
        if self.closing_counted_cash is None:
            if self.closing_count is not None:
                self.closing_counted_cash = self.closing_count
            else:
                raise ValueError("closing_counted_cash or closing_count is required")
        return self


class CashMovementRequest(BaseModel):
    """Payload to record a manual cash intake or pay-out."""

    movement_type: Literal["PAY_IN", "PAY_OUT"] = Field(..., description="Must be 'PAY_IN' or 'PAY_OUT'")
    amount: MoneyAmount = Field(..., gt=Decimal("0.00"), description="Amount of cash moved (> 0.00)")
    reason: str = Field(..., min_length=1, max_length=255, description="Explanation for the cash movement")
    reference_id: Optional[str] = Field(default=None, max_length=64, description="Optional receipt or receipt voucher number")
    idempotency_key: Optional[str] = Field(default=None, max_length=64, description="Client idempotency key (UUIDv4 recommended)")

    model_config = ConfigDict(extra="forbid")

    @field_validator("movement_type", mode="before")
    @classmethod
    def validate_type(cls, v: Any) -> Any:
        if isinstance(v, str):
            upper = v.strip().upper()
            if upper in ("PAY_IN", "PAY_OUT"):
                return upper
        return v

    @field_validator("reason")
    @classmethod
    def validate_reason(cls, v: str) -> str:
        trimmed = v.strip()
        if not trimmed:
            raise ValueError("reason cannot be empty or whitespace")
        return trimmed


class CashMovementResponse(BaseModel):
    id: int
    session_id: int
    cashier_id: int
    movement_type: str
    amount: Decimal
    reason: str
    reference_id: Optional[str] = None
    idempotency_key: Optional[str] = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class CashSessionResponse(BaseModel):
    id: int
    shop_id: int
    cashier_id: int
    session_number: str
    status: str
    opened_at: datetime
    closed_at: Optional[datetime] = None
    opening_float: Decimal
    closing_counted_cash: Optional[Decimal] = None
    expected_closing_cash: Optional[Decimal] = None
    closing_difference: Optional[Decimal] = None
    notes: Optional[str] = None
    cash_sales_total: Decimal = Decimal("0.00")
    pay_in_total: Decimal = Decimal("0.00")
    pay_out_total: Decimal = Decimal("0.00")
    refunds_total: Decimal = Decimal("0.00")
    expected_cash: Decimal = Decimal("0.00")
    expected_drawer_cash: Decimal = Decimal("0.00")

    model_config = ConfigDict(from_attributes=True)


class CashSessionDetailResponse(CashSessionResponse):
    movements: List[CashMovementResponse] = []

    model_config = ConfigDict(from_attributes=True)
