"""Product catalog API endpoints."""

from typing import List, Optional
from fastapi import APIRouter, Query, status

from app.api.deps import AuthenticatedCashier, DBSession
from app.schemas.product import ProductCreate, ProductResponse, ProductUpdate
from app.schemas.stock import (
    StockAdjustmentRequest,
    StockAdjustmentResponse,
    StockMovementResponse,
)
from app.services.product_service import ProductService
from app.services.stock_mutation_service import StockMutationService

router = APIRouter(prefix="/products", tags=["Products"])


@router.get(
    "",
    response_model=List[ProductResponse],
    summary="List Products",
    description="Query catalog products belonging to the current shop with optional filtering.",
)
async def list_products(
    session: DBSession,
    current_cashier: AuthenticatedCashier,
    category_id: Optional[int] = Query(default=None, description="Filter by category ID"),
    query: Optional[str] = Query(default=None, description="Search query matching product name or SKU"),
    is_active: Optional[bool] = Query(default=None, description="Filter by active status (default: all)"),
    low_stock: Optional[bool] = Query(default=None, description="Filter products where stock <= min_stock"),
    limit: int = Query(default=100, ge=1, le=500, description="Pagination limit"),
    offset: int = Query(default=0, ge=0, description="Pagination offset"),
) -> List[ProductResponse]:
    service = ProductService(session)
    return await service.list_products(
        shop_id=current_cashier.shop_id,
        category_id=category_id,
        is_active=is_active,
        search_query=query,
        low_stock=low_stock,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/{product_id}",
    response_model=ProductResponse,
    summary="Get Product by ID",
    description="Retrieve a single product by its integer ID within the current shop.",
)
async def get_product(
    product_id: int,
    session: DBSession,
    current_cashier: AuthenticatedCashier,
) -> ProductResponse:
    service = ProductService(session)
    return await service.get_product(shop_id=current_cashier.shop_id, product_id=product_id)


@router.post(
    "",
    response_model=ProductResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create Product",
    description="Create a new catalog product scoped to the current shop.",
)
async def create_product(
    product_in: ProductCreate,
    session: DBSession,
    current_cashier: AuthenticatedCashier,
) -> ProductResponse:
    service = ProductService(session)
    return await service.create_product(
        shop_id=current_cashier.shop_id,
        data=product_in,
        actor_reference=f"cashier:{current_cashier.username}",
    )


@router.put(
    "/{product_id}",
    response_model=ProductResponse,
    summary="Update Product",
    description="Update a shop's product details. Enforces active SKU uniqueness within the shop.",
)
async def update_product(
    product_id: int,
    product_in: ProductUpdate,
    session: DBSession,
    current_cashier: AuthenticatedCashier,
    expected_version: Optional[int] = Query(default=None, description="Optional expected product version for concurrency control"),
) -> ProductResponse:
    service = ProductService(session)
    return await service.update_product(
        shop_id=current_cashier.shop_id,
        product_id=product_id,
        data=product_in,
        expected_version=expected_version,
    )


@router.patch(
    "/{product_id}",
    response_model=ProductResponse,
    summary="Partially Update Product / Archive",
    description="Partially update shop product fields or toggle archival status.",
)
async def patch_product(
    product_id: int,
    product_in: ProductUpdate,
    session: DBSession,
    current_cashier: AuthenticatedCashier,
    expected_version: Optional[int] = Query(default=None, description="Optional expected product version for concurrency control"),
) -> ProductResponse:
    service = ProductService(session)
    return await service.update_product(
        shop_id=current_cashier.shop_id,
        product_id=product_id,
        data=product_in,
        expected_version=expected_version,
    )


@router.put(
    "/{product_id}/stock",
    response_model=StockAdjustmentResponse,
    summary="Adjust Product Stock Level",
    description="Inventory stepper adjustment scoped to current shop product.",
)
async def adjust_product_stock(
    product_id: int,
    adjustment: StockAdjustmentRequest,
    session: DBSession,
    current_cashier: AuthenticatedCashier,
) -> StockAdjustmentResponse:
    service = StockMutationService(session)
    return await service.adjust_stock(
        shop_id=current_cashier.shop_id,
        product_id=product_id,
        new_stock=adjustment.stock,
        reason=adjustment.reason,
        actor_reference=f"cashier:{current_cashier.username}",
    )


@router.get(
    "/{product_id}/movements",
    response_model=List[StockMovementResponse],
    summary="List Product Stock Movements",
    description="Retrieve audit trail of stock movements for a specific shop product.",
)
async def list_product_stock_movements(
    product_id: int,
    session: DBSession,
    current_cashier: AuthenticatedCashier,
    limit: int = Query(default=100, ge=1, le=500, description="Pagination limit"),
    offset: int = Query(default=0, ge=0, description="Pagination offset"),
) -> List[StockMovementResponse]:
    service = StockMutationService(session)
    return await service.list_product_movements(
        shop_id=current_cashier.shop_id,
        product_id=product_id,
        limit=limit,
        offset=offset,
    )
