"""Cashier authentication endpoints."""

from typing import List
from fastapi import APIRouter, Request, status
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.api.deps import (
    AuthenticatedCashier,
    CurrentToken,
    DBSession,
    RequireManager,
    RequireOwner,
)
from app.core.security import get_client_ip
from app.models.cashier import Cashier
from app.schemas.auth import (
    CashierLoginRequest,
    CashierRegisterRequest,
    CashierResponse,
    ChangePasswordRequest,
    LogoutResponse,
    StaffCreateRequest,
    StaffUpdateRequest,
    TokenResponse,
)
from app.services.auth_service import AuthService

router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.post(
    "/register",
    response_model=CashierResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Cashier Open Self-Registration",
    description="Register a new cashier account with open self-registration.",
)
async def register(
    register_in: CashierRegisterRequest,
    session: DBSession,
    request: Request,
) -> CashierResponse:
    client_ip = get_client_ip(request)
    service = AuthService(session)
    return await service.register_cashier(
        name=register_in.name,
        username=register_in.username,
        password=register_in.password,
        shop_name=register_in.shop_name,
        logo_url=register_in.logo_url,
        client_ip=client_ip,
    )


@router.post(
    "/login",
    response_model=TokenResponse,
    status_code=status.HTTP_200_OK,
    summary="Cashier Login",
    description="Authenticate with cashier username and password to receive a signed JWT bearer token.",
)
async def login(
    login_in: CashierLoginRequest,
    session: DBSession,
    request: Request,
) -> TokenResponse:
    client_ip = get_client_ip(request)
    service = AuthService(session)
    return await service.login(username=login_in.username, password=login_in.password, client_ip=client_ip)


@router.get(
    "/me",
    response_model=CashierResponse,
    status_code=status.HTTP_200_OK,
    summary="Current Cashier",
    description="Retrieve the profile of the currently authenticated cashier.",
)
async def get_me(
    current_cashier: AuthenticatedCashier,
) -> CashierResponse:
    return CashierResponse.model_validate(current_cashier)


@router.post(
    "/logout",
    response_model=LogoutResponse,
    status_code=status.HTTP_200_OK,
    summary="Cashier Logout",
    description="Revoke the current bearer token in the database to invalidate the session.",
)
async def logout(
    token: CurrentToken,
    session: DBSession,
) -> LogoutResponse:
    service = AuthService(session)
    return await service.logout(token)


class CashierRegistrationRequest(BaseModel):
    """Payload for first-run cashier registration (fresh installation only)."""

    username: str = Field(..., min_length=1, max_length=50, description="Cashier username")
    password: str = Field(..., min_length=8, description="Cashier password (min 8 characters)")

    model_config = ConfigDict(from_attributes=True)

    @field_validator("username")
    @classmethod
    def validate_username(cls, v: str) -> str:
        trimmed = v.strip()
        if not trimmed:
            raise ValueError("Username cannot be blank")
        return trimmed


@router.post(
    "/register-first",
    response_model=TokenResponse,
    status_code=status.HTTP_201_CREATED,
    summary="First-Run Cashier Registration",
    description=(
        "Register the first cashier account in a fresh installation. "
        "ONLY available when no cashier account exists. "
        "Once the first account is created, this endpoint permanently refuses further requests."
    ),
)
async def register_first(
    registration_in: CashierRegistrationRequest,
    session: DBSession,
) -> TokenResponse:
    service = AuthService(session)
    return await service.register_first_cashier(
        username=registration_in.username,
        password=registration_in.password,
    )


@router.post(
    "/staff",
    response_model=CashierResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create Staff Account (Owner / Manager only)",
    description="Add a manager or cashier account to the authenticated shop. Non-admins receive 403 Forbidden.",
)
async def create_staff(
    staff_in: StaffCreateRequest,
    session: DBSession,
    current_user: RequireManager,
) -> CashierResponse:
    service = AuthService(session)
    return await service.create_staff(
        caller=current_user,
        name=staff_in.name,
        username=staff_in.username,
        password=staff_in.password,
        role=staff_in.role,
    )


@router.get(
    "/staff",
    response_model=List[CashierResponse],
    summary="List Staff Accounts (Owner / Manager only)",
    description="Retrieve all staff accounts for the caller's shop with strict tenant isolation.",
)
async def list_staff(
    session: DBSession,
    current_user: RequireManager,
) -> List[CashierResponse]:
    service = AuthService(session)
    return await service.list_staff(shop_id=current_user.shop_id)


@router.patch(
    "/staff/{staff_id}",
    response_model=CashierResponse,
    status_code=status.HTTP_200_OK,
    summary="Update or Deactivate Staff Account",
    description="Update staff active status or role. Deactivating immediately revokes all active tokens. Requires Manager or Owner role.",
)
async def update_staff(
    staff_id: int,
    payload: StaffUpdateRequest,
    session: DBSession,
    current_user: RequireManager,
) -> CashierResponse:
    service = AuthService(session)
    return await service.update_staff(
        caller=current_user,
        staff_id=staff_id,
        is_active=payload.is_active,
        role=payload.role,
    )


@router.post(
    "/change-password",
    response_model=TokenResponse,
    status_code=status.HTTP_200_OK,
    summary="Change Account Password",
    description="Verify current password, update to a new password, revoke existing tokens across all sessions, and issue a fresh session token.",
)
async def change_password(
    payload: ChangePasswordRequest,
    session: DBSession,
    current_cashier: AuthenticatedCashier,
) -> TokenResponse:
    service = AuthService(session)
    return await service.change_password(
        caller=current_cashier,
        current_password=payload.current_password,
        new_password=payload.new_password,
    )


@router.get(
    "/admin/check",
    summary="Admin Access Verification",
    description="Verify admin privileges. Cashiers and non-owners receive 403 Forbidden.",
)
async def check_admin(
    current_user: RequireOwner,
) -> dict:
    return {
        "status": "admin_granted",
        "username": current_user.username,
        "role": current_user.role,
        "shop_id": current_user.shop_id,
    }
