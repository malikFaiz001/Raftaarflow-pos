"""Pydantic schemas for Product catalog management."""

from datetime import datetime
from decimal import Decimal
from typing import Optional, Union, Any
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator, field_serializer

from app.schemas.common import MoneyAmount


class ProductCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=255, description="Product display name")
    sku: Optional[str] = Field(default=None, max_length=100, description="Product SKU / Barcode (auto-generated if omitted)")
    barcode: Optional[str] = Field(default=None, max_length=100, description="Optional barcode alias for SKU")
    category_id: Optional[int] = Field(default=None, description="Foreign key to categories.id")
    cost_price: MoneyAmount = Field(default=Decimal("0.00"), description="Cost price (>= 0.00)")
    sale_price: MoneyAmount = Field(default=Decimal("0.00"), description="Sale price (>= 0.00)")
    stock: Decimal = Field(default=Decimal("0.000"), ge=0, description="Initial stock level (>= 0)")
    min_stock: Decimal = Field(default=Decimal("5.000"), ge=0, description="Low stock threshold alert (>= 0)")
    unit: str = Field(default="Piece", max_length=50, description="Unit of measurement")
    is_active: bool = Field(default=True, description="Whether the product is active")

    @model_validator(mode="after")
    def populate_sku_from_barcode(self) -> "ProductCreate":
        if not self.sku and self.barcode:
            self.sku = self.barcode.strip()
        return self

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

    @field_validator("unit")
    @classmethod
    def validate_unit(cls, v: str) -> str:
        trimmed = v.strip()
        return trimmed if trimmed else "Piece"


class ProductUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=255, description="Updated product name")
    sku: Optional[str] = Field(default=None, min_length=1, max_length=100, description="Updated product SKU")
    barcode: Optional[str] = Field(default=None, max_length=100, description="Optional barcode alias for SKU")
    category_id: Optional[int] = Field(default=None, description="Updated category ID")
    cost_price: Optional[MoneyAmount] = Field(default=None, description="Updated cost price")
    sale_price: Optional[MoneyAmount] = Field(default=None, description="Updated sale price")
    min_stock: Optional[Decimal] = Field(default=None, ge=0, description="Updated low stock threshold")
    unit: Optional[str] = Field(default=None, max_length=50, description="Updated unit of measurement")
    is_active: Optional[bool] = Field(default=None, description="Updated active/archival status")
    version: Optional[int] = Field(default=None, ge=1, description="Expected product version for optimistic concurrency control")

    @model_validator(mode="after")
    def populate_sku_from_barcode(self) -> "ProductUpdate":
        if not self.sku and self.barcode:
            self.sku = self.barcode.strip()
        return self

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

    @field_validator("unit")
    @classmethod
    def validate_unit(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        trimmed = v.strip()
        return trimmed if trimmed else "Piece"


class ProductResponse(BaseModel):
    id: int
    name: str
    sku: str
    barcode: Optional[str] = None
    category_id: Optional[int] = None
    category_name: Optional[str] = None
    main_category: Optional[str] = None
    sub_category: Optional[str] = None
    cost_price: Decimal
    sale_price: Decimal
    stock: Decimal
    min_stock: Decimal
    unit: str = "Piece"
    is_active: bool
    version: int
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)

    @field_serializer("stock", "min_stock", mode="plain")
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

    @model_validator(mode="after")
    def populate_hierarchy_and_barcode(self) -> "ProductResponse":
        self.barcode = self.sku
        if self.category_name and " > " in self.category_name:
            parts = self.category_name.split(" > ", 1)
            self.main_category = parts[0].strip()
            self.sub_category = parts[1].strip()
        elif self.category_name:
            self.main_category = self.category_name
            self.sub_category = None
        return self
