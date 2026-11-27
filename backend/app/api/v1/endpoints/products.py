"""Product catalog API endpoints."""

import csv
import io
from typing import List, Optional, Union
from fastapi import APIRouter, Query, Response, status

from app.api.deps import AuthenticatedCashier, DBSession, RequireManager
from app.schemas.product import (
    PaginatedProductsResponse,
    ProductCreate,
    ProductResponse,
    ProductUpdate,
    ProductVariantResponse,
    VariantCreate,
)
from app.schemas.stock import (
    StockAdjustmentRequest,
    StockAdjustmentResponse,
    StockMovementResponse,
)
from app.services.product_service import ProductService
from app.services.stock_mutation_service import StockMutationService

router = APIRouter(prefix="/products", tags=["Products"])


def _sanitize_csv(val) -> str:
    if val is None:
        return ""
    s = str(val)
    if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
        return f"'{s}"
    return s


@router.get(
    "/export/csv",
    summary="Export Products to CSV",
    description="Export catalog products for the current shop with formula injection mitigation. Requires Manager or Owner role.",
)
async def export_products_csv(
    session: DBSession,
    current_cashier: RequireManager,
    is_active: Optional[bool] = Query(default=None),
) -> Response:
    service = ProductService(session)
    products = await service.list_products(
        shop_id=current_cashier.shop_id,
        is_active=is_active,
        limit=10000,
        offset=0,
    )
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow([
        "ID", "Name", "Brand", "SKU", "Category", "Cost Price", "Sale Price",
        "Stock", "Min Stock", "Unit", "Pack Quantity", "Active", "Has Variants", "Variant Name", "Description"
    ])
    for p in products:
        writer.writerow([
            _sanitize_csv(p.id),
            _sanitize_csv(p.name),
            _sanitize_csv(getattr(p, "brand", "") or ""),
            _sanitize_csv(p.sku),
            _sanitize_csv(p.category_name or ""),
            _sanitize_csv(p.cost_price),
            _sanitize_csv(p.sale_price),
            _sanitize_csv(p.stock),
            _sanitize_csv(p.min_stock),
            _sanitize_csv(p.unit),
            _sanitize_csv(p.pack_quantity if getattr(p, "pack_quantity", None) is not None else ""),
            _sanitize_csv("Yes" if p.is_active else "No"),
            _sanitize_csv("Yes" if p.has_variants else "No"),
            _sanitize_csv(p.variant_name or ""),
            _sanitize_csv(p.description or ""),
        ])
    csv_bytes = output.getvalue().encode("utf-8-sig")
    return Response(
        content=csv_bytes,
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="products_export.csv"'},
    )


@router.get(
    "",
    response_model=Union[PaginatedProductsResponse, List[ProductResponse]],
    summary="List Products",
    description="Query catalog products belonging to the current shop with optional filtering.",
)
async def list_products(
    session: DBSession,
    current_cashier: AuthenticatedCashier,
    category_id: Optional[int] = Query(default=None, description="Filter by category ID"),
    query: Optional[str] = Query(default=None, description="Search query matching product name, SKU, or brand"),
    brand: Optional[str] = Query(default=None, description="Filter products by brand"),
    is_active: Optional[bool] = Query(default=None, description="Filter by active status (default: all)"),
    active_only: Optional[bool] = Query(default=None, description="Alias for is_active boolean"),
    low_stock: Optional[bool] = Query(default=None, description="Filter products where stock <= min_stock"),
    parents_only: Optional[bool] = Query(default=None, description="Filter only parent/standalone products"),
    in_stock_first: bool = Query(default=False, description="Sort in-stock products before out-of-stock"),
    page: Optional[int] = Query(default=None, ge=1, description="Page number for pagination"),
    page_size: Optional[int] = Query(default=None, ge=1, le=500, description="Page size for pagination"),
    limit: int = Query(default=100, ge=1, le=500, description="Pagination limit"),
    offset: int = Query(default=0, ge=0, description="Pagination offset"),
) -> Union[PaginatedProductsResponse, List[ProductResponse]]:
    service = ProductService(session)
    effective_is_active = is_active if is_active is not None else active_only
    if page is not None:
        p_size = page_size or limit
        return await service.paginate_products(
            shop_id=current_cashier.shop_id,
            category_id=category_id,
            is_active=effective_is_active,
            search_query=query,
            brand=brand,
            low_stock=low_stock,
            parents_only=parents_only,
            in_stock_first=in_stock_first,
            page=page,
            page_size=p_size,
        )
    return await service.list_products(
        shop_id=current_cashier.shop_id,
        category_id=category_id,
        is_active=effective_is_active,
        search_query=query,
        brand=brand,
        low_stock=low_stock,
        parents_only=parents_only,
        in_stock_first=in_stock_first,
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
    current_cashier: RequireManager,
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
    current_cashier: RequireManager,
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
    current_cashier: RequireManager,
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
@router.post(
    "/{product_id}/stock/adjust",
    response_model=StockAdjustmentResponse,
    summary="Adjust Product Stock Level (Alias)",
    description="Inventory stepper adjustment scoped to current shop product.",
)
async def adjust_product_stock(
    product_id: int,
    adjustment: StockAdjustmentRequest,
    session: DBSession,
    current_cashier: RequireManager,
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


@router.delete(
    "/{product_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Permanently Delete Product",
    description="Permanently delete a product if it has no sales, returns, or stock movements. Rejects with 409 if historical records exist.",
)
async def delete_product(
    product_id: int,
    session: DBSession,
    current_cashier: RequireManager,
) -> None:
    service = ProductService(session)
    await service.delete_product(
        shop_id=current_cashier.shop_id,
        product_id=product_id,
    )


@router.post(
    "/{product_id}/variants",
    response_model=ProductVariantResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Add Product Variant",
    description="Add a new variant pack-size to an existing product.",
)
async def add_product_variant(
    product_id: int,
    variant_in: VariantCreate,
    session: DBSession,
    current_cashier: RequireManager,
) -> ProductVariantResponse:
    service = ProductService(session)
    return await service.add_variant(
        shop_id=current_cashier.shop_id,
        product_id=product_id,
        data=variant_in,
        actor_reference=f"cashier:{current_cashier.username}",
    )
