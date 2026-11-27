"""Pydantic schemas for Shop Settings."""

from datetime import datetime
from typing import Optional
import zoneinfo
from pydantic import BaseModel, ConfigDict, Field, field_validator


class ShopSettingsUpdate(BaseModel):
    shop_name: Optional[str] = Field(default=None, max_length=255, description="Business store name")
    phone_number: Optional[str] = Field(default=None, max_length=50, description="Receipt contact number")
    shop_address: Optional[str] = Field(default=None, description="Receipt physical address")
    tax_info: Optional[str] = Field(default=None, max_length=100, description="Receipt tax registration info")
    timezone: Optional[str] = Field(default=None, max_length=50, description="IANA timezone identifier")
    retention_days: Optional[int] = Field(default=None, ge=1, le=3650, description="Data retention period in days (default 90)")
    warning_notice_days: Optional[int] = Field(default=None, ge=1, le=90, description="Days before retention cleanup to notify")
    retention_auto_purge: Optional[bool] = Field(default=None, description="Whether automatic purging is enabled (default False)")

    model_config = ConfigDict(extra="forbid")

    @field_validator("timezone")
    @classmethod
    def validate_timezone(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        trimmed = v.strip()
        if not trimmed:
            raise ValueError("Timezone cannot be empty or blank")
        # Validate against standard IANA timezones
        available = zoneinfo.available_timezones()
        if trimmed not in available:
            raise ValueError(f"Invalid IANA timezone identifier: {trimmed}")
        return trimmed


class ShopSettingsResponse(BaseModel):
    id: int
    shop_name: str
    phone_number: str
    shop_address: str
    tax_info: str
    logo_url: Optional[str] = None
    timezone: str
    retention_days: int = 90
    warning_notice_days: int = 15
    retention_auto_purge: bool = False
    retention_warning_acknowledged_at: Optional[datetime] = None
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class RetentionStatusResponse(BaseModel):
    retention_days: int
    retention_auto_purge: bool
    warning_active: bool
    days_until_eligible: Optional[int] = None
    oldest_record_date: Optional[datetime] = None
    eligible_sales_count: int = 0
    warning_acknowledged: bool = False

