"""Pydantic schemas for stock receiving and purchasing operations."""

from datetime import datetime
from decimal import Decimal
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.common import MoneyAmount


class ReceivingCreate(BaseModel):
    """Payload to record newly received inventory from suppliers."""

    product_id: int = Field(..., description="ID of the catalog product being received")
    quantity: Decimal = Field(..., gt=0, description="Quantity received (supports fractional e.g. 25.5 kg)")
    unit_cost: MoneyAmount = Field(..., description="Purchase cost per unit (>= 0.00)")
    supplier_name: Optional[str] = Field(default=None, max_length=255, description="Supplier name or vendor code")
    invoice_reference: Optional[str] = Field(default=None, max_length=100, description="Supplier invoice / bill number")
    notes: Optional[str] = Field(default=None, max_length=500, description="Optional receiving notes")
    idempotency_key: Optional[str] = Field(default=None, max_length=64, description="Optional idempotency key")

    @field_validator("supplier_name", "invoice_reference", "notes")
    @classmethod
    def trim_text(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        trimmed = v.strip()
        return trimmed if trimmed else None


class ReceivingResponse(BaseModel):
    """Response representing a recorded receiving batch."""

    id: int
    shop_id: int
    product_id: int
    product_name: Optional[str] = None
    sku: Optional[str] = None
    quantity: Decimal
    unit_cost: Decimal
    total_cost: Decimal
    supplier_name: Optional[str] = None
    invoice_reference: Optional[str] = None
    notes: Optional[str] = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)
