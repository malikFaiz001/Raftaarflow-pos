"""Category management API endpoints."""

from typing import List, Optional
from fastapi import APIRouter, Query, Response, status

from app.api.deps import AuthenticatedCashier, DBSession, RequireManager
from app.schemas.category import (
    CategoryCreate,
    CategoryResolveRequest,
    CategoryResolveResponse,
    CategoryResponse,
    CategoryUpdate,
)
from app.services.category_service import CategoryService

router = APIRouter(prefix="/categories", tags=["Categories"])


@router.get(
    "",
    response_model=List[CategoryResponse],
    summary="List Categories",
    description="Retrieve product categories belonging to the current shop, optionally structured as a tree or filtered by query.",
)
async def list_categories(
    session: DBSession,
    current_cashier: AuthenticatedCashier,
    is_active: Optional[bool] = Query(default=None, description="Filter categories by active status"),
    tree: bool = Query(default=False, description="Return categories as 2-level hierarchy tree (mains with children)"),
    q: Optional[str] = Query(default=None, description="Case-insensitive substring search (Urdu-safe)"),
) -> List[CategoryResponse]:
    service = CategoryService(session)
    return await service.list_categories(
        shop_id=current_cashier.shop_id,
        is_active=is_active,
        tree=tree,
        q=q,
    )


@router.post(
    "/resolve",
    response_model=CategoryResolveResponse,
    status_code=status.HTTP_200_OK,
    summary="Resolve or Create Category Hierarchy",
    description="Atomic get-or-create of main and optional subcategory scoped to current shop.",
)
async def resolve_category(
    resolve_in: CategoryResolveRequest,
    session: DBSession,
    current_cashier: RequireManager,
) -> CategoryResolveResponse:
    service = CategoryService(session)
    return await service.resolve_category(shop_id=current_cashier.shop_id, data=resolve_in)


@router.post(
    "",
    response_model=CategoryResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create Category",
    description="Create a new product category scoped to the current shop.",
)
async def create_category(
    category_in: CategoryCreate,
    session: DBSession,
    current_cashier: RequireManager,
) -> CategoryResponse:
    service = CategoryService(session)
    return await service.create_category(shop_id=current_cashier.shop_id, data=category_in)


@router.get(
    "/{category_id}",
    response_model=CategoryResponse,
    summary="Get Category",
    description="Get a category by ID for the current shop.",
)
async def get_category(
    category_id: int,
    session: DBSession,
    current_cashier: AuthenticatedCashier,
) -> CategoryResponse:
    service = CategoryService(session)
    return await service.get_category(shop_id=current_cashier.shop_id, category_id=category_id)


@router.put(
    "/{category_id}",
    response_model=CategoryResponse,
    summary="Update Category",
    description="Update a shop's category name and/or active status.",
)
async def update_category(
    category_id: int,
    category_in: CategoryUpdate,
    session: DBSession,
    current_cashier: RequireManager,
) -> CategoryResponse:
    service = CategoryService(session)
    return await service.update_category(
        shop_id=current_cashier.shop_id,
        category_id=category_id,
        data=category_in,
    )


@router.delete(
    "/{category_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete Category",
    description="Delete a category. Supports action='move_to_general' | 'delete_products', and backwards-compatible reassign_to_general=true.",
)
async def delete_category(
    category_id: int,
    session: DBSession,
    current_cashier: AuthenticatedCashier,
    action: Optional[str] = Query(default=None, description="Action: 'move_to_general' or 'delete_products'"),
    reassign_to_general: bool = Query(default=False, description="Legacy flag for move_to_general"),
) -> Response:
    service = CategoryService(session)
    await service.delete_category(
        shop_id=current_cashier.shop_id,
        category_id=category_id,
        action=action,
        reassign_to_general=reassign_to_general,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
