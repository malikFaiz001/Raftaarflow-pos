"""Pydantic schemas for sale returns and refund operations."""

from datetime import datetime
from decimal import Decimal
from typing import List, Optional
import uuid
from pydantic import BaseModel, ConfigDict, Field, field_validator


class ReturnItemRequest(BaseModel):
    """Line item to return from an original sale."""

    sale_item_id: int = Field(..., description="Original sale_items.id to reverse")
    quantity: Decimal = Field(..., gt=0, description="Quantity to return (<= remaining unrefunded quantity)")
    restock: bool = Field(default=True, description="True if item is returned to sellable stock; False if damaged/lost")

    model_config = ConfigDict(extra="forbid")


class SaleReturnCreate(BaseModel):
    """Payload to initiate a sale return / refund."""

    sale_id: int = Field(..., description="ID of the original sale")
    idempotency_key: str = Field(..., description="Client-generated UUIDv4 for return idempotency")
    reason: Optional[str] = Field(default=None, max_length=255, description="Reason for return")
    cash_session_id: Optional[int] = Field(default=None, description="Optional active cash session to deduct refund cash")
    items: List[ReturnItemRequest] = Field(..., min_length=1, max_length=100, description="Items being returned")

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

    @field_validator("reason")
    @classmethod
    def trim_reason(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        trimmed = v.strip()
        return trimmed if trimmed else None


class SaleReturnItemResponse(BaseModel):
    id: int
    return_id: int
    sale_item_id: int
    product_id: Optional[int] = None
    item_name: Optional[str] = None
    quantity: Decimal
    unit_refund_price: Decimal
    line_refund_total: Decimal
    restock: bool
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class SaleReturnResponse(BaseModel):
    id: int
    shop_id: int
    sale_id: int
    return_number: str
    refund_total: Decimal
    reason: Optional[str] = None
    idempotency_key: str
    created_at: datetime
    items: List[SaleReturnItemResponse] = []

    model_config = ConfigDict(from_attributes=True)
