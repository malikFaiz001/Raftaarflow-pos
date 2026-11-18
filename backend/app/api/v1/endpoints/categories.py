"""Category management API endpoints."""

from typing import List, Optional
from fastapi import APIRouter, Query, Response, status

from app.api.deps import AuthenticatedCashier, DBSession
from app.schemas.category import CategoryCreate, CategoryResponse, CategoryUpdate
from app.services.category_service import CategoryService

router = APIRouter(prefix="/categories", tags=["Categories"])


@router.get(
    "",
    response_model=List[CategoryResponse],
    summary="List Categories",
    description="Retrieve product categories belonging to the current shop, optionally filtered by active status.",
)
async def list_categories(
    session: DBSession,
    current_cashier: AuthenticatedCashier,
    is_active: Optional[bool] = Query(default=None, description="Filter categories by active status"),
) -> List[CategoryResponse]:
    service = CategoryService(session)
    return await service.list_categories(shop_id=current_cashier.shop_id, is_active=is_active)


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
    current_cashier: AuthenticatedCashier,
) -> CategoryResponse:
    service = CategoryService(session)
    return await service.create_category(shop_id=current_cashier.shop_id, data=category_in)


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
    current_cashier: AuthenticatedCashier,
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
    description="Hard delete an empty category. Returns 409 Conflict if products are assigned to it.",
)
async def delete_category(
    category_id: int,
    session: DBSession,
    current_cashier: AuthenticatedCashier,
) -> Response:
    service = CategoryService(session)
    await service.delete_category(shop_id=current_cashier.shop_id, category_id=category_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
