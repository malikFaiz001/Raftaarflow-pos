"""Add role column to cashiers and enable multi-staff per shop.

Revision ID: f6a7b8c9d0e1
Revises: e5f6a7b8c9d0
Create Date: 2026-11-24 10:00:00.000000
"""

from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa
from sqlalchemy.sql import text

# revision identifiers, used by Alembic.
revision: str = 'f6a7b8c9d0e1'
down_revision: Union[str, None] = 'e5f6a7b8c9d0'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. Add role column to cashiers with server default 'owner'
    op.add_column(
        'cashiers',
        sa.Column(
            'role',
            sa.String(length=20),
            server_default=sa.text("'owner'"),
            nullable=False,
        ),
    )

    # 2. Explicitly ensure all existing rows from pre-migration shops are owners
    op.execute(text("UPDATE cashiers SET role = 'owner';"))

    # 3. Add check constraint for valid roles: 'owner', 'manager', 'cashier'
    op.create_check_constraint(
        'chk_cashiers_role',
        'cashiers',
        "role IN ('owner', 'manager', 'cashier')",
    )

    # 4. Drop single-cashier unique constraint on shop_id to allow multiple staff per shop
    op.drop_index('uq_cashiers_shop_id', table_name='cashiers')

    # 5. Create non-unique indices for fast shop and role queries
    op.create_index(
        'idx_cashiers_shop_id',
        'cashiers',
        ['shop_id'],
        unique=False,
    )
    op.create_index(
        'idx_cashiers_shop_role',
        'cashiers',
        ['shop_id', 'role'],
        unique=False,
    )

    # 6. Grant permissions to application runtime role lumapos_app
    op.execute(text("GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.cashiers TO lumapos_app;"))


def downgrade() -> None:
    op.drop_index('idx_cashiers_shop_role', table_name='cashiers')
    op.drop_index('idx_cashiers_shop_id', table_name='cashiers')
    op.create_index(
        'uq_cashiers_shop_id',
        'cashiers',
        ['shop_id'],
        unique=True,
    )
    op.drop_constraint('chk_cashiers_role', 'cashiers', type_='check')
    op.drop_column('cashiers', 'role')
