"""adr0004_security_definer_stock_mutation

Revision ID: 0cfe7756495e
Revises: 2b38c4e5f6a1
Create Date: 2026-11-17 11:57:43.508794

ADR-0004 Option B:
- Create trusted PostgreSQL stored function public.fn_mutate_product_stock() with SECURITY DEFINER
- Owned by lumapos_admin
- Restricted search_path = pg_catalog
- Fully qualified table references: public.products, public.stock_movements
- Atomic lock (FOR UPDATE), validation, stock update, version increment, and movement ledger insertion
- Privilege hardening:
  * REVOKE table-level UPDATE on products from lumapos_app
  * GRANT column-level UPDATE on products (name, sku, category_id, cost_price, sale_price, min_stock, is_active, version, updated_at) to lumapos_app
  * REVOKE INSERT on stock_movements from lumapos_app
  * REVOKE ALL ON FUNCTION public.fn_mutate_product_stock FROM PUBLIC
  * GRANT EXECUTE ON FUNCTION public.fn_mutate_product_stock TO lumapos_app
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0cfe7756495e'
down_revision: Union[str, None] = '2b38c4e5f6a1'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. Create SECURITY DEFINER stock mutation function owned by lumapos_admin
    op.execute("""
    CREATE OR REPLACE FUNCTION public.fn_mutate_product_stock(
        p_product_id INT,
        p_new_stock INT,
        p_movement_type VARCHAR(32),
        p_reason VARCHAR(255),
        p_reference_id VARCHAR(64) DEFAULT NULL,
        p_actor VARCHAR(100) DEFAULT NULL
    ) RETURNS INT AS $$
    DECLARE
        v_current_stock INT;
        v_delta INT;
        v_name VARCHAR(255);
        v_sku VARCHAR(100);
        v_valid_direction BOOLEAN := FALSE;
    BEGIN
        -- Mandatory parameter sanity validation
        IF p_product_id IS NULL THEN
            RAISE EXCEPTION 'Product ID cannot be null' USING ERRCODE = '22004';
        END IF;

        IF p_new_stock IS NULL THEN
            RAISE EXCEPTION 'New stock cannot be null' USING ERRCODE = '22004';
        END IF;

        IF p_movement_type IS NULL OR pg_catalog.btrim(p_movement_type) = '' THEN
            RAISE EXCEPTION 'Movement type cannot be empty or null' USING ERRCODE = '22004';
        END IF;

        IF p_reason IS NULL OR pg_catalog.btrim(p_reason) = '' THEN
            RAISE EXCEPTION 'Movement reason cannot be empty or null' USING ERRCODE = '22004';
        END IF;

        IF p_new_stock < 0 THEN
            RAISE EXCEPTION 'Stock level cannot be negative: %', p_new_stock USING ERRCODE = '22003';
        END IF;

        -- Lock target product row exclusively
        SELECT stock, name, sku INTO v_current_stock, v_name, v_sku
        FROM public.products
        WHERE id = p_product_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Product with ID % not found', p_product_id USING ERRCODE = 'P0002';
        END IF;

        v_delta := p_new_stock - v_current_stock;

        -- Zero-delta handling: idempotent successful no-op, no movement row
        IF v_delta = 0 THEN
            RETURN v_current_stock;
        END IF;

        -- Validate movement type and direction invariants
        IF p_movement_type = 'INITIAL_STOCK' AND v_delta >= 0 AND v_current_stock = 0 THEN
            v_valid_direction := TRUE;
        ELSIF p_movement_type = 'RECEIVING_STOCK' AND v_delta > 0 THEN
            v_valid_direction := TRUE;
        ELSIF p_movement_type = 'COUNT_CORRECTION' AND v_delta <> 0 THEN
            v_valid_direction := TRUE;
        ELSIF p_movement_type = 'DAMAGE_OR_LOSS' AND v_delta < 0 THEN
            v_valid_direction := TRUE;
        ELSIF p_movement_type = 'SALE_DEDUCTION' AND v_delta < 0 THEN
            v_valid_direction := TRUE;
        END IF;

        IF NOT v_valid_direction THEN
            RAISE EXCEPTION 'Invalid stock movement type (%) or direction (delta=%, prev=%, new=%)',
                p_movement_type, v_delta, v_current_stock, p_new_stock
                USING ERRCODE = '23514'; -- check_violation
        END IF;

        -- Atomically update product stock, version, and updated_at
        UPDATE public.products
        SET stock = p_new_stock,
            version = version + 1,
            updated_at = pg_catalog.now()
        WHERE id = p_product_id;

        -- Atomically insert ledger audit record
        INSERT INTO public.stock_movements (
            product_id,
            product_name_snapshot,
            sku_snapshot,
            movement_type,
            quantity_delta,
            previous_stock,
            new_stock,
            reason,
            reference_id,
            actor_reference,
            created_at
        ) VALUES (
            p_product_id,
            v_name,
            v_sku,
            p_movement_type,
            v_delta,
            v_current_stock,
            p_new_stock,
            p_reason,
            p_reference_id,
            p_actor,
            pg_catalog.now()
        );

        RETURN p_new_stock;
    END;
    $$ LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog;
    """)

    # 2. Function ownership and execute privileges
    op.execute("ALTER FUNCTION public.fn_mutate_product_stock OWNER TO lumapos_admin")
    op.execute("REVOKE ALL ON FUNCTION public.fn_mutate_product_stock FROM PUBLIC")
    op.execute("GRANT EXECUTE ON FUNCTION public.fn_mutate_product_stock TO lumapos_app")

    # 3. Restrict runtime role (lumapos_app) permissions on products
    # Revoke table-level UPDATE to disallow direct UPDATE on products.stock
    op.execute("REVOKE UPDATE ON public.products FROM lumapos_app")
    # Grant column-level UPDATE on all non-stock mutable columns
    op.execute("""
    GRANT UPDATE (
        name,
        sku,
        category_id,
        cost_price,
        sale_price,
        min_stock,
        is_active,
        version,
        updated_at
    ) ON public.products TO lumapos_app
    """)

    # 4. Restrict runtime role (lumapos_app) permissions on stock_movements
    # Revoke direct INSERT so lumapos_app cannot insert fabricated ledger entries
    op.execute("REVOKE INSERT ON public.stock_movements FROM lumapos_app")


def downgrade() -> None:
    # 1. Restore previous permissions on stock_movements
    op.execute("GRANT INSERT ON public.stock_movements TO lumapos_app")

    # 2. Restore table-level UPDATE on products for lumapos_app
    op.execute("GRANT UPDATE ON public.products TO lumapos_app")

    # 3. Drop function
    op.execute("REVOKE EXECUTE ON FUNCTION public.fn_mutate_product_stock(INT, INT, VARCHAR, VARCHAR, VARCHAR, VARCHAR) FROM lumapos_app")
    op.execute("DROP FUNCTION IF EXISTS public.fn_mutate_product_stock(INT, INT, VARCHAR, VARCHAR, VARCHAR, VARCHAR)")
