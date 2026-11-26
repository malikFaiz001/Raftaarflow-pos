"""Service layer for Product catalog operations."""

from datetime import datetime, timezone
from decimal import Decimal
import secrets
import string
from typing import List, Optional
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictException, ResourceNotFoundException, ValidationException
from app.models.product import Product
from app.models.sale import SaleItem
from app.models.sale_return import SaleReturnItem
from app.models.stock_movement import StockMovement
from app.repositories.category_repo import CategoryRepository
from app.repositories.product_repo import ProductRepository
from app.repositories.stock_movement_repo import StockMovementRepository
from app.schemas.product import (
    PaginatedProductsResponse,
    ProductCreate,
    ProductResponse,
    ProductUpdate,
    ProductVariantResponse,
    VariantCreate,
)


def generate_collision_resistant_sku() -> str:
    """Generate a collision-resistant sequential/random SKU (SKU-YYYYMMDD-XXXXX)."""
    date_part = datetime.now(timezone.utc).strftime("%Y%m%d")
    chars = string.ascii_uppercase + string.digits
    rand_part = "".join(secrets.choice(chars) for _ in range(5))
    return f"SKU-{date_part}-{rand_part}"


class ProductService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = ProductRepository(session)
        self.category_repo = CategoryRepository(session)
        self.stock_repo = StockMovementRepository(session)

    async def list_products(
        self,
        shop_id: int,
        category_id: Optional[int] = None,
        is_active: Optional[bool] = None,
        search_query: Optional[str] = None,
        brand: Optional[str] = None,
        low_stock: Optional[bool] = None,
        parents_only: Optional[bool] = None,
        in_stock_first: bool = False,
        limit: int = 100,
        offset: int = 0,
    ) -> List[ProductResponse]:
        products = await self.repo.list_products(
            shop_id=shop_id,
            category_id=category_id,
            is_active=is_active,
            search_query=search_query,
            brand=brand,
            low_stock=low_stock,
            parents_only=parents_only,
            in_stock_first=in_stock_first,
            limit=limit,
            offset=offset,
        )
        return [ProductResponse.model_validate(p) for p in products]

    async def paginate_products(
        self,
        shop_id: int,
        category_id: Optional[int] = None,
        is_active: Optional[bool] = None,
        search_query: Optional[str] = None,
        brand: Optional[str] = None,
        low_stock: Optional[bool] = None,
        parents_only: Optional[bool] = None,
        in_stock_first: bool = False,
        page: int = 1,
        page_size: int = 50,
    ) -> PaginatedProductsResponse:
        offset = max(0, (page - 1) * page_size)
        total = await self.repo.count_products(
            shop_id=shop_id,
            category_id=category_id,
            is_active=is_active,
            search_query=search_query,
            brand=brand,
            low_stock=low_stock,
            parents_only=parents_only,
        )
        products = await self.repo.list_products(
            shop_id=shop_id,
            category_id=category_id,
            is_active=is_active,
            search_query=search_query,
            brand=brand,
            low_stock=low_stock,
            parents_only=parents_only,
            in_stock_first=in_stock_first,
            limit=page_size,
            offset=offset,
        )
        total_pages = max(1, (total + page_size - 1) // page_size) if total > 0 else 1
        items = [ProductResponse.model_validate(p) for p in products]
        return PaginatedProductsResponse(
            items=items,
            total=total,
            page=page,
            page_size=page_size,
            total_pages=total_pages,
        )

    async def get_product(self, shop_id: int, product_id: int) -> ProductResponse:
        product = await self.repo.get_by_id(shop_id=shop_id, product_id=product_id)
        if product is None:
            raise ResourceNotFoundException(f"Product with ID {product_id} not found")
        return ProductResponse.model_validate(product)

    async def create_product(
        self,
        shop_id: int,
        data: ProductCreate,
        actor_reference: Optional[str] = None,
    ) -> ProductResponse:
        if data.category_id is None:
            raise ValidationException("Category is required for product creation")
        cat = await self.category_repo.get_by_id(shop_id=shop_id, category_id=data.category_id)
        if cat is None or not cat.is_active:
            raise ValidationException(f"Referenced category ID {data.category_id} does not exist or is inactive")

        # Determine SKU: either client-provided or server-generated
        sku = data.sku
        if not sku:
            for _ in range(5):
                candidate_sku = generate_collision_resistant_sku()
                existing = await self.repo.get_by_sku_upper(shop_id=shop_id, sku=candidate_sku, active_only=True)
                if existing is None:
                    sku = candidate_sku
                    break
            if not sku:
                raise ConflictException("Failed to generate a unique SKU; please supply one manually")
        else:
            # Check active SKU uniqueness within the shop
            existing = await self.repo.get_by_sku_upper(shop_id=shop_id, sku=sku, active_only=True)
            if existing is not None:
                raise ConflictException(f"Product with SKU '{sku}' already exists")

        # Product is created with stock=0 in the base INSERT.
        product = Product(
            shop_id=shop_id,
            name=data.name,
            brand=data.brand,
            sku=sku,
            category_id=data.category_id,
            cost_price=data.cost_price,
            sale_price=data.sale_price,
            stock=Decimal("0.000"),
            min_stock=data.min_stock,
            unit=data.unit,
            pack_quantity=getattr(data, "pack_quantity", None) or getattr(data, "content_quantity", None),
            content_unit=getattr(data, "content_unit", None),
            is_active=data.is_active,
            description=data.description,
            has_variants=bool(getattr(data, "has_variants", False) or (getattr(data, "variants", None) and len(data.variants) > 0)),
            parent_id=None,
            variant_name=None,
            version=1,
        )
        if cat is not None:
            product.category = cat
        created = await self.repo.create(product)

        effective_actor = actor_reference or "system"

        # Atomic initial stock recording via trusted database function (ADR-0004 Option B)
        has_v = bool(getattr(data, "has_variants", False) or (getattr(data, "variants", None) and len(data.variants) > 0))
        if data.stock > 0 and not has_v:
            await self.stock_repo.mutate_stock(
                product_id=created.id,
                shop_id=shop_id,
                new_stock=data.stock,
                movement_type="INITIAL_STOCK",
                reason="Initial inventory on product creation",
                reference_id=str(created.id),
                actor_reference=effective_actor,
            )
            await self.session.refresh(created)

        # Handle nested variants creation if provided
        if has_v and data.variants:
            for v_data in data.variants:
                v_sku = v_data.sku
                if not v_sku:
                    for _ in range(5):
                        candidate_sku = generate_collision_resistant_sku()
                        existing = await self.repo.get_by_sku_upper(shop_id=shop_id, sku=candidate_sku, active_only=True)
                        if existing is None:
                            v_sku = candidate_sku
                            break
                    if not v_sku:
                        raise ConflictException("Failed to generate unique SKU for variant")
                else:
                    existing = await self.repo.get_by_sku_upper(shop_id=shop_id, sku=v_sku, active_only=True)
                    if existing is not None:
                        raise ConflictException(f"Variant SKU '{v_sku}' already exists")

                child_prod = Product(
                    shop_id=shop_id,
                    name=f"{data.name} - {v_data.variant_name}",
                    brand=data.brand,
                    sku=v_sku,
                    category_id=data.category_id,
                    cost_price=v_data.cost_price,
                    sale_price=v_data.sale_price,
                    stock=Decimal("0.000"),
                    min_stock=v_data.min_stock,
                    unit=data.unit,  # Unit strictly inherits parent product's Unit of Measurement
                    pack_quantity=getattr(v_data, "pack_quantity", None) or getattr(v_data, "content_quantity", None),
                    content_unit=getattr(v_data, "content_unit", None),
                    is_active=True,
                    description=v_data.description or data.description,
                    has_variants=False,
                    parent_id=created.id,
                    variant_name=v_data.variant_name,
                    version=1,
                )
                child_created = await self.repo.create(child_prod)
                if v_data.stock > 0:
                    await self.stock_repo.mutate_stock(
                        product_id=child_created.id,
                        shop_id=shop_id,
                        new_stock=v_data.stock,
                        movement_type="INITIAL_STOCK",
                        reason=f"Initial inventory for variant {v_data.variant_name}",
                        reference_id=str(child_created.id),
                        actor_reference=effective_actor,
                    )

        if has_v and data.variants:
            self.session.expire(created, ["variants"])
        refreshed = await self.repo.get_by_id(shop_id=shop_id, product_id=created.id)
        return ProductResponse.model_validate(refreshed or created)

    async def update_product(
        self,
        shop_id: int,
        product_id: int,
        data: ProductUpdate,
        expected_version: Optional[int] = None,
    ) -> ProductResponse:
        product = await self.repo.get_by_id(shop_id=shop_id, product_id=product_id)
        if product is None:
            raise ResourceNotFoundException(f"Product with ID {product_id} not found")

        # Optimistic concurrency version check
        version_to_check = data.version if data.version is not None else expected_version
        if version_to_check is not None and product.version != version_to_check:
            raise ConflictException(
                f"Product version conflict: expected version {version_to_check}, but product is at version {product.version}"
            )

        # Category FK validation within shop
        if data.category_id is not None:
            cat = await self.category_repo.get_by_id(shop_id=shop_id, category_id=data.category_id)
            if cat is None or not cat.is_active:
                raise ValidationException(f"Referenced category ID {data.category_id} does not exist or is inactive")
            product.category_id = data.category_id
            product.category = cat

        # Name update
        if data.name is not None:
            product.name = data.name

        # Brand update (parent is single source of truth; updates variants in same transaction)
        if data.brand is not None:
            if product.parent_id is not None:
                raise ValidationException("Variant brand cannot be edited separately. Update the parent product brand instead.")
            product.brand = data.brand
            if product.variants:
                for v in product.variants:
                    v.brand = data.brand

        # Description and variant_name
        if data.description is not None:
            product.description = data.description
        if data.variant_name is not None:
            product.variant_name = data.variant_name

        # Pricing updates
        if data.cost_price is not None:
            product.cost_price = data.cost_price
        if data.sale_price is not None:
            product.sale_price = data.sale_price
        if data.min_stock is not None:
            product.min_stock = data.min_stock
        if data.unit is not None:
            product.unit = data.unit
            if product.variants:
                for v in product.variants:
                    v.unit = data.unit

        # Content Quantity and Measurement Unit updates
        qty_to_update = data.pack_quantity if data.pack_quantity is not None else data.content_quantity
        if qty_to_update is not None:
            product.pack_quantity = qty_to_update
        if data.content_unit is not None:
            product.content_unit = data.content_unit

        # SKU update & validation within shop
        target_sku = data.sku if data.sku is not None else product.sku
        if data.sku is not None and data.sku.strip().upper() != product.sku.strip().upper():
            existing = await self.repo.get_by_sku_upper(shop_id=shop_id, sku=data.sku, active_only=True)
            if existing is not None and existing.id != product.id:
                raise ConflictException(f"Product with SKU '{data.sku}' already exists")
            product.sku = data.sku

        # Active status / Restoration check within shop
        if data.is_active is not None and data.is_active != product.is_active:
            if data.is_active is True:
                existing = await self.repo.get_by_sku_upper(shop_id=shop_id, sku=target_sku, active_only=True)
                if existing is not None and existing.id != product.id:
                    raise ConflictException("Cannot restore product: SKU is already assigned to an active product")
            product.is_active = data.is_active
            if product.variants:
                for v in product.variants:
                    v.is_active = data.is_active

        # Increment version atomically on successful update
        product.version = product.version + 1

        updated = await self.repo.update(product)
        refreshed = await self.repo.get_by_id(shop_id=shop_id, product_id=updated.id)
        return ProductResponse.model_validate(refreshed or updated)

    async def delete_product(self, shop_id: int, product_id: int) -> bool:
        """Physically delete a product ONLY if it has no sales, returns, or stock movements.
        
        If historical records exist, deletion is rejected with 409 Conflict.
        """
        product = await self.repo.get_by_id(shop_id=shop_id, product_id=product_id)
        if product is None:
            raise ResourceNotFoundException(f"Product with ID {product_id} not found")

        ids_to_check = [product.id]
        if product.variants:
            ids_to_check.extend([v.id for v in product.variants])

        # 1. Check for historical sales
        sale_res = await self.session.execute(
            select(func.count(SaleItem.id)).where(SaleItem.product_id.in_(ids_to_check))
        )
        if (sale_res.scalar_one() or 0) > 0:
            raise ConflictException(
                f"Cannot permanently delete product '{product.name}': historical sales exist. Use Archive instead to preserve financial records."
            )

        # 2. Check for historical returns
        return_res = await self.session.execute(
            select(func.count(SaleReturnItem.id)).where(SaleReturnItem.product_id.in_(ids_to_check))
        )
        if (return_res.scalar_one() or 0) > 0:
            raise ConflictException(
                f"Cannot permanently delete product '{product.name}': historical returns exist. Use Archive instead to preserve financial records."
            )

        # 3. Check for historical stock movements
        movement_res = await self.session.execute(
            select(func.count(StockMovement.id)).where(StockMovement.product_id.in_(ids_to_check))
        )
        if (movement_res.scalar_one() or 0) > 0:
            raise ConflictException(
                f"Cannot permanently delete product '{product.name}': historical stock movements exist. Use Archive instead to preserve audit history."
            )

        # If zero historical records, physically delete
        if product.variants:
            for v in product.variants:
                await self.repo.delete(v)
        await self.repo.delete(product)
        await self.session.commit()
        return True

    async def add_variant(
        self,
        shop_id: int,
        product_id: int,
        data: VariantCreate,
        actor_reference: Optional[str] = None,
    ) -> ProductVariantResponse:
        """Add a new variant pack-size to an existing product."""
        parent = await self.repo.get_by_id(shop_id=shop_id, product_id=product_id)
        if parent is None:
            raise ResourceNotFoundException(f"Parent product with ID {product_id} not found")

        v_sku = data.sku
        if not v_sku:
            for _ in range(5):
                candidate_sku = generate_collision_resistant_sku()
                existing = await self.repo.get_by_sku_upper(shop_id=shop_id, sku=candidate_sku, active_only=True)
                if existing is None:
                    v_sku = candidate_sku
                    break
            if not v_sku:
                raise ConflictException("Failed to generate unique SKU for variant")
        else:
            existing = await self.repo.get_by_sku_upper(shop_id=shop_id, sku=v_sku, active_only=True)
            if existing is not None:
                raise ConflictException(f"Variant SKU '{v_sku}' already exists")

        child_prod = Product(
            shop_id=shop_id,
            name=f"{parent.name} - {data.variant_name}",
            sku=v_sku,
            category_id=parent.category_id,
            cost_price=data.cost_price,
            sale_price=data.sale_price,
            stock=Decimal("0.000"),
            min_stock=data.min_stock,
            unit=parent.unit,  # Variant strictly inherits parent's Unit of Measurement
            pack_quantity=getattr(data, "pack_quantity", None) or getattr(data, "content_quantity", None),
            content_unit=getattr(data, "content_unit", None),
            is_active=True,
            description=data.description or parent.description,
            has_variants=False,
            parent_id=parent.id,
            variant_name=data.variant_name,
            version=1,
        )
        child_created = await self.repo.create(child_prod)

        effective_actor = actor_reference or "system"
        if data.stock > 0:
            await self.stock_repo.mutate_stock(
                product_id=child_created.id,
                shop_id=shop_id,
                new_stock=data.stock,
                movement_type="INITIAL_STOCK",
                reason=f"Initial inventory for variant {data.variant_name}",
                reference_id=str(child_created.id),
                actor_reference=effective_actor,
            )

        if not parent.has_variants:
            # Preserve parent product's original single item as the base variant
            base_sku = f"{parent.sku}-BASE"
            existing_base = await self.repo.get_by_sku_upper(shop_id=shop_id, sku=base_sku, active_only=False)
            if existing_base is None:
                base_prod = Product(
                    shop_id=shop_id,
                    name=f"{parent.name} - Standard",
                    sku=base_sku,
                    category_id=parent.category_id,
                    cost_price=parent.cost_price,
                    sale_price=parent.sale_price,
                    stock=parent.stock,
                    min_stock=parent.min_stock,
                    unit=parent.unit,
                    pack_quantity=parent.pack_quantity or getattr(parent, "content_quantity", None),
                    content_unit=parent.content_unit,
                    is_active=True,
                    description=parent.description,
                    has_variants=False,
                    parent_id=parent.id,
                    variant_name=parent.variant_name or "Standard",
                    version=1,
                )
                await self.repo.create(base_prod)
            parent.has_variants = True
            await self.repo.update(parent)

        await self.session.commit()
        refreshed_child = await self.repo.get_by_id(shop_id=shop_id, product_id=child_created.id)
        return ProductVariantResponse.model_validate(refreshed_child or child_created)
