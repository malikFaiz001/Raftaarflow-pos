"""Service managing stock receiving and weighted-average cost basis updating."""

from decimal import Decimal
from typing import List, Optional
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictException, ResourceNotFoundException, ValidationException
from app.models.receiving import ReceivingRecord
from app.repositories.product_repo import ProductRepository
from app.repositories.receiving_repo import ReceivingRepository
from app.repositories.stock_movement_repo import StockMovementRepository
from app.schemas.receiving import ReceivingCreate, ReceivingResponse


class ReceivingService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.receiving_repo = ReceivingRepository(session)
        self.product_repo = ProductRepository(session)
        self.stock_repo = StockMovementRepository(session)

    async def receive_stock(
        self,
        shop_id: int,
        data: ReceivingCreate,
        actor_reference: Optional[str] = None,
    ) -> ReceivingResponse:
        """Atomic stock receiving:
        1. Checks idempotency.
        2. Locks target product row.
        3. Updates weighted average cost:
           new_cost = ((current_stock * current_cost) + (received_qty * unit_cost)) / (current_stock + received_qty)
        4. Mutates stock via trusted ADR-0004 function (RECEIVING_STOCK).
        5. Writes receiving_records entry.
        """
        # Idempotency check
        if data.idempotency_key:
            existing = await self.receiving_repo.get_by_idempotency_key(shop_id=shop_id, key=data.idempotency_key)
            if existing:
                resp = ReceivingResponse.model_validate(existing)
                if existing.product:
                    resp.product_name = existing.product.name
                    resp.sku = existing.product.sku
                return resp

        # Lock product exclusively within shop
        product = await self.product_repo.get_by_id_for_update(shop_id=shop_id, product_id=data.product_id)
        if product is None:
            raise ResourceNotFoundException(f"Product with ID {data.product_id} not found in this shop")

        if product.has_variants:
            raise ValidationException("Parent product cannot receive stock directly; receive into variants instead.")

        if not product.is_active:
            raise ConflictException(f"Product '{product.name}' is archived. Please restore it before receiving stock.")

        current_stock = product.stock
        current_cost = product.cost_price
        received_qty = data.quantity
        unit_cost = data.unit_cost
        total_cost = round(received_qty * unit_cost, 2)

        # Weighted-average cost calculation
        total_new_stock = current_stock + received_qty
        if total_new_stock > 0 and unit_cost > 0:
            weighted_cost = ((current_stock * current_cost) + (received_qty * unit_cost)) / total_new_stock
            new_cost = round(weighted_cost, 2)
            product.cost_price = new_cost
        elif unit_cost > 0:
            product.cost_price = unit_cost

        # Mutate stock via ADR-0004 function
        reference_str = data.invoice_reference or f"rec_{data.product_id}"
        await self.stock_repo.mutate_stock(
            product_id=product.id,
            shop_id=shop_id,
            new_stock=total_new_stock,
            movement_type="RECEIVING_STOCK",
            reason=f"Received stock: {received_qty} @ Rs {unit_cost} from {data.supplier_name or 'Supplier'}",
            reference_id=reference_str,
            actor_reference=actor_reference,
        )

        # Create receiving record
        record = ReceivingRecord(
            shop_id=shop_id,
            product_id=product.id,
            quantity=received_qty,
            unit_cost=unit_cost,
            total_cost=total_cost,
            supplier_name=data.supplier_name,
            invoice_reference=data.invoice_reference,
            notes=data.notes,
            idempotency_key=data.idempotency_key,
        )
        created = await self.receiving_repo.create(record)
        await self.session.refresh(product)

        resp = ReceivingResponse.model_validate(created)
        resp.product_name = product.name
        resp.sku = product.sku
        return resp

    async def list_receiving(
        self,
        shop_id: int,
        product_id: Optional[int] = None,
        limit: int = 100,
        offset: int = 0,
    ) -> List[ReceivingResponse]:
        records = await self.receiving_repo.list_by_shop(
            shop_id=shop_id,
            product_id=product_id,
            limit=limit,
            offset=offset,
        )
        res = []
        for r in records:
            item = ReceivingResponse.model_validate(r)
            if r.product:
                item.product_name = r.product.name
                item.sku = r.product.sku
            res.append(item)
        return res
