"""Pydantic schemas for checkout processing and sales history (Milestone 5)."""

from datetime import datetime
from decimal import Decimal
from typing import List, Optional, Union, Any
import uuid
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator, field_serializer

from app.schemas.common import MoneyAmount


class CartItemRequest(BaseModel):
    """Cart line item submitted for checkout."""

    product_id: Optional[int] = Field(default=None, description="Catalog product ID (required when is_custom=False)")
    item_name: str = Field(..., min_length=1, max_length=255, description="Item display name")
    quantity: Decimal = Field(..., gt=0, le=10000, description="Item quantity (supports decimals e.g. 0.500 kg)")
    unit_sale_price: MoneyAmount = Field(..., description="Agreed unit selling price (>= 0.00)")
    unit_cost_price: Optional[MoneyAmount] = Field(default=None, description="Unit cost price (for custom items)")
    cost_unknown: bool = Field(default=False, description="Flag indicating cost is unknown (custom items)")
    is_custom: bool = Field(default=False, description="True for uncataloged items / services")
    bill_description: Optional[str] = Field(default=None, max_length=500, description="Optional bill-specific description (<= 50 words)")

    model_config = ConfigDict(extra="forbid")

    @field_validator("bill_description")
    @classmethod
    def validate_bill_description(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        trimmed = v.strip()
        if not trimmed:
            return None
        words = trimmed.split()
        if len(words) > 50:
            raise ValueError(f"Bill description exceeds 50 words maximum (got {len(words)} words)")
        return trimmed

    @field_validator("item_name")
    @classmethod
    def validate_name(cls, v: str) -> str:
        trimmed = v.strip()
        if not trimmed:
            raise ValueError("item_name cannot be empty or whitespace")
        return trimmed

    @model_validator(mode="after")
    def validate_item_integrity(self) -> "CartItemRequest":
        if not self.is_custom:
            if self.product_id is None:
                raise ValueError("Catalog items (is_custom=False) must specify product_id")
        else:
            if self.product_id is not None:
                raise ValueError("Custom items (is_custom=True) must have product_id=None")
            if self.cost_unknown:
                self.unit_cost_price = None
        return self


class CheckoutRequest(BaseModel):
    """Itemized checkout payload (Section 3.2)."""

    idempotency_key: str = Field(..., description="Client-generated UUIDv4 for idempotency")
    payment_method: str = Field(default="cash", description="Payment method ('cash')")
    total_amount: Optional[MoneyAmount] = Field(default=None, description="Optional client-calculated total assertion")
    items_count: Optional[int] = Field(default=None, ge=1, description="Optional client-calculated item count assertion")
    cash_received: Optional[MoneyAmount] = Field(default=None, description="Tendered cash amount")
    change_due: Optional[MoneyAmount] = Field(default=None, description="Change returned to customer")
    cash_session_id: Optional[int] = Field(default=None, description="Associated cash drawer session ID")
    items: List[CartItemRequest] = Field(..., min_length=1, max_length=500, description="Itemized cart lines")

    model_config = ConfigDict(extra="forbid")

    @field_validator("idempotency_key")
    @classmethod
    def validate_idempotency_key(cls, v: str) -> str:
        trimmed = v.strip()
        try:
            val = uuid.UUID(trimmed, version=4)
            return str(val)
        except ValueError:
            raise ValueError(f"idempotency_key must be a valid UUIDv4 string (got '{trimmed}')")

    @field_validator("payment_method")
    @classmethod
    def validate_payment_method(cls, v: str) -> str:
        trimmed = v.strip().lower()
        if trimmed != "cash":
            raise ValueError(f"Payment method '{trimmed}' not supported in Phase 1 (must be 'cash')")
        return trimmed


class SaleItemResponse(BaseModel):
    """Historical snapshot of a sold line item."""

    id: int
    sale_id: int
    product_id: Optional[int] = None
    item_name: str
    sku_snapshot: Optional[str] = None
    category_name_snapshot: Optional[str] = None
    quantity: Decimal
    unit_sale_price_snapshot: Decimal
    unit_cost_price_snapshot: Optional[Decimal] = None
    cost_unknown: bool
    bill_description: Optional[str] = None
    product_description_snapshot: Optional[str] = None
    variant_name_snapshot: Optional[str] = None
    line_total: Decimal
    line_cost: Optional[Decimal] = None
    line_gross_profit: Optional[Decimal] = None
    is_custom: bool
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)

    @field_serializer("quantity", mode="plain")
    def serialize_quantity(self, v: Any) -> Union[int, float]:
        if v is None:
            return 0
        try:
            d = Decimal(str(v))
            if d % 1 == 0:
                return int(d)
            return float(d)
        except Exception:
            return v


class SaleResponse(BaseModel):
    """Summary of a finalized sale."""

    id: int
    sale_number: str
    total_amount: Decimal
    items_count: int
    cash_received: Optional[Decimal] = None
    change_due: Optional[Decimal] = None
    cash_session_id: Optional[int] = None
    status: str
    payment_method: str
    cashier_reference: Optional[str] = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class SaleDetailResponse(SaleResponse):
    """Detailed sale transaction with itemized lines."""

    shop_name: Optional[str] = None
    total_cost: Optional[Decimal] = None
    gross_profit: Optional[Decimal] = None
    has_unknown_costs: bool
    idempotency_key: str
    items: List[SaleItemResponse] = []

    model_config = ConfigDict(from_attributes=True)


class PaginatedSalesResponse(BaseModel):
    """Paginated list of sales."""

    items: List[SaleResponse]
    total: int
    page: int
    page_size: int
    total_pages: int
