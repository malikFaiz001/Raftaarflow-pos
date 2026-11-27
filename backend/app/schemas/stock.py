"""Pydantic schemas for inventory and stock movement operations."""

from datetime import datetime
from decimal import Decimal
from typing import Optional, Union, Any
from pydantic import BaseModel, ConfigDict, Field, field_validator, field_serializer


class StockAdjustmentRequest(BaseModel):
    """Payload for inventory stepper stock adjustments (AUD-07, STEP-01)."""

    stock: Decimal = Field(..., ge=0, description="Target stock level (must be >= 0)")
    reason: Optional[str] = Field(
        default=None,
        max_length=255,
        description="Optional reason or audit explanation for the adjustment",
    )

    model_config = ConfigDict(extra="forbid")

    @field_validator("reason")
    @classmethod
    def validate_reason(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        trimmed = v.strip()
        return trimmed if trimmed else None


class StockAdjustmentResponse(BaseModel):
    """Response returned upon stock adjustment."""

    id: int = Field(..., description="Product ID")
    stock: Decimal = Field(..., description="Current stock level after adjustment")
    message: Optional[str] = Field(
        default=None,
        description="Informational message (e.g. 'Stock unchanged' on zero-delta no-op)",
    )

    model_config = ConfigDict(from_attributes=True)

    @field_serializer("stock", mode="plain")
    def serialize_stock_quantity(self, v: Any) -> Union[int, float]:
        if v is None:
            return 0
        try:
            d = Decimal(str(v))
            if d % 1 == 0:
                return int(d)
            return float(d)
        except Exception:
            return v


class StockMovementResponse(BaseModel):
    """Schema representing an immutable stock movement audit ledger record."""

    id: int
    product_id: int
    product_name_snapshot: str
    sku_snapshot: Optional[str] = None
    movement_type: str
    quantity_delta: Decimal
    previous_stock: Decimal
    new_stock: Decimal
    reason: str
    reference_id: Optional[str] = None
    actor_reference: Optional[str] = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)

    @field_serializer("quantity_delta", "previous_stock", "new_stock", mode="plain")
    def serialize_quantities(self, v: Any) -> Union[int, float]:
        if v is None:
            return 0
        try:
            d = Decimal(str(v))
            if d % 1 == 0:
                return int(d)
            return float(d)
        except Exception:
            return v
