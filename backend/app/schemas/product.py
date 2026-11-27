"""Pydantic schemas for Product catalog management with variants and descriptions."""

from datetime import datetime
from decimal import Decimal
from typing import Any, List, Optional, Union
from pydantic import BaseModel, ConfigDict, Field, field_serializer, field_validator, model_validator

from app.schemas.common import MoneyAmount


def validate_description_words(v: Optional[str]) -> Optional[str]:
    """Validate that product description does not exceed 30 words."""
    if v is None:
        return None
    trimmed = v.strip()
    if not trimmed:
        return None
    words = trimmed.split()
    if len(words) > 30:
        raise ValueError(f"Description exceeds 30 words maximum (got {len(words)} words)")
    return trimmed


SUPPORTED_CONTENT_UNITS = {
    # Volume
    "litre": "Litre",
    "liter": "Litre",
    "l": "Litre",
    "millilitre": "Millilitre",
    "milliliter": "Millilitre",
    "ml": "Millilitre",
    # Weight
    "kilogram": "Kilogram",
    "kg": "Kilogram",
    "gram": "Gram",
    "g": "Gram",
    # Length
    "metre": "Metre",
    "meter": "Metre",
    "m": "Metre",
    "centimetre": "Centimetre",
    "centimeter": "Centimetre",
    "cm": "Centimetre",
    # Piece / count
    "piece": "Piece",
    "pieces": "Piece",
    "pcs": "Piece",
    "pc": "Piece",
}


def validate_content_unit(v: Optional[str]) -> Optional[str]:
    """Validate and normalize content measurement unit."""
    if v is None:
        return None
    trimmed = v.strip()
    if not trimmed:
        return None
    lower = trimmed.lower()
    if lower in SUPPORTED_CONTENT_UNITS:
        return SUPPORTED_CONTENT_UNITS[lower]
    valid_names = "Litre (L), Millilitre (ml), Kilogram (kg), Gram (g), Metre (m), Centimetre (cm), Piece (pcs)"
    raise ValueError(f"Unsupported content measurement unit '{trimmed}'. Supported units: {valid_names}")


class VariantCreate(BaseModel):
    variant_name: str = Field(..., min_length=1, max_length=100, description="Pack size / variant label (e.g. 'Small', '500 ml', '5 kg')")
    pack_quantity: Optional[Decimal] = Field(default=None, gt=0, description="Independent numeric pack quantity (e.g. 250, 500, 1.5)")
    content_quantity: Optional[Decimal] = Field(default=None, gt=0, description="Content quantity per unit (e.g. 250, 500, 1.5)")
    content_unit: Optional[str] = Field(default=None, max_length=50, description="Content measurement unit (e.g. 'ml', 'Litre', 'kg', 'g')")
    sku: Optional[str] = Field(default=None, max_length=100, description="Variant SKU or Barcode")
    barcode: Optional[str] = Field(default=None, max_length=100, description="Optional barcode alias for SKU")
    unit: Optional[str] = Field(default=None, max_length=50, description="Unit of measurement inherited from parent product")
    cost_price: MoneyAmount = Field(default=Decimal("0.00"), description="Variant cost price")
    sale_price: MoneyAmount = Field(default=Decimal("0.00"), description="Variant selling price")
    stock: Decimal = Field(default=Decimal("0.000"), ge=0, description="Initial variant stock level")
    min_stock: Decimal = Field(default=Decimal("5.000"), ge=0, description="Low stock alert threshold")
    description: Optional[str] = Field(default=None, max_length=255, description="Optional variant description (<= 30 words)")
    is_active: bool = Field(default=True, description="Whether variant is active")

    model_config = ConfigDict(extra="forbid")

    @model_validator(mode="after")
    def sync_quantities_and_populate_sku(self) -> "VariantCreate":
        if not self.sku and self.barcode:
            self.sku = self.barcode.strip()
        if self.content_quantity is not None and self.pack_quantity is None:
            self.pack_quantity = self.content_quantity
        elif self.pack_quantity is not None and self.content_quantity is None:
            self.content_quantity = self.pack_quantity
        return self

    @field_validator("content_unit")
    @classmethod
    def check_content_unit(cls, v: Optional[str]) -> Optional[str]:
        return validate_content_unit(v)

    @field_validator("description")
    @classmethod
    def check_desc_words(cls, v: Optional[str]) -> Optional[str]:
        return validate_description_words(v)


class ProductCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=255, description="Product display name")
    brand: Optional[str] = Field(default=None, max_length=100, description="Optional brand name (e.g. 'Kohinoor', 'Nestle')")
    sku: Optional[str] = Field(default=None, max_length=100, description="Product SKU / Barcode (auto-generated if omitted)")
    barcode: Optional[str] = Field(default=None, max_length=100, description="Optional barcode alias for SKU")
    category_id: Optional[int] = Field(default=None, description="Foreign key to categories.id")
    cost_price: MoneyAmount = Field(default=Decimal("0.00"), description="Cost price (>= 0.00)")
    sale_price: MoneyAmount = Field(default=Decimal("0.00"), description="Sale price (>= 0.00)")
    stock: Decimal = Field(default=Decimal("0.000"), ge=0, description="Initial stock level (>= 0)")
    min_stock: Decimal = Field(default=Decimal("5.000"), ge=0, description="Low stock threshold alert (>= 0)")
    unit: str = Field(default="Piece", max_length=50, description="Selling unit of measurement")
    pack_quantity: Optional[Decimal] = Field(default=None, gt=0, description="Content quantity per selling unit (e.g. 1, 500, 250)")
    content_quantity: Optional[Decimal] = Field(default=None, gt=0, description="Content quantity per selling unit (e.g. 1, 500, 250)")
    content_unit: Optional[str] = Field(default=None, max_length=50, description="Content measurement unit (e.g. 'Litre', 'kg', 'ml')")
    variant_name: Optional[str] = Field(default=None, max_length=100, description="Optional variant name for standalone variant")
    description: Optional[str] = Field(default=None, max_length=255, description="Short product description (<= 30 words)")
    has_variants: bool = Field(default=False, description="Whether product has pack size variants")
    is_active: bool = Field(default=True, description="Whether the product is active")
    variants: Optional[List[VariantCreate]] = Field(default=None, description="Optional list of variants sharing product name")

    model_config = ConfigDict(extra="forbid")

    @model_validator(mode="after")
    def sync_quantities_and_populate_sku(self) -> "ProductCreate":
        if not self.sku and self.barcode:
            self.sku = self.barcode.strip()
        if self.content_quantity is not None and self.pack_quantity is None:
            self.pack_quantity = self.content_quantity
        elif self.pack_quantity is not None and self.content_quantity is None:
            self.content_quantity = self.pack_quantity
        return self

    @field_validator("name")
    @classmethod
    def validate_name(cls, v: str) -> str:
        trimmed = v.strip()
        if not trimmed:
            raise ValueError("Product name cannot be empty or blank")
        return trimmed

    @field_validator("brand")
    @classmethod
    def validate_brand(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        trimmed = v.strip()
        return trimmed if trimmed else None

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

    @field_validator("content_unit")
    @classmethod
    def check_content_unit(cls, v: Optional[str]) -> Optional[str]:
        return validate_content_unit(v)

    @field_validator("description")
    @classmethod
    def check_desc_words(cls, v: Optional[str]) -> Optional[str]:
        return validate_description_words(v)


class ProductUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=255, description="Updated product name")
    brand: Optional[str] = Field(default=None, max_length=100, description="Updated brand name")
    sku: Optional[str] = Field(default=None, min_length=1, max_length=100, description="Updated product SKU")
    barcode: Optional[str] = Field(default=None, max_length=100, description="Optional barcode alias for SKU")
    category_id: Optional[int] = Field(default=None, description="Updated category ID")
    cost_price: Optional[MoneyAmount] = Field(default=None, description="Updated cost price")
    sale_price: Optional[MoneyAmount] = Field(default=None, description="Updated sale price")
    stock: Optional[Decimal] = Field(default=None, ge=0, description="Updated stock level")
    min_stock: Optional[Decimal] = Field(default=None, ge=0, description="Updated low stock threshold")
    unit: Optional[str] = Field(default=None, max_length=50, description="Updated unit of measurement")
    pack_quantity: Optional[Decimal] = Field(default=None, gt=0, description="Updated content quantity")
    content_quantity: Optional[Decimal] = Field(default=None, gt=0, description="Updated content quantity")
    content_unit: Optional[str] = Field(default=None, max_length=50, description="Updated content measurement unit")
    variant_name: Optional[str] = Field(default=None, max_length=100, description="Updated variant label")
    description: Optional[str] = Field(default=None, max_length=255, description="Updated description (<= 30 words)")
    is_active: Optional[bool] = Field(default=None, description="Updated active/archival status")
    version: Optional[int] = Field(default=None, ge=1, description="Expected product version for optimistic concurrency control")

    model_config = ConfigDict(extra="forbid")

    @model_validator(mode="after")
    def sync_quantities_and_populate_sku(self) -> "ProductUpdate":
        if not self.sku and self.barcode:
            self.sku = self.barcode.strip()
        if self.content_quantity is not None and self.pack_quantity is None:
            self.pack_quantity = self.content_quantity
        elif self.pack_quantity is not None and self.content_quantity is None:
            self.content_quantity = self.pack_quantity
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

    @field_validator("brand")
    @classmethod
    def validate_brand(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        trimmed = v.strip()
        return trimmed if trimmed else None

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

    @field_validator("content_unit")
    @classmethod
    def check_content_unit(cls, v: Optional[str]) -> Optional[str]:
        return validate_content_unit(v)

    @field_validator("description")
    @classmethod
    def check_desc_words(cls, v: Optional[str]) -> Optional[str]:
        return validate_description_words(v)


class ProductVariantResponse(BaseModel):
    id: int
    name: str
    brand: Optional[str] = None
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
    parent_id: Optional[int] = None
    variant_name: Optional[str] = None
    pack_quantity: Optional[Decimal] = None
    content_quantity: Optional[Union[int, float]] = None
    content_unit: Optional[str] = None
    description: Optional[str] = None
    has_variants: bool = False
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

    @field_serializer("pack_quantity", "content_quantity", mode="plain")
    def serialize_pack_quantity(self, v: Any) -> Optional[Union[int, float]]:
        if v is None:
            return None
        try:
            d = Decimal(str(v))
            if d % 1 == 0:
                return int(d)
            return float(d)
        except Exception:
            return v

    @model_validator(mode="after")
    def populate_hierarchy_and_barcode(self) -> "ProductVariantResponse":
        self.barcode = self.sku
        if self.category_name and " > " in self.category_name:
            parts = self.category_name.split(" > ", 1)
            self.main_category = parts[0].strip()
            self.sub_category = parts[1].strip()
        elif self.category_name:
            self.main_category = self.category_name
            self.sub_category = None
        if self.content_quantity is None and self.pack_quantity is not None:
            try:
                d = Decimal(str(self.pack_quantity))
                self.content_quantity = int(d) if d % 1 == 0 else float(d)
            except Exception:
                self.content_quantity = self.pack_quantity
        elif self.pack_quantity is None and self.content_quantity is not None:
            try:
                self.pack_quantity = Decimal(str(self.content_quantity))
            except Exception:
                pass
        return self


class ProductResponse(BaseModel):
    id: int
    name: str
    brand: Optional[str] = None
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
    parent_id: Optional[int] = None
    variant_name: Optional[str] = None
    pack_quantity: Optional[Decimal] = None
    content_quantity: Optional[Union[int, float]] = None
    content_unit: Optional[str] = None
    description: Optional[str] = None
    has_variants: bool = False
    variants: List[ProductVariantResponse] = []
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

    @field_serializer("pack_quantity", "content_quantity", mode="plain")
    def serialize_pack_quantity(self, v: Any) -> Optional[Union[int, float]]:
        if v is None:
            return None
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
        if self.content_quantity is None and self.pack_quantity is not None:
            try:
                d = Decimal(str(self.pack_quantity))
                self.content_quantity = int(d) if d % 1 == 0 else float(d)
            except Exception:
                self.content_quantity = self.pack_quantity
        elif self.pack_quantity is None and self.content_quantity is not None:
            try:
                self.pack_quantity = Decimal(str(self.content_quantity))
            except Exception:
                pass
        return self


class PaginatedProductsResponse(BaseModel):
    items: List[ProductResponse]
    total: int
    page: int
    page_size: int
    total_pages: int
