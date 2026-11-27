"""Scoped composite unique constraints for tenant-isolated idempotency keys.

Revision ID: i9c0d1e2f3a4
Revises: h8b9c0d1e2f3
Create Date: 2026-11-27 16:35:00.000000
"""

from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa
from sqlalchemy.sql import text

revision: str = 'i9c0d1e2f3a4'
down_revision: Union[str, None] = 'h8b9c0d1e2f3'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. sales: drop global unique constraint and add composite (shop_id, idempotency_key)
    op.execute(text("ALTER TABLE sales DROP CONSTRAINT IF EXISTS uq_sales_idempotency;"))
    op.execute(text("ALTER TABLE sales DROP CONSTRAINT IF EXISTS sales_idempotency_key_key;"))
    op.create_unique_constraint('uq_sales_shop_idempotency', 'sales', ['shop_id', 'idempotency_key'])

    # 2. receiving_records: drop global unique and add composite (shop_id, idempotency_key)
    op.execute(text("ALTER TABLE receiving_records DROP CONSTRAINT IF EXISTS receiving_records_idempotency_key_key;"))
    op.execute(text("ALTER TABLE receiving_records DROP CONSTRAINT IF EXISTS uq_receiving_records_idempotency_key;"))
    op.create_index(
        'uq_receiving_shop_idempotency',
        'receiving_records',
        ['shop_id', 'idempotency_key'],
        unique=True,
        postgresql_where=sa.text('idempotency_key IS NOT NULL'),
    )

    # 3. sale_returns: drop global unique and add composite (shop_id, idempotency_key)
    op.execute(text("ALTER TABLE sale_returns DROP CONSTRAINT IF EXISTS sale_returns_idempotency_key_key;"))
    op.execute(text("ALTER TABLE sale_returns DROP CONSTRAINT IF EXISTS uq_sale_returns_idempotency_key;"))
    op.create_unique_constraint('uq_sale_returns_shop_idempotency', 'sale_returns', ['shop_id', 'idempotency_key'])


def downgrade() -> None:
    op.drop_constraint('uq_sale_returns_shop_idempotency', 'sale_returns', type_='unique')
    op.create_unique_constraint('uq_sale_returns_idempotency_key', 'sale_returns', ['idempotency_key'])

    op.drop_index('uq_receiving_shop_idempotency', table_name='receiving_records')
    op.create_unique_constraint('uq_receiving_records_idempotency_key', 'receiving_records', ['idempotency_key'])

    op.drop_constraint('uq_sales_shop_idempotency', 'sales', type_='unique')
    op.create_unique_constraint('uq_sales_idempotency', 'sales', ['idempotency_key'])
