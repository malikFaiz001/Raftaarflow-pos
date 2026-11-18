"""Data access repositories."""

from app.repositories.cashier_repo import CashierRepository
from app.repositories.category_repo import CategoryRepository
from app.repositories.product_repo import ProductRepository
from app.repositories.sale_repo import SaleRepository
from app.repositories.settings_repo import SettingsRepository
from app.repositories.shop_repo import ShopRepository
from app.repositories.stock_movement_repo import StockMovementRepository

__all__ = [
    "CashierRepository",
    "CategoryRepository",
    "ProductRepository",
    "SaleRepository",
    "SettingsRepository",
    "ShopRepository",
    "StockMovementRepository",
]
