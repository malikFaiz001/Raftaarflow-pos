"""Pydantic schemas for Category management."""

import re
from datetime import datetime
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


def normalize_whitespace(text: Optional[str]) -> Optional[str]:
    if text is None:
        return None
    cleaned = re.sub(r"\s+", " ", text).strip()
    return cleaned if cleaned else None


class CategoryCreate(BaseModel):
    name: Optional[str] = Field(default=None, max_length=100, description="Category name (unique case-insensitive)")
    main_category: Optional[str] = Field(default=None, max_length=100, description="Main category name (required)")
    sub_category: Optional[str] = Field(default=None, max_length=100, description="Sub category name (optional)")
    is_active: bool = Field(default=True, description="Whether the category is active")

    @model_validator(mode="after")
    def validate_category_fields(self) -> "CategoryCreate":
        raw_main = self.main_category
        raw_sub = self.sub_category
        raw_name = self.name

        # If name was provided and has composite delimiter ' > ', parse it
        if not raw_main and raw_name and " > " in raw_name:
            parts = raw_name.split(" > ", 1)
            raw_main = parts[0]
            if not raw_sub:
                raw_sub = parts[1]

        main = normalize_whitespace(raw_main or raw_name)
        if not main:
            raise ValueError("Main category name cannot be empty or blank")

        sub = normalize_whitespace(raw_sub)

        self.main_category = main
        self.sub_category = sub
        self.name = f"{main} > {sub}" if sub else main
        return self


class CategoryUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=100, description="Updated category name")
    is_active: Optional[bool] = Field(default=None, description="Updated active status")

    @field_validator("name")
    @classmethod
    def validate_name(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = normalize_whitespace(v)
        if not cleaned:
            raise ValueError("Category name cannot be empty or blank")
        return cleaned


class CategoryResponse(BaseModel):
    id: int
    name: str
    main_category: Optional[str] = None
    sub_category: Optional[str] = None
    product_count: int = 0
    is_active: bool
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)

    @model_validator(mode="after")
    def populate_main_and_sub(self) -> "CategoryResponse":
        if self.name and " > " in self.name:
            parts = self.name.split(" > ", 1)
            self.main_category = parts[0].strip()
            self.sub_category = parts[1].strip()
        else:
            self.main_category = self.name
            self.sub_category = None
        return self
