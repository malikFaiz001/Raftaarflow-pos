"""Pydantic schemas for LumaPOS."""

from app.schemas.analysis import AnalysisResponse, CategoryShare, WeeklySales
from app.schemas.auth import (
    CashierLoginRequest,
    CashierResponse,
    LogoutResponse,
    StaffCreateRequest,
    TokenResponse,
)
from app.schemas.category import CategoryCreate, CategoryResponse, CategoryUpdate
from app.schemas.checkout import (
    CartItemRequest,
    CheckoutRequest,
    SaleDetailResponse,
    SaleItemResponse,
    SaleResponse,
)
from app.schemas.common import HealthResponse, MoneyAmount, ReadinessResponse
from app.schemas.product import ProductCreate, ProductResponse, ProductUpdate
from app.schemas.settings import ShopSettingsResponse, ShopSettingsUpdate
from app.schemas.shop import ShopResponse, ShopUpdate
from app.schemas.stock import (
    StockAdjustmentRequest,
    StockAdjustmentResponse,
    StockMovementResponse,
)

__all__ = [
    "HealthResponse",
    "ReadinessResponse",
    "MoneyAmount",
    "CategoryCreate",
    "CategoryUpdate",
    "CategoryResponse",
    "ProductCreate",
    "ProductUpdate",
    "ProductResponse",
    "ShopSettingsUpdate",
    "ShopSettingsResponse",
    "ShopResponse",
    "ShopUpdate",
    "StockAdjustmentRequest",
    "StockAdjustmentResponse",
    "StockMovementResponse",
    "CashierLoginRequest",
    "CashierResponse",
    "TokenResponse",
    "LogoutResponse",
    "CartItemRequest",
    "CheckoutRequest",
    "SaleResponse",
    "AnalysisResponse",
    "CategoryShare",
    "WeeklySales",
    "SaleDetailResponse",
    "SaleItemResponse",
]
