"""Pydantic schemas for Product catalog management."""

from datetime import datetime
from decimal import Decimal
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.common import MoneyAmount


class ProductCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=255, description="Product display name")
    sku: Optional[str] = Field(default=None, max_length=100, description="Product SKU (auto-generated if omitted)")
    category_id: Optional[int] = Field(default=None, description="Optional foreign key to categories.id")
    cost_price: MoneyAmount = Field(default=Decimal("0.00"), description="Cost price (>= 0.00)")
    sale_price: MoneyAmount = Field(default=Decimal("0.00"), description="Sale price (>= 0.00)")
    stock: int = Field(default=0, ge=0, description="Initial stock level (>= 0)")
    min_stock: int = Field(default=5, ge=0, description="Low stock threshold alert (>= 0)")
    is_active: bool = Field(default=True, description="Whether the product is active")

    @field_validator("name")
    @classmethod
    def validate_name(cls, v: str) -> str:
        trimmed = v.strip()
        if not trimmed:
            raise ValueError("Product name cannot be empty or blank")
        return trimmed

    @field_validator("sku")
    @classmethod
    def validate_sku(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        trimmed = v.strip()
        if not trimmed:
            return None
        return trimmed


class ProductUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=255, description="Updated product name")
    sku: Optional[str] = Field(default=None, min_length=1, max_length=100, description="Updated product SKU")
    category_id: Optional[int] = Field(default=None, description="Updated category ID")
    cost_price: Optional[MoneyAmount] = Field(default=None, description="Updated cost price")
    sale_price: Optional[MoneyAmount] = Field(default=None, description="Updated sale price")
    min_stock: Optional[int] = Field(default=None, ge=0, description="Updated low stock threshold")
    is_active: Optional[bool] = Field(default=None, description="Updated active/archival status")
    version: Optional[int] = Field(default=None, ge=1, description="Expected product version for optimistic concurrency control")

    @field_validator("name")
    @classmethod
    def validate_name(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        trimmed = v.strip()
        if not trimmed:
            raise ValueError("Product name cannot be empty or blank")
        return trimmed

    @field_validator("sku")
    @classmethod
    def validate_sku(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        trimmed = v.strip()
        if not trimmed:
            raise ValueError("SKU cannot be empty or blank")
        return trimmed


class ProductResponse(BaseModel):
    id: int
    name: str
    sku: str
    category_id: Optional[int] = None
    category_name: Optional[str] = None
    cost_price: Decimal
    sale_price: Decimal
    stock: int
    min_stock: int
    is_active: bool
    version: int
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)
