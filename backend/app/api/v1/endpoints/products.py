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
    description="Query catalog products with optional filtering by category, active status, low stock status, or search query.",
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
    description="Retrieve a single product by its integer ID.",
)
async def get_product(
    product_id: int,
    session: DBSession,
    current_cashier: AuthenticatedCashier,
) -> ProductResponse:
    service = ProductService(session)
    return await service.get_product(product_id)


@router.post(
    "",
    response_model=ProductResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create Product",
    description="Create a new catalog product. If SKU is omitted, a unique collision-resistant SKU is generated.",
)
async def create_product(
    product_in: ProductCreate,
    session: DBSession,
    current_cashier: AuthenticatedCashier,
) -> ProductResponse:
    service = ProductService(session)
    return await service.create_product(product_in, actor_reference=f"cashier:{current_cashier.username}")


@router.put(
    "/{product_id}",
    response_model=ProductResponse,
    summary="Update Product",
    description="Update a product's details. Enforces active SKU uniqueness and optimistic concurrency versioning.",
)
async def update_product(
    product_id: int,
    product_in: ProductUpdate,
    session: DBSession,
    current_cashier: AuthenticatedCashier,
    expected_version: Optional[int] = Query(default=None, description="Optional expected product version for concurrency control"),
) -> ProductResponse:
    service = ProductService(session)
    return await service.update_product(product_id, product_in, expected_version=expected_version)


@router.patch(
    "/{product_id}",
    response_model=ProductResponse,
    summary="Partially Update Product / Archive",
    description="Partially update product fields, toggle archival status, or verify optimistic concurrency version.",
)
async def patch_product(
    product_id: int,
    product_in: ProductUpdate,
    session: DBSession,
    current_cashier: AuthenticatedCashier,
    expected_version: Optional[int] = Query(default=None, description="Optional expected product version for concurrency control"),
) -> ProductResponse:
    service = ProductService(session)
    return await service.update_product(product_id, product_in, expected_version=expected_version)


@router.put(
    "/{product_id}/stock",
    response_model=StockAdjustmentResponse,
    summary="Adjust Product Stock Level",
    description=(
        "Inventory stepper adjustment (AUD-07, STEP-01). Concurrency-safe stock update "
        "with row locking and zero-delta no-op handling. Automatically creates an append-only "
        "COUNT_CORRECTION audit ledger movement record if delta is non-zero."
    ),
)
async def adjust_product_stock(
    product_id: int,
    adjustment: StockAdjustmentRequest,
    session: DBSession,
    current_cashier: AuthenticatedCashier,
) -> StockAdjustmentResponse:
    service = StockMutationService(session)
    return await service.adjust_stock(
        product_id=product_id,
        new_stock=adjustment.stock,
        reason=adjustment.reason,
        actor_reference=f"cashier:{current_cashier.username}",
    )


@router.get(
    "/{product_id}/movements",
    response_model=List[StockMovementResponse],
    summary="List Product Stock Movements",
    description="Retrieve append-only audit trail of stock movements for a specific product, ordered newest first.",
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
        product_id=product_id,
        limit=limit,
        offset=offset,
    )
