"""Add content_unit to products table for quantity per unit measurement.

Revision ID: g7a8b9c0d1e2
Revises: f6a7b8c9d0e1
Create Date: 2026-11-24 20:00:00.000000
"""

from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


revision: str = 'g7a8b9c0d1e2'
down_revision: Union[str, None] = 'a7b8c9d0e1f2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Add nullable content_unit column (String 50) to products
    op.add_column('products', sa.Column('content_unit', sa.String(length=50), nullable=True))
    # Grant column-level UPDATE on 'content_unit' to runtime application role
    op.execute("GRANT UPDATE (content_unit) ON public.products TO lumapos_app")


def downgrade() -> None:
    op.drop_column('products', 'content_unit')
