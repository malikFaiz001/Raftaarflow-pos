"""master_grocery_pos_and_financial_integrity

Revision ID: a1b2c3d4e5f6
Revises: 9d2e3f4a5b6c
Create Date: 2026-11-20 16:00:00.000000

This migration implements:
1. Decimal precision NUMERIC(12, 3) for fractional weight/volume loose goods:
   - products.stock, products.min_stock
   - stock_movements.quantity_delta, stock_movements.previous_stock, stock_movements.new_stock
   - sale_items.quantity
2. Updates ADR-0004 public.fn_mutate_product_stock to NUMERIC(12, 3) parameters & returns,
   and adds RETURN_RESTOCK movement type validation.
3. Adds receiving_records table for stock purchasing & atomic weighted-average cost tracking.
4. Adds sale_returns & sale_return_items tables for non-destructive return and refund ledger.
5. Adds cash_sessions & cash_movements tables for single-drawer daily cash closing.
6. Adds audit_logs table for action tracking.
7. Adds cash_received, change_due, cash_session_id to sales table.
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = 'a1b2c3d4e5f6'
down_revision: Union[str, None] = '9d2e3f4a5b6c'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # -------------------------------------------------------------
    # 1. Decimal precision conversion for fractional goods
    # -------------------------------------------------------------
    op.execute("ALTER TABLE public.products ALTER COLUMN stock TYPE NUMERIC(12, 3) USING stock::NUMERIC(12, 3);")
    op.execute("ALTER TABLE public.products ALTER COLUMN min_stock TYPE NUMERIC(12, 3) USING min_stock::NUMERIC(12, 3);")
    op.execute("ALTER TABLE public.products ALTER COLUMN stock SET DEFAULT 0.000;")
    op.execute("ALTER TABLE public.products ALTER COLUMN min_stock SET DEFAULT 5.000;")

    # Disable immutability triggers if any exist on stock_movements / sale_items
    op.execute("ALTER TABLE public.stock_movements ALTER COLUMN quantity_delta TYPE NUMERIC(12, 3) USING quantity_delta::NUMERIC(12, 3);")
    op.execute("ALTER TABLE public.stock_movements ALTER COLUMN previous_stock TYPE NUMERIC(12, 3) USING previous_stock::NUMERIC(12, 3);")
    op.execute("ALTER TABLE public.stock_movements ALTER COLUMN new_stock TYPE NUMERIC(12, 3) USING new_stock::NUMERIC(12, 3);")

    op.execute("ALTER TABLE public.sale_items ALTER COLUMN quantity TYPE NUMERIC(12, 3) USING quantity::NUMERIC(12, 3);")

    # Update stock_movements direction check constraint to include RETURN_RESTOCK
    op.execute("ALTER TABLE public.stock_movements DROP CONSTRAINT IF EXISTS ck_stock_movements_direction;")
    op.execute("""
        ALTER TABLE public.stock_movements ADD CONSTRAINT ck_stock_movements_direction CHECK (
            (movement_type = 'INITIAL_STOCK' AND quantity_delta >= 0 AND previous_stock = 0)
            OR (movement_type = 'RECEIVING_STOCK' AND quantity_delta > 0)
            OR (movement_type = 'COUNT_CORRECTION' AND quantity_delta != 0)
            OR (movement_type = 'DAMAGE_OR_LOSS' AND quantity_delta < 0)
            OR (movement_type = 'SALE_DEDUCTION' AND quantity_delta < 0)
            OR (movement_type = 'RETURN_RESTOCK' AND quantity_delta > 0)
        );
    """)

    # -------------------------------------------------------------
    # 2. Update ADR-0004 fn_mutate_product_stock stored functions
    # -------------------------------------------------------------
    # Drop ambiguous signatures so each arity (7-arg and 6-arg) has exactly one unique signature
    op.execute("DROP FUNCTION IF EXISTS public.fn_mutate_product_stock(INT, BIGINT, INT, VARCHAR, VARCHAR, VARCHAR, VARCHAR);")
    op.execute("DROP FUNCTION IF EXISTS public.fn_mutate_product_stock(INT, NUMERIC, VARCHAR, VARCHAR, VARCHAR, VARCHAR);")

    # Create 7-argument NUMERIC(12, 3) function (the canonical stock mutation engine)
    op.execute("""
    CREATE OR REPLACE FUNCTION public.fn_mutate_product_stock(
        p_product_id INT,
        p_shop_id BIGINT,
        p_new_stock NUMERIC(12, 3),
        p_movement_type VARCHAR(32),
        p_reason VARCHAR(255),
        p_reference_id VARCHAR(64) DEFAULT NULL,
        p_actor VARCHAR(100) DEFAULT NULL
    ) RETURNS NUMERIC(12, 3) AS $$
    DECLARE
        v_session_shop_str TEXT;
        v_session_shop_id BIGINT;
        v_effective_shop_id BIGINT;
        v_current_stock NUMERIC(12, 3);
        v_delta NUMERIC(12, 3);
        v_name VARCHAR(255);
        v_sku VARCHAR(100);
        v_valid_direction BOOLEAN := FALSE;
    BEGIN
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

        v_session_shop_str := pg_catalog.current_setting('app.current_shop_id', true);
        IF v_session_shop_str IS NOT NULL AND pg_catalog.btrim(v_session_shop_str) <> '' THEN
            v_session_shop_id := v_session_shop_str::BIGINT;
        END IF;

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

        SELECT stock, name, sku INTO v_current_stock, v_name, v_sku
        FROM public.products
        WHERE id = p_product_id AND shop_id = v_effective_shop_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Product with ID % not found in shop %', p_product_id, v_effective_shop_id USING ERRCODE = 'P0002';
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
        ELSIF p_movement_type = 'RETURN_RESTOCK' AND v_delta > 0 THEN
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
        WHERE id = p_product_id AND shop_id = v_effective_shop_id;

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

    # Create 6-argument INT overload for backwards compatibility and test suites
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
        v_shop_id BIGINT;
        v_session_shop_str TEXT;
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
            p_new_stock::NUMERIC(12, 3),
            p_movement_type,
            p_reason,
            p_reference_id,
            p_actor
        )::INT;
    END;
    $$ LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog;
    """)

    # Function ownership and execute privileges
    op.execute("ALTER FUNCTION public.fn_mutate_product_stock(INT, BIGINT, NUMERIC, VARCHAR, VARCHAR, VARCHAR, VARCHAR) OWNER TO lumapos_admin;")
    op.execute("REVOKE ALL ON FUNCTION public.fn_mutate_product_stock(INT, BIGINT, NUMERIC, VARCHAR, VARCHAR, VARCHAR, VARCHAR) FROM PUBLIC;")
    op.execute("GRANT EXECUTE ON FUNCTION public.fn_mutate_product_stock(INT, BIGINT, NUMERIC, VARCHAR, VARCHAR, VARCHAR, VARCHAR) TO lumapos_app;")

    op.execute("ALTER FUNCTION public.fn_mutate_product_stock(INT, INT, VARCHAR, VARCHAR, VARCHAR, VARCHAR) OWNER TO lumapos_admin;")
    op.execute("REVOKE ALL ON FUNCTION public.fn_mutate_product_stock(INT, INT, VARCHAR, VARCHAR, VARCHAR, VARCHAR) FROM PUBLIC;")
    op.execute("GRANT EXECUTE ON FUNCTION public.fn_mutate_product_stock(INT, INT, VARCHAR, VARCHAR, VARCHAR, VARCHAR) TO lumapos_app;")

    # -------------------------------------------------------------
    # 3. receiving_records table (REC-01..05)
    # -------------------------------------------------------------
    op.create_table(
        'receiving_records',
        sa.Column('id', sa.BigInteger(), sa.Identity(always=True), primary_key=True),
        sa.Column('shop_id', sa.BigInteger(), sa.ForeignKey('shops.id', ondelete='RESTRICT'), nullable=False),
        sa.Column('product_id', sa.Integer(), nullable=False),
        sa.Column('quantity', sa.Numeric(12, 3), nullable=False),
        sa.Column('unit_cost', sa.Numeric(12, 2), nullable=False),
        sa.Column('total_cost', sa.Numeric(12, 2), nullable=False),
        sa.Column('supplier_name', sa.String(255), nullable=True),
        sa.Column('invoice_reference', sa.String(100), nullable=True),
        sa.Column('notes', sa.String(500), nullable=True),
        sa.Column('idempotency_key', sa.String(64), nullable=True, unique=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint('quantity > 0', name='ck_receiving_quantity_positive'),
        sa.CheckConstraint('unit_cost >= 0', name='ck_receiving_unit_cost_non_negative'),
        sa.CheckConstraint('total_cost >= 0', name='ck_receiving_total_cost_non_negative'),
        sa.ForeignKeyConstraint(
            ['shop_id', 'product_id'],
            ['products.shop_id', 'products.id'],
            name='fk_receiving_records_product_shop',
            ondelete='RESTRICT',
        ),
    )
    op.create_index('idx_receiving_records_shop', 'receiving_records', ['shop_id'])
    op.create_index('idx_receiving_records_product', 'receiving_records', ['product_id', sa.text('created_at DESC')])
    op.create_index('idx_receiving_records_created_at', 'receiving_records', [sa.text('created_at DESC')])

    # -------------------------------------------------------------
    # 4. cash_sessions and cash_movements tables (CASH-01..06)
    # -------------------------------------------------------------
    op.create_table(
        'cash_sessions',
        sa.Column('id', sa.BigInteger(), sa.Identity(always=True), primary_key=True),
        sa.Column('shop_id', sa.BigInteger(), sa.ForeignKey('shops.id', ondelete='RESTRICT'), nullable=False),
        sa.Column('cashier_id', sa.BigInteger(), sa.ForeignKey('cashiers.id', ondelete='RESTRICT'), nullable=False),
        sa.Column('session_number', sa.String(64), nullable=False, unique=True),
        sa.Column('status', sa.String(20), nullable=False, server_default='open'),
        sa.Column('opened_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('closed_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('opening_float', sa.Numeric(12, 2), nullable=False, server_default='0.00'),
        sa.Column('closing_counted_cash', sa.Numeric(12, 2), nullable=True),
        sa.Column('expected_closing_cash', sa.Numeric(12, 2), nullable=True),
        sa.Column('closing_difference', sa.Numeric(12, 2), nullable=True),
        sa.Column('notes', sa.String(500), nullable=True),
        sa.CheckConstraint("status IN ('open', 'closed')", name='ck_cash_sessions_status'),
        sa.CheckConstraint('opening_float >= 0', name='ck_cash_sessions_float_non_negative'),
        sa.UniqueConstraint('shop_id', 'id', name='uq_cash_sessions_shop_id_id'),
    )
    op.create_index(
        'uq_cash_sessions_single_open_per_shop',
        'cash_sessions',
        ['shop_id'],
        unique=True,
        postgresql_where=sa.text("status = 'open'"),
    )
    op.create_index('idx_cash_sessions_shop', 'cash_sessions', ['shop_id'])
    op.create_index('idx_cash_sessions_created_at', 'cash_sessions', [sa.text('opened_at DESC')])

    op.create_table(
        'cash_movements',
        sa.Column('id', sa.BigInteger(), sa.Identity(always=True), primary_key=True),
        sa.Column('shop_id', sa.BigInteger(), sa.ForeignKey('shops.id', ondelete='RESTRICT'), nullable=False),
        sa.Column('session_id', sa.BigInteger(), nullable=False),
        sa.Column('cashier_id', sa.BigInteger(), sa.ForeignKey('cashiers.id', ondelete='RESTRICT'), nullable=False),
        sa.Column('movement_type', sa.String(32), nullable=False),
        sa.Column('amount', sa.Numeric(12, 2), nullable=False),
        sa.Column('reason', sa.String(255), nullable=False),
        sa.Column('reference_id', sa.String(64), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("movement_type IN ('PAY_IN', 'PAY_OUT', 'SALE_CASH', 'REFUND_CASH')", name='ck_cash_movements_type'),
        sa.CheckConstraint('amount > 0', name='ck_cash_movements_amount_positive'),
        sa.ForeignKeyConstraint(
            ['shop_id', 'session_id'],
            ['cash_sessions.shop_id', 'cash_sessions.id'],
            name='fk_cash_movements_session_shop',
            ondelete='RESTRICT',
        ),
    )
    op.create_index('idx_cash_movements_shop', 'cash_movements', ['shop_id'])
    op.create_index('idx_cash_movements_session', 'cash_movements', ['session_id'])

    # Add composite unique constraint on sale_items(shop_id, id) for composite FK reference
    op.create_unique_constraint('uq_sale_items_shop_id_id', 'sale_items', ['shop_id', 'id'])

    # -------------------------------------------------------------
    # 5. sale_returns and sale_return_items tables (SALES-03..06)
    # -------------------------------------------------------------
    op.create_table(
        'sale_returns',
        sa.Column('id', sa.BigInteger(), sa.Identity(always=True), primary_key=True),
        sa.Column('shop_id', sa.BigInteger(), sa.ForeignKey('shops.id', ondelete='RESTRICT'), nullable=False),
        sa.Column('sale_id', sa.BigInteger(), nullable=False),
        sa.Column('return_number', sa.String(64), nullable=False, unique=True),
        sa.Column('refund_total', sa.Numeric(12, 2), nullable=False),
        sa.Column('reason', sa.String(255), nullable=True),
        sa.Column('idempotency_key', sa.String(64), nullable=False, unique=True),
        sa.Column('cashier_id', sa.BigInteger(), sa.ForeignKey('cashiers.id', ondelete='RESTRICT'), nullable=True),
        sa.Column('cash_session_id', sa.BigInteger(), sa.ForeignKey('cash_sessions.id', ondelete='RESTRICT'), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint('refund_total >= 0', name='ck_sale_returns_refund_total_non_negative'),
        sa.UniqueConstraint('shop_id', 'id', name='uq_sale_returns_shop_id_id'),
        sa.ForeignKeyConstraint(
            ['shop_id', 'sale_id'],
            ['sales.shop_id', 'sales.id'],
            name='fk_sale_returns_sale_shop',
            ondelete='RESTRICT',
        ),
    )
    op.create_index('idx_sale_returns_shop', 'sale_returns', ['shop_id'])
    op.create_index('idx_sale_returns_sale', 'sale_returns', ['sale_id'])
    op.create_index('idx_sale_returns_created_at', 'sale_returns', [sa.text('created_at DESC')])

    op.create_table(
        'sale_return_items',
        sa.Column('id', sa.BigInteger(), sa.Identity(always=True), primary_key=True),
        sa.Column('shop_id', sa.BigInteger(), sa.ForeignKey('shops.id', ondelete='RESTRICT'), nullable=False),
        sa.Column('return_id', sa.BigInteger(), nullable=False),
        sa.Column('sale_item_id', sa.BigInteger(), nullable=False),
        sa.Column('product_id', sa.Integer(), nullable=True),
        sa.Column('quantity', sa.Numeric(12, 3), nullable=False),
        sa.Column('unit_refund_price', sa.Numeric(12, 2), nullable=False),
        sa.Column('line_refund_total', sa.Numeric(12, 2), nullable=False),
        sa.Column('restock', sa.Boolean(), nullable=False, server_default='true'),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint('quantity > 0', name='ck_sale_return_items_qty_positive'),
        sa.CheckConstraint('unit_refund_price >= 0', name='ck_sale_return_items_unit_price_non_negative'),
        sa.CheckConstraint('line_refund_total >= 0', name='ck_sale_return_items_line_total_non_negative'),
        sa.ForeignKeyConstraint(
            ['shop_id', 'return_id'],
            ['sale_returns.shop_id', 'sale_returns.id'],
            name='fk_sale_return_items_return_shop',
            ondelete='RESTRICT',
        ),
        sa.ForeignKeyConstraint(
            ['shop_id', 'sale_item_id'],
            ['sale_items.shop_id', 'sale_items.id'],
            name='fk_sale_return_items_item_shop',
            ondelete='RESTRICT',
        ),
    )
    op.create_index('idx_sale_return_items_shop', 'sale_return_items', ['shop_id'])
    op.create_index('idx_sale_return_items_return', 'sale_return_items', ['return_id'])

    # -------------------------------------------------------------
    # 6. audit_logs table (AUD-01..02)
    # -------------------------------------------------------------
    op.create_table(
        'audit_logs',
        sa.Column('id', sa.BigInteger(), sa.Identity(always=True), primary_key=True),
        sa.Column('shop_id', sa.BigInteger(), sa.ForeignKey('shops.id', ondelete='RESTRICT'), nullable=False),
        sa.Column('cashier_id', sa.BigInteger(), sa.ForeignKey('cashiers.id', ondelete='RESTRICT'), nullable=True),
        sa.Column('action', sa.String(64), nullable=False),
        sa.Column('entity_type', sa.String(64), nullable=False),
        sa.Column('entity_id', sa.String(64), nullable=True),
        sa.Column('details', sa.String(1000), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index('idx_audit_logs_shop', 'audit_logs', ['shop_id'])
    op.create_index('idx_audit_logs_created_at', 'audit_logs', [sa.text('created_at DESC')])

    # -------------------------------------------------------------
    # 7. Add cash_received, change_due, cash_session_id to sales
    # -------------------------------------------------------------
    op.add_column('sales', sa.Column('cash_received', sa.Numeric(12, 2), nullable=True))
    op.add_column('sales', sa.Column('change_due', sa.Numeric(12, 2), nullable=True))
    op.add_column('sales', sa.Column('cash_session_id', sa.BigInteger(), sa.ForeignKey('cash_sessions.id', ondelete='RESTRICT'), nullable=True))

    # Grant permissions to runtime application role
    op.execute("GRANT SELECT, INSERT, UPDATE, DELETE ON public.receiving_records TO lumapos_app;")
    op.execute("GRANT SELECT, INSERT, UPDATE ON public.cash_sessions TO lumapos_app;")
    op.execute("GRANT SELECT, INSERT, UPDATE ON public.cash_movements TO lumapos_app;")
    op.execute("GRANT SELECT, INSERT, UPDATE ON public.sale_returns TO lumapos_app;")
    op.execute("GRANT SELECT, INSERT, UPDATE ON public.sale_return_items TO lumapos_app;")
    op.execute("GRANT SELECT, INSERT ON public.audit_logs TO lumapos_app;")
    op.execute("GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO lumapos_app;")


def downgrade() -> None:
    op.drop_column('sales', 'cash_session_id')
    op.drop_column('sales', 'change_due')
    op.drop_column('sales', 'cash_received')
    op.drop_table('audit_logs')
    op.drop_table('sale_return_items')
    op.drop_table('sale_returns')
    op.drop_table('cash_movements')
    op.drop_table('cash_sessions')
    op.drop_table('receiving_records')
    op.drop_constraint('uq_sale_items_shop_id_id', 'sale_items', type_='unique')
