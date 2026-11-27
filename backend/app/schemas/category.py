"""Pydantic schemas for Category management."""

from datetime import datetime
import re
from typing import List, Optional
from pydantic import BaseModel, ConfigDict, Field, field_validator


def normalize_whitespace(text: Optional[str]) -> Optional[str]:
    if text is None:
        return None
    cleaned = re.sub(r"\s+", " ", text).strip()
    return cleaned if cleaned else None


class CategoryCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100, description="Category name (unique per parent)")
    parent_id: Optional[int] = Field(default=None, description="Optional parent category ID for 2-level hierarchy")
    is_active: bool = Field(default=True, description="Whether the category is active")

    model_config = ConfigDict(extra="forbid")

    @field_validator("name")
    @classmethod
    def validate_name(cls, v: str) -> str:
        cleaned = normalize_whitespace(v)
        if not cleaned:
            raise ValueError("Category name cannot be empty or blank")
        return cleaned


class CategoryUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=100, description="Updated category name")
    parent_id: Optional[int] = Field(default=None, description="Updated parent category ID")
    is_active: Optional[bool] = Field(default=None, description="Updated active status")

    model_config = ConfigDict(extra="forbid")

    @field_validator("name")
    @classmethod
    def validate_name(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = normalize_whitespace(v)
        if not cleaned:
            raise ValueError("Category name cannot be empty or blank")
        return cleaned


class CategoryResolveRequest(BaseModel):
    main_category: str = Field(min_length=1, max_length=100, description="Main category name")
    sub_category: Optional[str] = Field(default=None, max_length=100, description="Optional subcategory name")

    model_config = ConfigDict(extra="forbid")

    @field_validator("main_category")
    @classmethod
    def validate_main(cls, v: str) -> str:
        cleaned = normalize_whitespace(v)
        if not cleaned:
            raise ValueError("Main category name cannot be empty or blank")
        return cleaned

    @field_validator("sub_category")
    @classmethod
    def validate_sub(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = normalize_whitespace(v)
        return cleaned if cleaned else None


class CategoryResponse(BaseModel):
    id: int
    shop_id: int
    name: str
    parent_id: Optional[int] = None
    product_count: int = 0
    is_active: bool
    created_at: datetime
    updated_at: datetime
    children: List["CategoryResponse"] = []

    model_config = ConfigDict(from_attributes=True)


class CategoryResolveResponse(BaseModel):
    main: CategoryResponse
    sub: Optional[CategoryResponse] = None
    already_existed: bool
