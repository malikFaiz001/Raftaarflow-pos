"""Add independent numeric pack_quantity to products table.

Revision ID: c3d4e5f6a7b8
Revises: b2c3d4e5f6a7
Create Date: 2026-11-21 12:00:00.000000
"""

from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'c3d4e5f6a7b8'
down_revision: Union[str, None] = 'b2c3d4e5f6a7'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Add independent numeric pack_quantity column (positive numeric with 3 decimal precision)
    op.add_column('products', sa.Column('pack_quantity', sa.Numeric(12, 3), nullable=True))
    op.create_check_constraint(
        'ck_products_pack_quantity_positive',
        'products',
        'pack_quantity IS NULL OR pack_quantity > 0'
    )


def downgrade() -> None:
    op.drop_constraint('ck_products_pack_quantity_positive', 'products', type_='check')
    op.drop_column('products', 'pack_quantity')
