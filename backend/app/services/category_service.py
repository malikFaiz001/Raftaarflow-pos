"""Service layer for Category operations."""

from typing import List, Optional
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictException, ResourceNotFoundException
from app.models.category import Category
from app.repositories.category_repo import CategoryRepository
from app.schemas.category import CategoryCreate, CategoryResponse, CategoryUpdate


class CategoryService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = CategoryRepository(session)

    async def list_categories(self, shop_id: int, is_active: Optional[bool] = None) -> List[CategoryResponse]:
        categories = await self.repo.list_categories(shop_id=shop_id, is_active=is_active)
        return [CategoryResponse.model_validate(c) for c in categories]

    async def get_category(self, shop_id: int, category_id: int) -> CategoryResponse:
        category = await self.repo.get_by_id(shop_id=shop_id, category_id=category_id)
        if category is None:
            raise ResourceNotFoundException("Category not found")
        return CategoryResponse.model_validate(category)

    async def create_category(self, shop_id: int, data: CategoryCreate) -> CategoryResponse:
        existing = await self.repo.get_by_name_lower(shop_id=shop_id, name=data.name)
        if existing is not None:
            raise ConflictException(f"Category with name '{data.name}' already exists")

        category = Category(
            shop_id=shop_id,
            name=data.name,
            is_active=data.is_active,
        )
        created = await self.repo.create(category)
        return CategoryResponse.model_validate(created)

    async def update_category(self, shop_id: int, category_id: int, data: CategoryUpdate) -> CategoryResponse:
        category = await self.repo.get_by_id(shop_id=shop_id, category_id=category_id)
        if category is None:
            raise ResourceNotFoundException("Category not found")

        if data.name is not None and data.name.strip().lower() != category.name.strip().lower():
            existing = await self.repo.get_by_name_lower(shop_id=shop_id, name=data.name)
            if existing is not None and existing.id != category.id:
                raise ConflictException(f"Category with name '{data.name}' already exists")
            category.name = data.name

        if data.is_active is not None:
            category.is_active = data.is_active

        return CategoryResponse.model_validate(category)

    async def delete_category(self, shop_id: int, category_id: int) -> None:
        category = await self.repo.get_by_id(shop_id=shop_id, category_id=category_id)
        if category is None:
            raise ResourceNotFoundException("Category not found")

        product_count = await self.repo.count_products_for_category(shop_id=shop_id, category_id=category_id)
        if product_count > 0:
            raise ConflictException("Category cannot be deleted while products are assigned to it")

        await self.repo.delete(category)
