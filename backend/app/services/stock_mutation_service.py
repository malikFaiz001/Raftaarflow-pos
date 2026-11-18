"""Service layer for inventory stock adjustments and audit ledger tracking."""

from typing import List, Optional
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ResourceNotFoundException, ValidationException
from app.repositories.product_repo import ProductRepository
from app.repositories.stock_movement_repo import StockMovementRepository
from app.schemas.stock import StockAdjustmentResponse, StockMovementResponse


class StockMutationService:
    """Service managing atomic stock mutations and inventory audit records."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.product_repo = ProductRepository(session)
        self.stock_repo = StockMovementRepository(session)

    async def adjust_stock(
        self,
        product_id: int,
        new_stock: int,
        reason: Optional[str] = None,
        actor_reference: Optional[str] = None,
    ) -> StockAdjustmentResponse:
        """Adjust a product's stock level via inventory stepper (AUD-07, STEP-01).

        Invariants:
        1. Row-level pessimistic locking via `SELECT ... FOR UPDATE` prevents lost updates.
        2. Zero-Delta Handling (STEP-01): If new_stock == current_stock, executes safe no-op,
           skipping updates and ledger insertion, returning HTTP 200 with "Stock unchanged".
        3. If delta != 0, enforces movement_type = 'COUNT_CORRECTION', applies default reason
           if omitted, and executes atomic update via trusted function fn_mutate_product_stock.
        """
        if new_stock < 0:
            raise ValidationException("Stock level cannot be negative")

        # Pessimistic row locking on target product
        product = await self.product_repo.get_by_id_for_update(product_id)
        if product is None:
            raise ResourceNotFoundException(f"Product with ID {product_id} not found")

        quantity_delta = new_stock - product.stock

        # Zero-Delta handling (STEP-01): strictly idempotent, no DML emitted
        if quantity_delta == 0:
            return StockAdjustmentResponse(
                id=product.id,
                stock=product.stock,
                message="Stock unchanged",
            )

        # Enforce movement taxonomy & default reason for inventory stepper (AUD-07)
        effective_reason = (
            reason.strip()
            if reason and reason.strip()
            else "Manual adjustment via inventory stepper"
        )

        # Channel mutation through trusted database function (ADR-0004 Option B)
        updated_stock = await self.stock_repo.mutate_stock(
            product_id=product.id,
            new_stock=new_stock,
            movement_type="COUNT_CORRECTION",
            reason=effective_reason,
            reference_id=None,
            actor_reference=actor_reference,
        )

        # Synchronize ORM instance with committed database state
        await self.session.refresh(product)

        return StockAdjustmentResponse(
            id=product.id,
            stock=updated_stock,
            message=None,
        )

    async def list_product_movements(
        self,
        product_id: int,
        limit: int = 100,
        offset: int = 0,
    ) -> List[StockMovementResponse]:
        """Retrieve audit ledger history of stock movements for a specific product."""
        product = await self.product_repo.get_by_id(product_id)
        if product is None:
            raise ResourceNotFoundException(f"Product with ID {product_id} not found")

        movements = await self.stock_repo.list_by_product_id(
            product_id=product_id,
            limit=limit,
            offset=offset,
        )
        return [StockMovementResponse.model_validate(m) for m in movements]
