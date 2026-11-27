"""Service layer for atomic itemized checkout and sales history (Milestone 5)."""

from collections import defaultdict
from datetime import datetime, timezone
from decimal import Decimal
import hashlib
import json
from typing import Any, List, Optional, Tuple
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.exceptions import ConflictException, ResourceNotFoundException, ValidationException
from app.models.cashier import Cashier
from app.models.product import Product
from app.models.sale import Sale, SaleItem
from app.repositories.product_repo import ProductRepository
from app.repositories.sale_repo import SaleRepository
from app.repositories.stock_movement_repo import StockMovementRepository
from app.repositories.cash_session_repo import CashSessionRepository
from app.services.idempotency_service import IdempotencyService
from app.schemas.checkout import (
    CartItemRequest,
    CheckoutRequest,
    PaginatedSalesResponse,
    SaleDetailResponse,
    SaleItemResponse,
    SaleResponse,
)

MAX_NUMERIC_12_2 = Decimal("9999999999.99")
MIN_NUMERIC_12_2 = Decimal("-9999999999.99")


def _canonicalize_payload(request: CheckoutRequest) -> str:
    """Deterministic payload canonicalization for SHA-256 idempotency hashing (AUD-01).

    Sort order: product_id ASC NULLS LAST -> item_name ASC -> unit_sale_price ASC ->
                unit_cost_price ASC NULLS LAST -> quantity ASC -> is_custom ASC -> cost_unknown ASC
    """
    normalized_items = []
    for it in request.items:
        # H-6: For catalog items (is_custom = FALSE), normalize client-supplied unit_cost_price to null
        if not it.is_custom:
            cost_str = None
        else:
            cost_str = f"{it.unit_cost_price:.2f}" if it.unit_cost_price is not None else None

        norm_it = {
            "cost_unknown": it.cost_unknown,
            "is_custom": it.is_custom,
            "item_name": it.item_name.strip(),
            "product_id": it.product_id,
            "quantity": f"{Decimal(str(it.quantity)):.3f}",
            "unit_cost_price": cost_str,
            "unit_sale_price": f"{it.unit_sale_price:.2f}",
        }
        normalized_items.append(norm_it)

    # Sort deterministically
    def _sort_key(item):
        pid = item["product_id"] if item["product_id"] is not None else 999999999
        cost = item["unit_cost_price"] if item["unit_cost_price"] is not None else "999999999.99"
        return (
            pid,
            item["item_name"],
            item["unit_sale_price"],
            cost,
            item["quantity"],
            item["is_custom"],
            item["cost_unknown"],
        )

    normalized_items.sort(key=_sort_key)

    canonical_obj = {
        "items": normalized_items,
        "payment_method": request.payment_method.strip().lower(),
    }
    return json.dumps(canonical_obj, sort_keys=True, separators=(",", ":"))


def compute_payload_hash(request: CheckoutRequest) -> str:
    """Compute SHA-256 hash of canonicalized checkout payload."""
    canonical_str = _canonicalize_payload(request)
    return hashlib.sha256(canonical_str.encode("utf-8")).hexdigest()


class CheckoutService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.sale_repo = SaleRepository(session)
        self.product_repo = ProductRepository(session)
        self.stock_repo = StockMovementRepository(session)
        self.cash_session_repo = CashSessionRepository(session)

    async def execute_checkout(
        self,
        request: CheckoutRequest,
        cashier: Cashier,
        response: Optional[Any] = None,
    ) -> SaleResponse:
        """Atomically execute itemized checkout with ADR-0004 stock deduction and idempotency."""
        # 1. Validate client idempotency_key length <= 64
        if len(request.idempotency_key) > 64:
            raise ValidationException("idempotency_key length must not exceed 64 characters")

        # 2. Acquire transaction-level advisory lock pg_advisory_xact_lock(104, key_hash) (SC-08)
        idempotency_service = IdempotencyService(self.session)
        await idempotency_service.acquire_lock(request.idempotency_key, shop_id=cashier.shop_id)

        payload_hash = compute_payload_hash(request)

        # 3. Idempotency check: query database for existing sale by exact string idempotency_key in current shop
        existing_sale = await self.sale_repo.get_by_idempotency_key(cashier.shop_id, request.idempotency_key)
        if existing_sale is not None:
            if existing_sale.payload_hash == payload_hash:
                # Idempotent replay: return existing sale without re-deducting stock
                if response is not None:
                    response.status_code = 200
                return SaleResponse.model_validate(existing_sale)
            else:
                raise ConflictException("Idempotency key reuse violation: payload does not match original transaction")

        # 4. Extract and lock catalog products in strict ascending numeric order (LOCK-01) within shop
        catalog_items = [it for it in request.items if not it.is_custom]
        distinct_pids = sorted(list(set(it.product_id for it in catalog_items if it.product_id is not None)))

        locked_products = {}
        if distinct_pids:
            stmt = (
                select(Product)
                .options(selectinload(Product.category), selectinload(Product.parent))
                .where(Product.id.in_(distinct_pids), Product.shop_id == cashier.shop_id)
                .order_by(Product.id.asc())
                .with_for_update()
            )
            res = await self.session.execute(stmt)
            locked_products = {p.id: p for p in res.scalars().all()}

            # Check for missing or cross-shop products
            for pid in distinct_pids:
                if pid not in locked_products:
                    raise ResourceNotFoundException(f"Catalog product with ID {pid} not found")

        # 3. Check archival status, variant rules, and aggregate stock availability
        requested_stock_by_pid = defaultdict(Decimal)
        for it in catalog_items:
            product = locked_products[it.product_id]
            if product.has_variants:
                raise ValidationException("Parent product cannot be sold directly; choose a pack size/variant")
            if not product.is_active:
                raise ConflictException(f"Product '{product.name}' is archived and cannot be sold")
            if product.parent_id and product.parent and not product.parent.is_active:
                raise ConflictException(f"Product '{product.name}' is archived and cannot be sold")
            requested_stock_by_pid[it.product_id] += it.quantity

        for pid, total_requested in requested_stock_by_pid.items():
            product = locked_products[pid]
            if total_requested > product.stock:
                raise ConflictException(
                    f"Insufficient stock for product '{product.name}': requested {total_requested}, available {product.stock}"
                )

        # 4. Perform authoritative server-side financial calculations (AUD-10, MATH-01)
        total_amount = Decimal("0.00")
        total_cost = Decimal("0.00")
        has_unknown_costs = False
        sale_items_to_create = []

        for it in request.items:
            qty = it.quantity

            if not it.is_custom:
                product = locked_products[it.product_id]
                # Security Enforcement: Authoritative server-side pricing (AUD-SEC-01).
                # Reject client price tampering for catalog products when cashier attempts unauthorized price reduction.
                cashier_role = getattr(cashier, "role", "cashier")
                if product.sale_price > Decimal("0.00") and it.unit_sale_price != product.sale_price:
                    if cashier_role == "cashier":
                        raise ValidationException(
                            f"Price tampering detected for '{product.name}': client price ({it.unit_sale_price}) does not match catalog sale price ({product.sale_price})"
                        )
                unit_sale = product.sale_price if (product.sale_price > Decimal("0.00") and cashier_role == "cashier") else it.unit_sale_price
                line_total = round(Decimal(str(qty)) * unit_sale, 2)

                if line_total > MAX_NUMERIC_12_2 or line_total < MIN_NUMERIC_12_2:
                    raise ValidationException("Calculated total exceeds maximum supported monetary storage limit")

                sku_snapshot = product.sku
                category_name = product.category.name if product.category else None
                # Server is strictly authoritative for catalog costs (client cost is ignored)
                unit_cost = product.cost_price
                cost_unknown = False
                line_cost = round(Decimal(str(qty)) * unit_cost, 2)
                line_profit = line_total - line_cost
                product_desc_snap = product.description
                variant_name_snap = product.variant_name
            else:
                unit_sale = it.unit_sale_price
                if unit_sale <= Decimal("0.00"):
                    raise ValidationException("Custom item unit sale price must be strictly greater than 0.00")
                line_total = round(Decimal(str(qty)) * unit_sale, 2)

                if line_total > MAX_NUMERIC_12_2 or line_total < MIN_NUMERIC_12_2:
                    raise ValidationException("Calculated total exceeds maximum supported monetary storage limit")

                sku_snapshot = None
                category_name = None
                product_desc_snap = None
                variant_name_snap = None
                if it.cost_unknown:
                    cost_unknown = True
                    unit_cost = None
                    line_cost = None
                    line_profit = None
                    has_unknown_costs = True
                else:
                    cost_unknown = False
                    unit_cost = it.unit_cost_price if it.unit_cost_price is not None else Decimal("0.00")
                    line_cost = round(Decimal(str(qty)) * unit_cost, 2)
                    line_profit = line_total - line_cost

            total_amount += line_total
            if not cost_unknown and total_cost is not None:
                total_cost += line_cost

            sale_item = SaleItem(
                shop_id=cashier.shop_id,
                product_id=it.product_id,
                item_name=it.item_name,
                sku_snapshot=sku_snapshot,
                category_name_snapshot=category_name,
                quantity=qty,
                unit_sale_price_snapshot=unit_sale,
                unit_cost_price_snapshot=unit_cost,
                cost_unknown=cost_unknown,
                line_total=line_total,
                line_cost=line_cost,
                line_gross_profit=line_profit,
                is_custom=it.is_custom,
                bill_description=it.bill_description,
                product_description_snapshot=product_desc_snap,
                variant_name_snapshot=variant_name_snap,
            )
            sale_items_to_create.append(sale_item)

        if total_amount > MAX_NUMERIC_12_2:
            raise ValidationException("Calculated total exceeds maximum supported monetary storage limit")

        if has_unknown_costs:
            total_cost_final = None
            gross_profit_final = None
        else:
            total_cost_final = total_cost
            gross_profit_final = total_amount - total_cost

        # Calculate items count safely for both integer and fractional items
        all_int_qty = all(it.quantity == int(it.quantity) for it in request.items)
        if all_int_qty:
            calc_items_count = int(sum(it.quantity for it in request.items))
        else:
            calc_items_count = len(request.items)

        # 5. Client assertion consistency validation (zero tolerance)
        if request.total_amount is not None:
            if request.total_amount != total_amount:
                raise ValidationException(
                    f"Financial assertion mismatch: client total ({request.total_amount}) does not match server-calculated sum ({total_amount})"
                )
        if request.items_count is not None:
            if request.items_count != calc_items_count and request.items_count != len(request.items):
                raise ValidationException(
                    f"Financial assertion mismatch: client items count ({request.items_count}) does not match server-calculated count ({calc_items_count})"
                )

        # Cash tender financial validation: reject insufficient tender and change mismatch
        effective_cash_received = request.cash_received
        effective_change_due = request.change_due
        if request.cash_received is not None:
            if request.cash_received < total_amount:
                raise ValidationException(
                    f"Insufficient cash tendered: cash received ({request.cash_received}) is less than total payable ({total_amount})"
                )
            expected_change = request.cash_received - total_amount
            if request.change_due is not None and request.change_due != expected_change:
                raise ValidationException(
                    f"Financial assertion mismatch: change due ({request.change_due}) does not equal cash received minus total payable ({expected_change})"
                )
            if effective_change_due is None:
                effective_change_due = expected_change

        total_items_count = calc_items_count

        # 6. Generate non-truncating sale number (SEQ-01)
        sale_number = await self.sale_repo.next_sale_number()
        cashier_actor = f"cashier:{cashier.username}"

        # Resolve active cash session if not explicitly provided
        effective_cash_session_id = request.cash_session_id
        if effective_cash_session_id is None:
            active_session = await self.cash_session_repo.get_open_session(shop_id=cashier.shop_id)
            if active_session:
                effective_cash_session_id = active_session.id

        # 7. Create master sale record
        sale = Sale(
            shop_id=cashier.shop_id,
            sale_number=sale_number,
            total_amount=total_amount,
            items_count=total_items_count,
            total_cost=total_cost_final,
            gross_profit=gross_profit_final,
            has_unknown_costs=has_unknown_costs,
            payment_method="cash",
            status="completed",
            idempotency_key=request.idempotency_key,
            payload_hash=payload_hash,
            cashier_id=cashier.id,
            cashier_reference=cashier_actor,
            cash_received=effective_cash_received,
            change_due=effective_change_due,
            cash_session_id=effective_cash_session_id,
        )
        sale.items.extend(sale_items_to_create)
        created_sale = await self.sale_repo.create(sale)

        # 8. Deduct stock through ADR-0004 trusted function public.fn_mutate_product_stock
        for pid, deducted_qty in requested_stock_by_pid.items():
            product = locked_products[pid]
            new_stock = product.stock - deducted_qty
            await self.stock_repo.mutate_stock(
                product_id=pid,
                shop_id=cashier.shop_id,
                new_stock=new_stock,
                movement_type="SALE_DEDUCTION",
                reason=f"Sale {sale_number}",
                reference_id=sale_number,
                actor_reference=cashier_actor,
            )
            await self.session.refresh(product)

        return SaleResponse.model_validate(created_sale)

    async def list_sales(
        self,
        shop_id: int,
        limit: int = 100,
        offset: int = 0,
        start_date: Optional[datetime] = None,
        end_date: Optional[datetime] = None,
        sale_number: Optional[str] = None,
    ) -> List[SaleResponse]:
        """List historical sales ordered newest first for current shop with optional date-range or sale number filtering."""
        sales = await self.sale_repo.list_sales(
            shop_id=shop_id,
            limit=limit,
            offset=offset,
            start_date=start_date,
            end_date=end_date,
            sale_number=sale_number,
        )
        return [SaleResponse.model_validate(s) for s in sales]

    async def paginate_sales(
        self,
        shop_id: int,
        page: int = 1,
        page_size: int = 50,
        start_date: Optional[datetime] = None,
        end_date: Optional[datetime] = None,
        sale_number: Optional[str] = None,
    ) -> PaginatedSalesResponse:
        offset = max(0, (page - 1) * page_size)
        total = await self.sale_repo.count_sales(
            shop_id=shop_id,
            start_date=start_date,
            end_date=end_date,
            sale_number=sale_number,
        )
        sales = await self.sale_repo.list_sales(
            shop_id=shop_id,
            limit=page_size,
            offset=offset,
            start_date=start_date,
            end_date=end_date,
            sale_number=sale_number,
        )
        total_pages = max(1, (total + page_size - 1) // page_size) if total > 0 else 1
        return PaginatedSalesResponse(
            items=[SaleResponse.model_validate(s) for s in sales],
            total=total,
            page=page,
            page_size=page_size,
            total_pages=total_pages,
        )

    async def get_sale(self, shop_id: int, sale_id: int) -> SaleDetailResponse:
        """Retrieve detailed sale transaction with itemized line snapshots within current shop."""
        sale = await self.sale_repo.get_by_id(shop_id=shop_id, sale_id=sale_id)
        if sale is None:
            raise ResourceNotFoundException(f"Sale with ID {sale_id} not found")
        resp = SaleDetailResponse.model_validate(sale)
        if hasattr(sale, "shop") and sale.shop:
            resp.shop_name = sale.shop.name
        return resp
