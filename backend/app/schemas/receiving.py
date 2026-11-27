"""Pydantic schemas for stock receiving and purchasing operations."""

from datetime import datetime
from decimal import Decimal
from typing import Any, Optional
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.common import MoneyAmount


class ReceivingCreate(BaseModel):
    """Payload to record newly received inventory from suppliers."""

    product_id: int = Field(..., description="ID of the catalog product being received")
    quantity: Decimal = Field(..., gt=0, description="Quantity received (supports fractional e.g. 25.5 kg)")
    unit_cost: Optional[MoneyAmount] = Field(default=None, description="Purchase cost per unit (>= 0.00)")
    unit_cost_price: Optional[MoneyAmount] = Field(default=None, description="Alias for unit_cost")
    supplier_name: Optional[str] = Field(default=None, max_length=255, description="Supplier name or vendor code")
    invoice_reference: Optional[str] = Field(default=None, max_length=100, description="Supplier invoice / bill number")
    invoice_number: Optional[str] = Field(default=None, max_length=100, description="Alias for invoice_reference")
    notes: Optional[str] = Field(default=None, max_length=500, description="Optional receiving notes")
    idempotency_key: Optional[str] = Field(default=None, max_length=64, description="Optional idempotency key")

    model_config = ConfigDict(extra="forbid")

    @model_validator(mode="before")
    @classmethod
    def populate_aliases(cls, data: Any) -> Any:
        if isinstance(data, dict):
            if ("unit_cost" not in data or data["unit_cost"] is None) and "unit_cost_price" in data and data["unit_cost_price"] is not None:
                data["unit_cost"] = data["unit_cost_price"]
            if ("invoice_reference" not in data or data["invoice_reference"] is None) and "invoice_number" in data and data["invoice_number"] is not None:
                data["invoice_reference"] = data["invoice_number"]
        return data

    @model_validator(mode="after")
    def ensure_unit_cost(self) -> "ReceivingCreate":
        if self.unit_cost is None:
            if self.unit_cost_price is not None:
                self.unit_cost = self.unit_cost_price
            else:
                raise ValueError("unit_cost (or unit_cost_price) is required")
        return self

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
