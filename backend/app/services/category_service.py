"""Service layer for Category operations with 2-level hierarchy support."""

from typing import List, Optional
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictException, ResourceNotFoundException, ValidationException
from app.models.category import Category
from app.repositories.category_repo import CategoryRepository
from app.schemas.category import (
    CategoryCreate,
    CategoryResolveRequest,
    CategoryResolveResponse,
    CategoryResponse,
    CategoryUpdate,
)


class CategoryService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = CategoryRepository(session)

    async def list_categories(
        self,
        shop_id: int,
        is_active: Optional[bool] = None,
        tree: bool = False,
        q: Optional[str] = None,
    ) -> List[CategoryResponse]:
        if tree:
            # Tree mode: query top-level and children
            all_items = await self.repo.list_categories_with_counts(shop_id=shop_id, is_active=is_active, query=None)
            category_map = {}
            for cat, count in all_items:
                resp = CategoryResponse.model_validate(cat)
                resp.product_count = count
                resp.children = []
                category_map[cat.id] = resp

            top_level = []
            for cat_id, resp in category_map.items():
                if resp.parent_id is not None and resp.parent_id in category_map:
                    category_map[resp.parent_id].children.append(resp)
                elif resp.parent_id is None:
                    top_level.append(resp)

            if q:
                clean_q = q.strip().lower()
                # Filter tree to top-levels matching or having matching children
                filtered_tree = []
                for parent in top_level:
                    parent_matches = clean_q in parent.name.lower()
                    matching_children = [c for c in parent.children if clean_q in c.name.lower()]
                    if parent_matches or matching_children:
                        parent_copy = parent.model_copy()
                        if not parent_matches:
                            parent_copy.children = matching_children
                        filtered_tree.append(parent_copy)
                return filtered_tree

            return top_level

        # Flat mode
        items = await self.repo.list_categories_with_counts(shop_id=shop_id, is_active=is_active, query=q)
        responses = []
        for cat, count in items:
            resp = CategoryResponse.model_validate(cat)
            resp.product_count = count
            responses.append(resp)
        return responses

    async def get_category(self, shop_id: int, category_id: int) -> CategoryResponse:
        category = await self.repo.get_by_id(shop_id=shop_id, category_id=category_id)
        if category is None:
            raise ResourceNotFoundException("Category not found")
        count = await self.repo.count_products_for_category(shop_id=shop_id, category_id=category_id)
        resp = CategoryResponse.model_validate(category)
        resp.product_count = count
        return resp

    async def create_category(self, shop_id: int, data: CategoryCreate) -> CategoryResponse:
        clean_name = data.name.strip()

        # Validate parent hierarchy if parent_id is given
        if data.parent_id is not None:
            parent = await self.repo.get_by_id(shop_id=shop_id, category_id=data.parent_id)
            if parent is None:
                raise ResourceNotFoundException(f"Parent category {data.parent_id} does not exist in this shop")
            if parent.parent_id is not None:
                raise ValidationException("Category hierarchy cannot exceed 2 levels (a subcategory cannot have children).")

        existing = await self.repo.get_by_name_lower(shop_id=shop_id, name=clean_name, parent_id=data.parent_id)
        if existing is not None:
            raise ConflictException("A category with this name already exists in this hierarchy level.")

        category = Category(
            shop_id=shop_id,
            name=clean_name,
            parent_id=data.parent_id,
            is_active=data.is_active,
        )
        try:
            created = await self.repo.create(category)
        except IntegrityError:
            await self.session.rollback()
            raise ConflictException("A category with this name already exists in this hierarchy level.")

        return CategoryResponse.model_validate(created)

    async def resolve_category(self, shop_id: int, data: CategoryResolveRequest) -> CategoryResolveResponse:
        """Atomic get-or-create of main category and optional subcategory."""
        clean_main = data.main_category.strip()
        clean_sub = data.sub_category.strip() if data.sub_category else None

        already_existed = True

        # 1. Resolve main category
        main_cat = await self.repo.get_by_name_lower(shop_id=shop_id, name=clean_main, parent_id=None)
        if main_cat is None:
            already_existed = False
            main_cat = Category(
                shop_id=shop_id,
                name=clean_main,
                parent_id=None,
                is_active=True,
            )
            try:
                main_cat = await self.repo.create(main_cat)
            except IntegrityError:
                await self.session.rollback()
                main_cat = await self.repo.get_by_name_lower(shop_id=shop_id, name=clean_main, parent_id=None)
                if main_cat is None:
                    raise ConflictException("Could not resolve main category.")

        # 2. Resolve subcategory if requested
        sub_cat = None
        if clean_sub:
            sub_cat = await self.repo.get_by_name_lower(shop_id=shop_id, name=clean_sub, parent_id=main_cat.id)
            if sub_cat is None:
                already_existed = False
                sub_cat = Category(
                    shop_id=shop_id,
                    name=clean_sub,
                    parent_id=main_cat.id,
                    is_active=True,
                )
                try:
                    sub_cat = await self.repo.create(sub_cat)
                except IntegrityError:
                    await self.session.rollback()
                    sub_cat = await self.repo.get_by_name_lower(shop_id=shop_id, name=clean_sub, parent_id=main_cat.id)
                    if sub_cat is None:
                        raise ConflictException("Could not resolve subcategory.")

        main_resp = CategoryResponse.model_validate(main_cat)
        sub_resp = CategoryResponse.model_validate(sub_cat) if sub_cat else None

        return CategoryResolveResponse(
            main=main_resp,
            sub=sub_resp,
            already_existed=already_existed,
        )

    async def update_category(self, shop_id: int, category_id: int, data: CategoryUpdate) -> CategoryResponse:
        category = await self.repo.get_by_id(shop_id=shop_id, category_id=category_id)
        if category is None:
            raise ResourceNotFoundException("Category not found")

        # Depth and parent validation
        target_parent_id = data.parent_id if data.parent_id is not None else category.parent_id
        if target_parent_id is not None:
            if target_parent_id == category.id:
                raise ValidationException("Category cannot be its own parent.")
            parent = await self.repo.get_by_id(shop_id=shop_id, category_id=target_parent_id)
            if parent is None:
                raise ResourceNotFoundException("Target parent category does not exist in this shop.")
            if parent.parent_id is not None:
                raise ValidationException("Category hierarchy cannot exceed 2 levels (parent is already a subcategory).")
            # If this category has children, it cannot become a child
            child_count = await self.repo.count_children(shop_id=shop_id, category_id=category.id)
            if child_count > 0:
                raise ValidationException("Category hierarchy cannot exceed 2 levels (category already has subcategories).")

        if data.parent_id is not None:
            category.parent_id = data.parent_id

        if data.name is not None and data.name.strip().lower() != category.name.strip().lower():
            clean_name = data.name.strip()
            existing = await self.repo.get_by_name_lower(shop_id=shop_id, name=clean_name, parent_id=category.parent_id)
            if existing is not None and existing.id != category.id:
                raise ConflictException("A category with this name already exists in this hierarchy level.")
            category.name = clean_name

        if data.is_active is not None:
            category.is_active = data.is_active

        try:
            await self.session.flush()
            await self.session.refresh(category)
        except IntegrityError:
            await self.session.rollback()
            raise ConflictException("Category update violates uniqueness or hierarchy constraints.")

        return CategoryResponse.model_validate(category)

    async def delete_category(
        self,
        shop_id: int,
        category_id: int,
        action: Optional[str] = None,
        reassign_to_general: bool = False,
    ) -> None:
        category = await self.repo.get_by_id(shop_id=shop_id, category_id=category_id)
        if category is None:
            raise ResourceNotFoundException("Category not found")

        child_categories = await self.repo.get_child_categories(shop_id=shop_id, category_id=category_id)
        all_category_ids = [category_id] + [c.id for c in child_categories]

        product_count = await self.repo.count_products_for_category_ids(
            shop_id=shop_id, category_ids=all_category_ids
        )

        effective_action = action
        if not effective_action and reassign_to_general:
            effective_action = "move_to_general"

        if effective_action == "move_to_general":
            general_cat = await self.repo.get_by_name(shop_id=shop_id, name="General")
            if not general_cat:
                general_cat = Category(
                    shop_id=shop_id,
                    name="General",
                    parent_id=None,
                    is_active=True,
                )
                general_cat = await self.repo.create(general_cat)

            if product_count > 0:
                await self.repo.reassign_products_for_categories(
                    shop_id=shop_id,
                    category_ids=all_category_ids,
                    new_category_id=general_cat.id,
                )

            for child in child_categories:
                await self.repo.delete(child)

            await self.repo.delete(category)

        elif effective_action == "delete_products":
            general_cat = await self.repo.get_by_name(shop_id=shop_id, name="General")
            if not general_cat:
                general_cat = Category(
                    shop_id=shop_id,
                    name="General",
                    parent_id=None,
                    is_active=True,
                )
                general_cat = await self.repo.create(general_cat)

            if product_count > 0:
                await self.repo.archive_products_for_categories(
                    shop_id=shop_id,
                    category_ids=all_category_ids,
                    fallback_category_id=general_cat.id,
                )

            for child in child_categories:
                await self.repo.delete(child)

            await self.repo.delete(category)

        else:
            if child_categories:
                raise ConflictException("Category cannot be deleted while sub-categories are assigned to it. Archive it instead.")
            if product_count > 0:
                raise ConflictException("Category cannot be deleted while products are assigned to it. Archive it instead.")

            await self.repo.delete(category)
