"""Pydantic schemas for Shop entity and settings."""

from datetime import datetime
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field


class ShopResponse(BaseModel):
    """Shop public profile and configuration schema."""

    id: int
    name: str
    phone_number: Optional[str] = None
    shop_address: Optional[str] = None
    tax_info: Optional[str] = None
    logo_url: Optional[str] = None
    timezone: str = "Asia/Karachi"
    is_active: bool = True
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class ShopUpdate(BaseModel):
    """Payload to update store configuration."""

    name: Optional[str] = Field(default=None, min_length=1, max_length=255)
    phone_number: Optional[str] = Field(default=None, max_length=50)
    shop_address: Optional[str] = Field(default=None)
    tax_info: Optional[str] = Field(default=None, max_length=100)
    logo_url: Optional[str] = Field(default=None, max_length=500)
    timezone: Optional[str] = Field(default=None, max_length=50)

    model_config = ConfigDict(from_attributes=True)
