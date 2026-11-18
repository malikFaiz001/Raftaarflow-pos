"""Service layer for Product catalog operations."""

from datetime import datetime, timezone
import secrets
import string
from typing import List, Optional
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import make_transient_to_detached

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
        category_id: Optional[int] = None,
        is_active: Optional[bool] = None,
        search_query: Optional[str] = None,
        low_stock: Optional[bool] = None,
        limit: int = 100,
        offset: int = 0,
    ) -> List[ProductResponse]:
        products = await self.repo.list_products(
            category_id=category_id,
            is_active=is_active,
            search_query=search_query,
            low_stock=low_stock,
            limit=limit,
            offset=offset,
        )
        return [ProductResponse.model_validate(p) for p in products]

    async def get_product(self, product_id: int) -> ProductResponse:
        product = await self.repo.get_by_id(product_id)
        if product is None:
            raise ResourceNotFoundException(f"Product with ID {product_id} not found")
        return ProductResponse.model_validate(product)

    async def create_product(
        self,
        data: ProductCreate,
        actor_reference: Optional[str] = None,
    ) -> ProductResponse:
        cat = None
        if data.category_id is not None:
            cat = await self.category_repo.get_by_id(data.category_id)
            if cat is None:
                raise ValidationException(f"Referenced category ID {data.category_id} does not exist")

        # Determine SKU: either client-provided or server-generated
        sku = data.sku
        if not sku:
            for _ in range(5):
                candidate_sku = generate_collision_resistant_sku()
                existing = await self.repo.get_by_sku_upper(candidate_sku, active_only=True)
                if existing is None:
                    sku = candidate_sku
                    break
            if not sku:
                raise ConflictException("Failed to generate a unique SKU; please supply one manually")
        else:
            # Check active SKU uniqueness
            existing = await self.repo.get_by_sku_upper(sku, active_only=True)
            if existing is not None:
                raise ConflictException(f"Product with SKU '{sku}' already exists")

        # Product is created with stock=0 in the base INSERT.
        # If data.stock > 0, stock is initialized through the trusted SECURITY DEFINER
        # function public.fn_mutate_product_stock to maintain strict ledger integrity.
        product = Product(
            name=data.name,
            sku=sku,
            category_id=data.category_id,
            cost_price=data.cost_price,
            sale_price=data.sale_price,
            stock=0,
            min_stock=data.min_stock,
            is_active=data.is_active,
            version=1,
        )
        if cat is not None:
            product.category = cat
        created = await self.repo.create(product)

        # Atomic initial stock recording via trusted database function (ADR-0004 Option B)
        if data.stock > 0:
            effective_actor = actor_reference or "system"
            new_stock = await self.stock_repo.mutate_stock(
                product_id=created.id,
                new_stock=data.stock,
                movement_type="INITIAL_STOCK",
                reason="Initial inventory on product creation",
                reference_id=str(created.id),
                actor_reference=effective_actor,
            )
            # Expire or refresh the product in the session so SQLAlchemy doesn't attempt to
            # flush its in-memory attributes or emit direct UPDATE statements, but re-reads
            # the committed database row with mutated stock and version.
            await self.session.refresh(created)

        return ProductResponse.model_validate(created)

    async def update_product(
        self,
        product_id: int,
        data: ProductUpdate,
        expected_version: Optional[int] = None,
    ) -> ProductResponse:
        product = await self.repo.get_by_id(product_id)
        if product is None:
            raise ResourceNotFoundException(f"Product with ID {product_id} not found")

        # Optimistic concurrency version check
        version_to_check = data.version if data.version is not None else expected_version
        if version_to_check is not None and product.version != version_to_check:
            raise ConflictException(
                f"Product version conflict: expected version {version_to_check}, but product is at version {product.version}"
            )

        # Category FK validation
        if data.category_id is not None:
            cat = await self.category_repo.get_by_id(data.category_id)
            if cat is None:
                raise ValidationException(f"Referenced category ID {data.category_id} does not exist")
            product.category_id = data.category_id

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

        # SKU update & validation
        target_sku = data.sku if data.sku is not None else product.sku
        if data.sku is not None and data.sku.strip().upper() != product.sku.strip().upper():
            existing = await self.repo.get_by_sku_upper(data.sku, active_only=True)
            if existing is not None and existing.id != product.id:
                raise ConflictException(f"Product with SKU '{data.sku}' already exists")
            product.sku = data.sku

        # Active status / Restoration check (AUD-08)
        if data.is_active is not None and data.is_active != product.is_active:
            if data.is_active is True:
                # Restoration: verify no other active product holds this SKU
                existing = await self.repo.get_by_sku_upper(target_sku, active_only=True)
                if existing is not None and existing.id != product.id:
                    raise ConflictException("Cannot restore product: SKU is already assigned to an active product")
            product.is_active = data.is_active

        # Increment version atomically on successful update
        product.version = product.version + 1

        updated = await self.repo.update(product)
        return ProductResponse.model_validate(updated)
