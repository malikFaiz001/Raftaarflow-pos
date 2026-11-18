"""tenant_integrity_and_stock_hardening

Revision ID: 8c1d2e3f4a5b
Revises: 7a8b9c0d1e2f
Create Date: 2026-11-18 12:00:00.000000

This migration:
1. Adds unique constraints on (shop_id, id) for categories, products, and sales to support composite foreign keys.
2. Adds shop_id to sale_items and stock_movements with FK to shops(id) ON DELETE RESTRICT.
3. Adds composite foreign keys:
   - fk_products_category_shop: products(shop_id, category_id) -> categories(shop_id, id)
   - fk_sale_items_sale_shop: sale_items(shop_id, sale_id) -> sales(shop_id, id) ON DELETE CASCADE
   - fk_sale_items_product_shop: sale_items(shop_id, product_id) -> products(shop_id, id)
   - fk_stock_movements_product_shop: stock_movements(shop_id, product_id) -> products(shop_id, id)
4. Hardens ADR-0004 public.fn_mutate_product_stock() to enforce shop tenancy:
   - Validates caller shop against transaction session setting (app.current_shop_id)
   - Locks products with WHERE id = p_product_id AND shop_id = p_shop_id
   - Records shop_id in public.stock_movements
   - Provides overloaded 6-parameter compatibility signature
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '8c1d2e3f4a5b'
down_revision: Union[str, None] = '7a8b9c0d1e2f'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. Composite unique constraints on parent tables
    op.create_unique_constraint('uq_categories_shop_id_id', 'categories', ['shop_id', 'id'])
    op.create_unique_constraint('uq_products_shop_id_id', 'products', ['shop_id', 'id'])
    op.create_unique_constraint('uq_sales_shop_id_id', 'sales', ['shop_id', 'id'])

    # 2. Composite FK: products(shop_id, category_id) -> categories(shop_id, id)
    op.create_foreign_key(
        'fk_products_category_shop',
        'products',
        'categories',
        ['shop_id', 'category_id'],
        ['shop_id', 'id'],
        ondelete='RESTRICT',
    )

    # 3. Add shop_id to sale_items
    op.add_column('sale_items', sa.Column('shop_id', sa.BigInteger(), nullable=True))
    op.execute("ALTER TABLE public.sale_items DISABLE TRIGGER trg_sale_items_immutable;")
    try:
        op.execute("""
            UPDATE sale_items si
            SET shop_id = s.shop_id
            FROM sales s
            WHERE si.sale_id = s.id AND si.shop_id IS NULL;
        """)
    finally:
        op.execute("ALTER TABLE public.sale_items ENABLE TRIGGER trg_sale_items_immutable;")
    op.alter_column('sale_items', 'shop_id', nullable=False)
    op.create_foreign_key('fk_sale_items_shop', 'sale_items', 'shops', ['shop_id'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key(
        'fk_sale_items_sale_shop',
        'sale_items',
        'sales',
        ['shop_id', 'sale_id'],
        ['shop_id', 'id'],
        ondelete='RESTRICT',
    )
    op.create_foreign_key(
        'fk_sale_items_product_shop',
        'sale_items',
        'products',
        ['shop_id', 'product_id'],
        ['shop_id', 'id'],
        ondelete='RESTRICT',
    )
    op.create_index('idx_sale_items_shop', 'sale_items', ['shop_id'])

    # 4. Add shop_id to stock_movements
    op.add_column('stock_movements', sa.Column('shop_id', sa.BigInteger(), nullable=True))
    op.execute("ALTER TABLE public.stock_movements DISABLE TRIGGER trg_stock_movements_immutable;")
    try:
        op.execute("""
            UPDATE stock_movements sm
            SET shop_id = p.shop_id
            FROM products p
            WHERE sm.product_id = p.id AND sm.shop_id IS NULL;
        """)
    finally:
        op.execute("ALTER TABLE public.stock_movements ENABLE TRIGGER trg_stock_movements_immutable;")
    op.alter_column('stock_movements', 'shop_id', nullable=False)
    op.create_foreign_key('fk_stock_movements_shop', 'stock_movements', 'shops', ['shop_id'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key(
        'fk_stock_movements_product_shop',
        'stock_movements',
        'products',
        ['shop_id', 'product_id'],
        ['shop_id', 'id'],
        ondelete='RESTRICT',
    )
    op.create_index('idx_stock_movements_shop', 'stock_movements', ['shop_id'])

    # 5. Harden ADR-0004 function with tenant isolation
    # Drop existing 6-argument function
    op.execute("DROP FUNCTION IF EXISTS public.fn_mutate_product_stock(INT, INT, VARCHAR, VARCHAR, VARCHAR, VARCHAR)")

    # Create primary 7-argument tenant-aware function
    op.execute("""
    CREATE OR REPLACE FUNCTION public.fn_mutate_product_stock(
        p_product_id INT,
        p_shop_id BIGINT,
        p_new_stock INT,
        p_movement_type VARCHAR(32),
        p_reason VARCHAR(255),
        p_reference_id VARCHAR(64) DEFAULT NULL,
        p_actor VARCHAR(100) DEFAULT NULL
    ) RETURNS INT AS $$
    DECLARE
        v_session_shop_str TEXT;
        v_session_shop_id BIGINT;
        v_effective_shop_id BIGINT;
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

        -- Check transaction-scoped session variable set by backend application
        v_session_shop_str := pg_catalog.current_setting('app.current_shop_id', true);
        IF v_session_shop_str IS NOT NULL AND pg_catalog.btrim(v_session_shop_str) <> '' THEN
            v_session_shop_id := v_session_shop_str::BIGINT;
        END IF;

        -- Authorization verification: caller parameter cannot forge a different shop than session
        IF v_session_shop_id IS NOT NULL THEN
            IF p_shop_id IS NOT NULL AND p_shop_id <> v_session_shop_id THEN
                RAISE EXCEPTION 'Cross-shop mutation prohibited: caller shop % does not match session shop %',
                    p_shop_id, v_session_shop_id USING ERRCODE = '42501';
            END IF;
            v_effective_shop_id := v_session_shop_id;
        ELSE
            v_effective_shop_id := p_shop_id;
        END IF;

        IF v_effective_shop_id IS NULL THEN
            RAISE EXCEPTION 'Shop context is required for stock mutation' USING ERRCODE = '22004';
        END IF;

        -- Lock target product row strictly within authorized shop
        SELECT stock, name, sku INTO v_current_stock, v_name, v_sku
        FROM public.products
        WHERE id = p_product_id AND shop_id = v_effective_shop_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Product with ID % not found in shop %', p_product_id, v_effective_shop_id USING ERRCODE = 'P0002';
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
                USING ERRCODE = '23514';
        END IF;

        -- Atomically update product stock, version, and updated_at
        UPDATE public.products
        SET stock = p_new_stock,
            version = version + 1,
            updated_at = pg_catalog.now()
        WHERE id = p_product_id AND shop_id = v_effective_shop_id;

        -- Atomically insert ledger audit record with explicit shop_id
        INSERT INTO public.stock_movements (
            shop_id,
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
            v_effective_shop_id,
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

    # Create 6-parameter compatibility overload for legacy/test callers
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
        v_session_shop_str TEXT;
        v_shop_id BIGINT;
    BEGIN
        v_session_shop_str := pg_catalog.current_setting('app.current_shop_id', true);
        IF v_session_shop_str IS NOT NULL AND pg_catalog.btrim(v_session_shop_str) <> '' THEN
            v_shop_id := v_session_shop_str::BIGINT;
        ELSE
            SELECT shop_id INTO v_shop_id FROM public.products WHERE id = p_product_id;
            IF NOT FOUND OR v_shop_id IS NULL THEN
                RAISE EXCEPTION 'Product with ID % not found', p_product_id USING ERRCODE = 'P0002';
            END IF;
        END IF;
        RETURN public.fn_mutate_product_stock(
            p_product_id,
            v_shop_id,
            p_new_stock,
            p_movement_type,
            p_reason,
            p_reference_id,
            p_actor
        );
    END;
    $$ LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog;
    """)

    op.execute("ALTER FUNCTION public.fn_mutate_product_stock(INT, BIGINT, INT, VARCHAR, VARCHAR, VARCHAR, VARCHAR) OWNER TO lumapos_admin")
    op.execute("ALTER FUNCTION public.fn_mutate_product_stock(INT, INT, VARCHAR, VARCHAR, VARCHAR, VARCHAR) OWNER TO lumapos_admin")
    op.execute("REVOKE ALL ON FUNCTION public.fn_mutate_product_stock(INT, BIGINT, INT, VARCHAR, VARCHAR, VARCHAR, VARCHAR) FROM PUBLIC")
    op.execute("REVOKE ALL ON FUNCTION public.fn_mutate_product_stock(INT, INT, VARCHAR, VARCHAR, VARCHAR, VARCHAR) FROM PUBLIC")
    op.execute("GRANT EXECUTE ON FUNCTION public.fn_mutate_product_stock(INT, BIGINT, INT, VARCHAR, VARCHAR, VARCHAR, VARCHAR) TO lumapos_app")
    op.execute("GRANT EXECUTE ON FUNCTION public.fn_mutate_product_stock(INT, INT, VARCHAR, VARCHAR, VARCHAR, VARCHAR) TO lumapos_app")


def downgrade() -> None:
    op.execute("DROP FUNCTION IF EXISTS public.fn_mutate_product_stock(INT, BIGINT, INT, VARCHAR, VARCHAR, VARCHAR, VARCHAR)")
    op.execute("DROP FUNCTION IF EXISTS public.fn_mutate_product_stock(INT, INT, VARCHAR, VARCHAR, VARCHAR, VARCHAR)")

    # Recreate original 6-parameter function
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
        SELECT stock, name, sku INTO v_current_stock, v_name, v_sku
        FROM public.products
        WHERE id = p_product_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Product with ID % not found', p_product_id USING ERRCODE = 'P0002';
        END IF;

        v_delta := p_new_stock - v_current_stock;
        IF v_delta = 0 THEN
            RETURN v_current_stock;
        END IF;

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
                USING ERRCODE = '23514';
        END IF;

        UPDATE public.products
        SET stock = p_new_stock,
            version = version + 1,
            updated_at = pg_catalog.now()
        WHERE id = p_product_id;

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

    op.execute("ALTER FUNCTION public.fn_mutate_product_stock(INT, INT, VARCHAR, VARCHAR, VARCHAR, VARCHAR) OWNER TO lumapos_admin")
    op.execute("REVOKE ALL ON FUNCTION public.fn_mutate_product_stock(INT, INT, VARCHAR, VARCHAR, VARCHAR, VARCHAR) FROM PUBLIC")
    op.execute("GRANT EXECUTE ON FUNCTION public.fn_mutate_product_stock(INT, INT, VARCHAR, VARCHAR, VARCHAR, VARCHAR) TO lumapos_app")

    op.drop_constraint('fk_stock_movements_product_shop', 'stock_movements', type_='foreignkey')
    op.drop_constraint('fk_stock_movements_shop', 'stock_movements', type_='foreignkey')
    op.drop_index('idx_stock_movements_shop', table_name='stock_movements')
    op.drop_column('stock_movements', 'shop_id')

    op.drop_constraint('fk_sale_items_product_shop', 'sale_items', type_='foreignkey')
    op.drop_constraint('fk_sale_items_sale_shop', 'sale_items', type_='foreignkey')
    op.drop_constraint('fk_sale_items_shop', 'sale_items', type_='foreignkey')
    op.drop_index('idx_sale_items_shop', table_name='sale_items')
    op.drop_column('sale_items', 'shop_id')

    op.drop_constraint('fk_products_category_shop', 'products', type_='foreignkey')
    op.drop_constraint('uq_sales_shop_id_id', 'sales', type_='unique')
    op.drop_constraint('uq_products_shop_id_id', 'products', type_='unique')
    op.drop_constraint('uq_categories_shop_id_id', 'categories', type_='unique')
