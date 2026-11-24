"""Add idempotency_key to cash_movements (PROP-13).

Revision ID: a7b8c9d0e1f2
Revises: f6a7b8c9d0e1
Create Date: 2026-11-24 15:00:00.000000
"""

from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = 'a7b8c9d0e1f2'
down_revision: Union[str, None] = 'f6a7b8c9d0e1'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. Add idempotency_key column to cash_movements
    op.add_column(
        'cash_movements',
        sa.Column('idempotency_key', sa.String(length=64), nullable=True),
    )

    # 2. Add unique index scoped to shop_id for non-null idempotency keys
    op.create_index(
        'uq_cash_movements_shop_idempotency',
        'cash_movements',
        ['shop_id', 'idempotency_key'],
        unique=True,
        postgresql_where=sa.text("idempotency_key IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index('uq_cash_movements_shop_idempotency', table_name='cash_movements')
    op.drop_column('cash_movements', 'idempotency_key')
