"""Pydantic schemas for cashier authentication and session management."""

from datetime import datetime
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field, field_validator
from app.schemas.shop import ShopResponse


class CashierLoginRequest(BaseModel):
    """Payload for cashier login."""

    username: str = Field(..., min_length=1, max_length=50, description="Cashier username")
    password: str = Field(..., min_length=1, description="Cashier password")

    model_config = ConfigDict(extra="forbid")

    @field_validator("username")
    @classmethod
    def validate_username(cls, v: str) -> str:
        trimmed = v.strip()
        if not trimmed:
            raise ValueError("Username cannot be blank")
        return trimmed


class CashierRegistrationRequest(BaseModel):
    """Payload for first-run cashier registration (fresh installation only)."""

    username: str = Field(..., min_length=1, max_length=50, description="Cashier username")
    password: str = Field(..., min_length=8, description="Cashier password (min 8 characters)")

    model_config = ConfigDict(extra="forbid")

    @field_validator("username")
    @classmethod
    def validate_username(cls, v: str) -> str:
        trimmed = v.strip()
        if not trimmed:
            raise ValueError("Username cannot be blank")
        return trimmed


class CashierRegisterRequest(BaseModel):
    """Payload for open cashier self-registration. Always creates shop owner; role cannot be client-assigned."""

    name: str = Field(..., min_length=1, max_length=100, description="Cashier's full name")
    username: str = Field(..., min_length=1, max_length=50, description="Cashier username")
    password: str = Field(..., min_length=8, description="Cashier password (min 8 characters)")
    confirm_password: Optional[str] = Field(default=None, description="Password confirmation")
    shop_name: Optional[str] = Field(default=None, max_length=255, description="Optional shop name")
    logo_url: Optional[str] = Field(default=None, max_length=500, description="Optional shop logo URL/path")

    model_config = ConfigDict(from_attributes=True, extra="forbid")

    @field_validator("name")
    @classmethod
    def validate_name(cls, v: str) -> str:
        trimmed = v.strip()
        if not trimmed:
            raise ValueError("Name cannot be blank")
        return trimmed

    @field_validator("username")
    @classmethod
    def validate_username(cls, v: str) -> str:
        trimmed = v.strip().lower()
        if not trimmed:
            raise ValueError("Username cannot be blank")
        if " " in trimmed:
            raise ValueError("Username cannot contain spaces")
        return trimmed

    @field_validator("confirm_password")
    @classmethod
    def validate_confirm_password(cls, v: Optional[str], info) -> Optional[str]:
        if v is not None and "password" in info.data:
            if v != info.data["password"]:
                raise ValueError("Passwords do not match")
        return v

    @field_validator("logo_url")
    @classmethod
    def validate_logo_url(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        trimmed = v.strip()
        if not trimmed:
            return None
        lowered = trimmed.lower()
        if lowered.startswith("http://") or lowered.startswith("https://") or trimmed.startswith("/uploads/"):
            return trimmed
        raise ValueError("logo_url must start with http://, https://, or /uploads/")


# Ensure the schema is fully resolved before OpenAPI schema generation.
CashierRegistrationRequest.model_rebuild(force=True)
CashierRegisterRequest.model_rebuild(force=True)


class StaffCreateRequest(BaseModel):
    """Payload for creating staff accounts under an existing shop by owner/manager."""

    name: str = Field(..., min_length=1, max_length=100, description="Staff full name")
    username: str = Field(..., min_length=1, max_length=50, description="Staff username")
    password: str = Field(..., min_length=8, description="Initial password (min 8 characters)")
    role: str = Field(default="cashier", description="Staff role: 'manager' or 'cashier'")

    model_config = ConfigDict(from_attributes=True, extra="forbid")

    @field_validator("name")
    @classmethod
    def validate_name(cls, v: str) -> str:
        trimmed = v.strip()
        if not trimmed:
            raise ValueError("Name cannot be blank")
        return trimmed

    @field_validator("username")
    @classmethod
    def validate_username(cls, v: str) -> str:
        trimmed = v.strip().lower()
        if not trimmed:
            raise ValueError("Username cannot be blank")
        if " " in trimmed:
            raise ValueError("Username cannot contain spaces")
        return trimmed

    @field_validator("role")
    @classmethod
    def validate_role(cls, v: str) -> str:
        normalized = v.strip().lower()
        if normalized not in ("manager", "cashier"):
            raise ValueError("Role must be 'manager' or 'cashier'. Only owners can manage shops.")
        return normalized


StaffCreateRequest.model_rebuild(force=True)


class StaffUpdateRequest(BaseModel):
    """Payload for updating a staff member's active status or role."""

    is_active: Optional[bool] = Field(default=None, description="Active status for account deactivation")
    role: Optional[str] = Field(default=None, description="Staff role: 'manager' or 'cashier'")

    model_config = ConfigDict(from_attributes=True, extra="forbid")

    @field_validator("role")
    @classmethod
    def validate_role(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        normalized = v.strip().lower()
        if normalized not in ("manager", "cashier"):
            raise ValueError("Role must be 'manager' or 'cashier'")
        return normalized


class ChangePasswordRequest(BaseModel):
    """Payload for authenticated password change."""

    current_password: str = Field(..., min_length=1, description="Current password for verification")
    new_password: str = Field(..., min_length=8, description="New password (minimum 8 characters)")

    model_config = ConfigDict(from_attributes=True, extra="forbid")


StaffUpdateRequest.model_rebuild(force=True)
ChangePasswordRequest.model_rebuild(force=True)


class CashierResponse(BaseModel):
    """Cashier public profile schema."""

    id: int
    shop_id: Optional[int] = None
    name: Optional[str] = ""
    username: str
    role: str = "cashier"
    is_active: bool
    created_at: Optional[datetime] = None
    last_login_at: Optional[datetime] = None
    shop: Optional[ShopResponse] = None

    model_config = ConfigDict(from_attributes=True)


class TokenResponse(BaseModel):
    """Authentication token response schema."""

    access_token: str
    token_type: str = "bearer"
    cashier: CashierResponse
    shop: Optional[ShopResponse] = None


class LogoutResponse(BaseModel):
    """Logout confirmation response schema."""

    message: str = "Successfully logged out"
