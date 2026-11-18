"""m3_stock_movements_ledger

Revision ID: 2b38c4e5f6a1
Revises: 1a29d3c8a77a
Create Date: 2026-11-17 09:35:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '2b38c4e5f6a1'
down_revision: Union[str, None] = '1a29d3c8a77a'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'stock_movements',
        sa.Column('id', sa.BigInteger(), server_default=sa.text('GENERATED ALWAYS AS IDENTITY'), autoincrement=True, nullable=False),
        sa.Column('product_id', sa.Integer(), nullable=False),
        sa.Column('product_name_snapshot', sa.String(length=255), nullable=False),
        sa.Column('sku_snapshot', sa.String(length=100), nullable=True),
        sa.Column('movement_type', sa.String(length=32), nullable=False),
        sa.Column('quantity_delta', sa.Integer(), nullable=False),
        sa.Column('previous_stock', sa.Integer(), nullable=False),
        sa.Column('new_stock', sa.Integer(), nullable=False),
        sa.Column('reason', sa.String(length=255), nullable=False),
        sa.Column('reference_id', sa.String(length=64), nullable=True),
        sa.Column('actor_reference', sa.String(length=100), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.CheckConstraint('previous_stock >= 0', name='ck_stock_movements_previous_stock_non_negative'),
        sa.CheckConstraint('new_stock >= 0', name='ck_stock_movements_new_stock_non_negative'),
        sa.CheckConstraint('quantity_delta = new_stock - previous_stock', name='ck_stock_movements_delta'),
        sa.CheckConstraint(
            "(movement_type = 'INITIAL_STOCK' AND quantity_delta >= 0 AND previous_stock = 0) "
            "OR (movement_type = 'RECEIVING_STOCK' AND quantity_delta > 0) "
            "OR (movement_type = 'COUNT_CORRECTION' AND quantity_delta != 0) "
            "OR (movement_type = 'DAMAGE_OR_LOSS' AND quantity_delta < 0) "
            "OR (movement_type = 'SALE_DEDUCTION' AND quantity_delta < 0)",
            name='ck_stock_movements_direction'
        ),
        sa.ForeignKeyConstraint(['product_id'], ['products.id'], ondelete='RESTRICT'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index('idx_stock_movements_product', 'stock_movements', ['product_id', sa.literal_column('created_at DESC')], unique=False)
    op.create_index('idx_stock_movements_created_at', 'stock_movements', [sa.literal_column('created_at DESC')], unique=False)

    # Immutability trigger function and trigger (SEC-01)
    op.execute("""
    CREATE OR REPLACE FUNCTION fn_prevent_stock_movements_mutation()
    RETURNS TRIGGER AS $$
    BEGIN
        RAISE EXCEPTION 'Stock movement records are strictly immutable. Modifications and deletions are prohibited.';
    END;
    $$ LANGUAGE plpgsql;
    """)

    op.execute("""
    CREATE TRIGGER trg_stock_movements_immutable
    BEFORE UPDATE OR DELETE ON stock_movements
    FOR EACH ROW EXECUTE FUNCTION fn_prevent_stock_movements_mutation();
    """)

    # Grant table permissions to runtime application role (lumapos_app)
    op.execute("GRANT SELECT, INSERT ON stock_movements TO lumapos_app")
    op.execute("REVOKE UPDATE, DELETE, TRUNCATE ON stock_movements FROM lumapos_app")


def downgrade() -> None:
    op.execute("DROP TRIGGER IF EXISTS trg_stock_movements_immutable ON stock_movements")
    op.execute("DROP FUNCTION IF EXISTS fn_prevent_stock_movements_mutation()")
    op.drop_index('idx_stock_movements_created_at', table_name='stock_movements')
    op.drop_index('idx_stock_movements_product', table_name='stock_movements')
    op.drop_table('stock_movements')
