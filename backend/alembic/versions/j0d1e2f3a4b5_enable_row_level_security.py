"""Enable and force PostgreSQL Row Level Security (RLS) across all tenant tables.

Revision ID: j0d1e2f3a4b5
Revises: i9c0d1e2f3a4
Create Date: 2026-11-27 16:40:00.000000
"""

from typing import Sequence, Union
from alembic import op
from sqlalchemy.sql import text

revision: str = 'j0d1e2f3a4b5'
down_revision: Union[str, None] = 'i9c0d1e2f3a4'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TENANT_TABLES = [
    "products",
    "categories",
    "sales",
    "sale_items",
    "receiving_records",
    "stock_movements",
    "cash_sessions",
    "cash_movements",
    "sale_returns",
    "sale_return_items",
    "audit_logs",
]


def upgrade() -> None:
    # 0. Helper function to safely read app.current_shop_id without casting errors
    op.execute(text("""
        CREATE OR REPLACE FUNCTION public.current_shop_id() RETURNS BIGINT AS $$
        BEGIN
            RETURN NULLIF(pg_catalog.current_setting('app.current_shop_id', true), '')::BIGINT;
        EXCEPTION WHEN OTHERS THEN
            RETURN NULL;
        END;
        $$ LANGUAGE plpgsql STABLE;
    """))
    op.execute(text("GRANT EXECUTE ON FUNCTION public.current_shop_id() TO lumapos_app;"))
    op.execute(text("GRANT EXECUTE ON FUNCTION public.current_shop_id() TO lumapos_admin;"))

    # 1. Enable & Force RLS on pure tenant data tables
    for tbl in [t for t in TENANT_TABLES if t != "audit_logs"]:
        op.execute(text(f"ALTER TABLE public.{tbl} ENABLE ROW LEVEL SECURITY;"))
        op.execute(text(f"ALTER TABLE public.{tbl} FORCE ROW LEVEL SECURITY;"))
        op.execute(text(f"DROP POLICY IF EXISTS tenant_isolation_policy ON public.{tbl};"))
        op.execute(text(f"DROP POLICY IF EXISTS admin_bypass_policy ON public.{tbl};"))

        # lumapos_app: isolated by app.current_shop_id session variable
        op.execute(text(
            f"CREATE POLICY tenant_isolation_policy ON public.{tbl} "
            f"FOR ALL TO lumapos_app "
            f"USING (shop_id = public.current_shop_id()) "
            f"WITH CHECK (shop_id = public.current_shop_id());"
        ))

        # lumapos_admin: admin bypass for migrations and administrative tasks
        op.execute(text(
            f"CREATE POLICY admin_bypass_policy ON public.{tbl} "
            f"FOR ALL TO lumapos_admin "
            f"USING (true) "
            f"WITH CHECK (true);"
        ))

    # 1b. audit_logs: append-only with pre-auth insertion allowed, reads strictly isolated
    op.execute(text("ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;"))
    op.execute(text("ALTER TABLE public.audit_logs FORCE ROW LEVEL SECURITY;"))
    op.execute(text("DROP POLICY IF EXISTS audit_logs_tenant_isolation_policy ON public.audit_logs;"))
    op.execute(text("DROP POLICY IF EXISTS audit_logs_insert_policy ON public.audit_logs;"))
    op.execute(text("DROP POLICY IF EXISTS admin_bypass_policy ON public.audit_logs;"))

    op.execute(text(
        "CREATE POLICY audit_logs_tenant_isolation_policy ON public.audit_logs "
        "FOR SELECT TO lumapos_app "
        "USING (shop_id = public.current_shop_id());"
    ))
    op.execute(text(
        "CREATE POLICY audit_logs_insert_policy ON public.audit_logs "
        "FOR INSERT TO lumapos_app "
        "WITH CHECK (public.current_shop_id() IS NULL OR shop_id = public.current_shop_id());"
    ))
    op.execute(text(
        "CREATE POLICY admin_bypass_policy ON public.audit_logs "
        "FOR ALL TO lumapos_admin "
        "USING (true) "
        "WITH CHECK (true);"
    ))

    # 2. cashiers table: allow lookup when unauthenticated (login/registration), but restrict to tenant when app.current_shop_id is set
    op.execute(text("ALTER TABLE public.cashiers ENABLE ROW LEVEL SECURITY;"))
    op.execute(text("ALTER TABLE public.cashiers FORCE ROW LEVEL SECURITY;"))
    op.execute(text("DROP POLICY IF EXISTS cashier_tenant_isolation_policy ON public.cashiers;"))
    op.execute(text("DROP POLICY IF EXISTS admin_bypass_policy ON public.cashiers;"))

    op.execute(text(
        "CREATE POLICY cashier_tenant_isolation_policy ON public.cashiers "
        "FOR ALL TO lumapos_app "
        "USING (public.current_shop_id() IS NULL OR shop_id = public.current_shop_id()) "
        "WITH CHECK (public.current_shop_id() IS NULL OR shop_id = public.current_shop_id());"
    ))
    op.execute(text(
        "CREATE POLICY admin_bypass_policy ON public.cashiers "
        "FOR ALL TO lumapos_admin "
        "USING (true) "
        "WITH CHECK (true);"
    ))


def downgrade() -> None:
    op.execute(text("DROP POLICY IF EXISTS cashier_tenant_isolation_policy ON public.cashiers;"))
    op.execute(text("DROP POLICY IF EXISTS admin_bypass_policy ON public.cashiers;"))
    op.execute(text("ALTER TABLE public.cashiers NO FORCE ROW LEVEL SECURITY;"))
    op.execute(text("ALTER TABLE public.cashiers DISABLE ROW LEVEL SECURITY;"))

    for tbl in TENANT_TABLES:
        op.execute(text(f"DROP POLICY IF EXISTS tenant_isolation_policy ON public.{tbl};"))
        op.execute(text(f"DROP POLICY IF EXISTS admin_bypass_policy ON public.{tbl};"))
        op.execute(text(f"ALTER TABLE public.{tbl} NO FORCE ROW LEVEL SECURITY;"))
        op.execute(text(f"ALTER TABLE public.{tbl} DISABLE ROW LEVEL SECURITY;"))

    op.execute(text("DROP FUNCTION IF EXISTS public.current_shop_id();"))
