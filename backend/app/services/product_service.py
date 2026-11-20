"""Service layer for Product catalog operations."""

from datetime import datetime, timezone
from decimal import Decimal
import secrets
import string
from typing import List, Optional
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictException, ResourceNotFoundException, ValidationException
from app.models.product import Product
from app.repositories.category_repo import CategoryRepository
from app.repositories.product_repo import ProductRepository
from app.repositories.stock_movement_repo import StockMovementRepository
from app.schemas.product import ProductCreate, ProductResponse, ProductUpdate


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
        low_stock: Optional[bool] = None,
        limit: int = 100,
        offset: int = 0,
    ) -> List[ProductResponse]:
        products = await self.repo.list_products(
            shop_id=shop_id,
            category_id=category_id,
            is_active=is_active,
            search_query=search_query,
            low_stock=low_stock,
            limit=limit,
            offset=offset,
        )
        return [ProductResponse.model_validate(p) for p in products]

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
            sku=sku,
            category_id=data.category_id,
            cost_price=data.cost_price,
            sale_price=data.sale_price,
            stock=Decimal("0.000"),
            min_stock=data.min_stock,
            unit=data.unit,
            is_active=data.is_active,
            version=1,
        )
        if cat is not None:
            product.category = cat
        created = await self.repo.create(product)

        # Atomic initial stock recording via trusted database function (ADR-0004 Option B)
        if data.stock > 0:
            effective_actor = actor_reference or "system"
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
            if cat is not None:
                created.category = cat

        return ProductResponse.model_validate(created)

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

        # Pricing updates
        if data.cost_price is not None:
            product.cost_price = data.cost_price
        if data.sale_price is not None:
            product.sale_price = data.sale_price
        if data.min_stock is not None:
            product.min_stock = data.min_stock
        if data.unit is not None:
            product.unit = data.unit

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

        # Increment version atomically on successful update
        product.version = product.version + 1

        updated = await self.repo.update(product)
        return ProductResponse.model_validate(updated)
