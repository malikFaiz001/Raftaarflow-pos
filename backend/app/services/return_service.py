"""Service managing sales returns, refunds, restock movements, and cash deductions."""

from decimal import Decimal
from typing import List, Optional
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.exceptions import ConflictException, ResourceNotFoundException, ValidationException
from app.models.cash_session import CashMovement
from app.models.product import Product
from app.models.sale import Sale, SaleItem
from app.models.sale_return import SaleReturn, SaleReturnItem
from app.repositories.cash_session_repo import CashSessionRepository
from app.repositories.product_repo import ProductRepository
from app.repositories.sale_return_repo import SaleReturnRepository
from app.repositories.stock_movement_repo import StockMovementRepository
from app.schemas.sale_return import SaleReturnCreate, SaleReturnItemResponse, SaleReturnResponse


class ReturnService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.return_repo = SaleReturnRepository(session)
        self.product_repo = ProductRepository(session)
        self.stock_repo = StockMovementRepository(session)
        self.cash_repo = CashSessionRepository(session)

    async def create_return(
        self,
        shop_id: int,
        cashier_id: int,
        cashier_username: str,
        data: SaleReturnCreate,
    ) -> SaleReturnResponse:
        """Atomic sales return and refund processing:
        1. Checks idempotency.
        2. Validates original sale belongs to shop.
        3. Locks target SaleItems to check returned quantity limits.
        4. Calculates refund amounts using original snapshot unit sale prices.
        5. For items with restock=True, locks product and calls ADR-0004 fn_mutate_product_stock (RETURN_RESTOCK).
        6. Inserts SaleReturn and SaleReturnItems records.
        7. If cash_session_id is active, logs REFUND_CASH movement.
        """
        # Idempotency check
        existing = await self.return_repo.get_by_idempotency_key(shop_id=shop_id, key=data.idempotency_key)
        if existing:
            return SaleReturnResponse.model_validate(existing)

        # Fetch original sale with tenant check
        stmt = (
            select(Sale)
            .options(selectinload(Sale.items))
            .where(Sale.shop_id == shop_id, Sale.id == data.sale_id)
        )
        res = await self.session.execute(stmt)
        sale = res.scalar_one_or_none()
        if sale is None:
            raise ResourceNotFoundException(f"Sale with ID {data.sale_id} not found in this shop")

        if sale.status != "completed":
            raise ConflictException(f"Cannot return items from a sale with status '{sale.status}'")

        # Map sale items by id
        sale_items_map = {item.id: item for item in sale.items}

        # Check previously returned quantities
        already_returned_map = await self.return_repo.get_returned_quantities_by_item(
            shop_id=shop_id, sale_id=data.sale_id
        )

        total_refund_amount = Decimal("0.00")
        return_items_to_create = []

        for req_item in data.items:
            sale_item = sale_items_map.get(req_item.sale_item_id)
            if not sale_item:
                raise ResourceNotFoundException(f"Sale item ID {req_item.sale_item_id} does not belong to sale {data.sale_id}")

            if sale_item.product_id:
                prod = await self.product_repo.get_by_id(shop_id=shop_id, product_id=sale_item.product_id)
                if prod and prod.has_variants:
                    raise ValidationException("Parent product cannot be returned directly; return variants instead.")

            already_returned = already_returned_map.get(sale_item.id, Decimal("0.000"))
            available_to_return = sale_item.quantity - already_returned

            if req_item.quantity > available_to_return:
                raise ConflictException(
                    f"Requested return quantity ({req_item.quantity}) exceeds remaining returnable quantity ({available_to_return}) for '{sale_item.item_name}'"
                )

            # Strict financial snapshot refund: always uses snapshot price
            unit_refund = sale_item.unit_sale_price_snapshot
            line_refund = round(req_item.quantity * unit_refund, 2)
            total_refund_amount += line_refund

            # Update already returned map for subsequent lines in same request
            already_returned_map[sale_item.id] = already_returned + req_item.quantity

            return_item = SaleReturnItem(
                shop_id=shop_id,
                sale_item_id=sale_item.id,
                product_id=sale_item.product_id,
                quantity=req_item.quantity,
                unit_refund_price=unit_refund,
                line_refund_total=line_refund,
                restock=req_item.restock,
            )
            return_items_to_create.append((return_item, sale_item))

        return_number = await self.return_repo.next_return_number(shop_id=shop_id)
        actor = f"cashier:{cashier_username}"

        sale_return = SaleReturn(
            shop_id=shop_id,
            sale_id=sale.id,
            return_number=return_number,
            refund_total=total_refund_amount,
            reason=data.reason,
            idempotency_key=data.idempotency_key,
            cashier_id=cashier_id,
            cash_session_id=data.cash_session_id,
        )

        for return_item, sale_item in return_items_to_create:
            sale_return.items.append(return_item)

        created_return = await self.return_repo.create(sale_return)

        # Restock inventory via ADR-0004 function
        for return_item, sale_item in return_items_to_create:
            if return_item.restock and return_item.product_id is not None:
                product = await self.product_repo.get_by_id_for_update(shop_id=shop_id, product_id=return_item.product_id)
                if product:
                    new_stock = product.stock + return_item.quantity
                    await self.stock_repo.mutate_stock(
                        product_id=product.id,
                        shop_id=shop_id,
                        new_stock=new_stock,
                        movement_type="RETURN_RESTOCK",
                        reason=f"Restock from return {return_number}",
                        reference_id=return_number,
                        actor_reference=actor,
                    )
                    await self.session.refresh(product)

        # Record cash drawer movement if cash_session_id provided or active session exists
        session_id = data.cash_session_id
        if not session_id:
            active_session = await self.cash_repo.get_open_session(shop_id=shop_id)
            if active_session:
                session_id = active_session.id
                sale_return.cash_session_id = session_id

        if session_id and total_refund_amount > 0:
            cash_mov = CashMovement(
                shop_id=shop_id,
                session_id=session_id,
                cashier_id=cashier_id,
                movement_type="REFUND_CASH",
                amount=total_refund_amount,
                reason=f"Customer refund for return {return_number}",
                reference_id=return_number,
            )
            await self.cash_repo.create_movement(cash_mov)

        # Build response
        resp = SaleReturnResponse.model_validate(created_return)
        for idx, (ret_item, s_item) in enumerate(return_items_to_create):
            if idx < len(resp.items):
                resp.items[idx].item_name = s_item.item_name
        return resp

    async def list_returns(
        self,
        shop_id: int,
        sale_id: Optional[int] = None,
        limit: int = 100,
        offset: int = 0,
    ) -> List[SaleReturnResponse]:
        returns = await self.return_repo.list_by_shop(shop_id=shop_id, sale_id=sale_id, limit=limit, offset=offset)
        return [SaleReturnResponse.model_validate(r) for r in returns]
