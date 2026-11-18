"""m5_sales_and_checkout_ledger

Revision ID: 4b5d6e7f8a9b
Revises: 3a4c5e6f7b8a
Create Date: 2026-11-17 15:25:00.000000

Adds:
- sale_number_seq monotonic sequence for sale number generation.
- sales master financial ledger table with immutability triggers and constraints.
- sale_items historical snapshot table with immutability triggers and integrity constraints.
- Least-privilege grants to lumapos_app (SELECT, INSERT only; no UPDATE or DELETE).
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '4b5d6e7f8a9b'
down_revision: Union[str, None] = '3a4c5e6f7b8a'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. Create sale_number_seq monotonic sequence
    op.execute("CREATE SEQUENCE IF NOT EXISTS public.sale_number_seq START WITH 1 INCREMENT BY 1 NO CYCLE;")

    # 2. Create sales master table
    op.execute("""
    CREATE TABLE public.sales (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        sale_number VARCHAR(64) NOT NULL,
        total_amount NUMERIC(12, 2) NOT NULL CHECK (total_amount >= 0),
        items_count INT NOT NULL CHECK (items_count > 0),
        total_cost NUMERIC(12, 2) NULL CHECK (total_cost >= 0),
        gross_profit NUMERIC(12, 2) NULL,
        has_unknown_costs BOOLEAN NOT NULL DEFAULT FALSE,
        payment_method VARCHAR(32) NOT NULL DEFAULT 'cash',
        status VARCHAR(20) NOT NULL DEFAULT 'completed',
        idempotency_key VARCHAR(64) NOT NULL,
        payload_hash VARCHAR(64) NOT NULL,
        cashier_id BIGINT NULL REFERENCES public.cashiers(id) ON DELETE RESTRICT,
        cashier_reference VARCHAR(100) NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        voided_at TIMESTAMPTZ NULL,
        CONSTRAINT uq_sales_sale_number UNIQUE (sale_number),
        CONSTRAINT uq_sales_idempotency UNIQUE (idempotency_key),
        CONSTRAINT ck_sales_payment_method CHECK (payment_method IN ('cash')),
        CONSTRAINT ck_sales_status CHECK (status IN ('completed')),
        CONSTRAINT ck_sales_financial_consistency CHECK (
            (has_unknown_costs = FALSE AND total_cost IS NOT NULL AND gross_profit IS NOT NULL AND gross_profit = total_amount - total_cost)
            OR
            (has_unknown_costs = TRUE AND total_cost IS NULL AND gross_profit IS NULL)
        )
    );
    """)

    op.execute("CREATE INDEX idx_sales_created_at ON public.sales (created_at DESC);")
    op.execute("CREATE INDEX idx_sales_status ON public.sales (status);")
    op.execute("CREATE INDEX idx_sales_cashier ON public.sales (cashier_id);")

    # 3. Create sale_items table
    op.execute("""
    CREATE TABLE public.sale_items (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        sale_id BIGINT NOT NULL REFERENCES public.sales(id) ON DELETE RESTRICT,
        product_id INT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
        item_name VARCHAR(255) NOT NULL CHECK (TRIM(item_name) != ''),
        sku_snapshot VARCHAR(100) NULL,
        category_name_snapshot VARCHAR(100) NULL,
        quantity INT NOT NULL CHECK (quantity > 0),
        unit_sale_price_snapshot NUMERIC(12, 2) NOT NULL CHECK (unit_sale_price_snapshot >= 0),
        unit_cost_price_snapshot NUMERIC(12, 2) NULL CHECK (unit_cost_price_snapshot >= 0),
        cost_unknown BOOLEAN NOT NULL DEFAULT FALSE,
        line_total NUMERIC(12, 2) NOT NULL CHECK (line_total >= 0),
        line_cost NUMERIC(12, 2) NULL CHECK (line_cost >= 0),
        line_gross_profit NUMERIC(12, 2) NULL,
        is_custom BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT ck_sale_items_line_total CHECK (
            line_total = ROUND(quantity * unit_sale_price_snapshot, 2)
        ),
        CONSTRAINT ck_sale_items_cost_consistency CHECK (
            (cost_unknown = TRUE AND unit_cost_price_snapshot IS NULL AND line_cost IS NULL AND line_gross_profit IS NULL)
            OR
            (cost_unknown = FALSE AND unit_cost_price_snapshot IS NOT NULL AND line_cost IS NOT NULL AND line_gross_profit IS NOT NULL
             AND line_cost = ROUND(quantity * unit_cost_price_snapshot, 2)
             AND line_gross_profit = line_total - line_cost)
        ),
        CONSTRAINT ck_sale_items_custom_product CHECK (
            (is_custom = FALSE AND product_id IS NOT NULL)
            OR
            (is_custom = TRUE AND product_id IS NULL)
        ),
        CONSTRAINT ck_sale_items_catalog_cost CHECK (
            is_custom = TRUE OR cost_unknown = FALSE
        )
    );
    """)

    op.execute("CREATE INDEX idx_sale_items_sale ON public.sale_items (sale_id);")
    op.execute("CREATE INDEX idx_sale_items_product ON public.sale_items (product_id);")
    op.execute("CREATE INDEX idx_sale_items_category_snapshot ON public.sale_items (category_name_snapshot);")

    # 4. Immutability triggers
    op.execute("""
    CREATE OR REPLACE FUNCTION public.fn_prevent_sales_mutation()
    RETURNS TRIGGER AS $$
    BEGIN
        RAISE EXCEPTION 'Sales records are strictly immutable. Modifications and deletions are prohibited.';
    END;
    $$ LANGUAGE plpgsql;
    """)

    op.execute("""
    CREATE TRIGGER trg_sales_immutable
    BEFORE UPDATE OR DELETE ON public.sales
    FOR EACH ROW EXECUTE FUNCTION public.fn_prevent_sales_mutation();
    """)

    op.execute("""
    CREATE OR REPLACE FUNCTION public.fn_prevent_sale_items_mutation()
    RETURNS TRIGGER AS $$
    BEGIN
        RAISE EXCEPTION 'Modifications and deletions of sale line items are strictly prohibited.';
    END;
    $$ LANGUAGE plpgsql;
    """)

    op.execute("""
    CREATE TRIGGER trg_sale_items_immutable
    BEFORE UPDATE OR DELETE ON public.sale_items
    FOR EACH ROW EXECUTE FUNCTION public.fn_prevent_sale_items_mutation();
    """)

    # 5. Grants to lumapos_app
    op.execute("GRANT SELECT, INSERT ON public.sales TO lumapos_app;")
    op.execute("GRANT SELECT, INSERT ON public.sale_items TO lumapos_app;")
    op.execute("GRANT USAGE, SELECT ON SEQUENCE public.sales_id_seq TO lumapos_app;")
    op.execute("GRANT USAGE, SELECT ON SEQUENCE public.sale_items_id_seq TO lumapos_app;")
    op.execute("GRANT USAGE, SELECT ON SEQUENCE public.sale_number_seq TO lumapos_app;")


def downgrade() -> None:
    op.execute("DROP TRIGGER IF EXISTS trg_sale_items_immutable ON public.sale_items;")
    op.execute("DROP FUNCTION IF EXISTS public.fn_prevent_sale_items_mutation();")
    op.execute("DROP TRIGGER IF EXISTS trg_sales_immutable ON public.sales;")
    op.execute("DROP FUNCTION IF EXISTS public.fn_prevent_sales_mutation();")
    op.execute("DROP TABLE IF EXISTS public.sale_items CASCADE;")
    op.execute("DROP TABLE IF EXISTS public.sales CASCADE;")
    op.execute("DROP SEQUENCE IF EXISTS public.sale_number_seq;")
