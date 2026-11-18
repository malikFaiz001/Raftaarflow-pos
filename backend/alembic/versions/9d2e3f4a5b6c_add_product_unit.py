"""add_product_unit

Revision ID: 9d2e3f4a5b6c
Revises: 8c1d2e3f4a5b
Create Date: 2026-11-18 20:50:00.000000

This migration:
1. Adds 'unit' column to 'products' table with DEFAULT 'Piece' NOT NULL.
2. Grants UPDATE (unit) privilege on products to lumapos_app.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '9d2e3f4a5b6c'
down_revision: Union[str, None] = '8c1d2e3f4a5b'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        'products',
        sa.Column('unit', sa.String(length=50), nullable=False, server_default='Piece'),
    )
    # Grant column-level UPDATE on 'unit' to runtime application role
    op.execute("GRANT UPDATE (unit) ON public.products TO lumapos_app")


def downgrade() -> None:
    op.drop_column('products', 'unit')
