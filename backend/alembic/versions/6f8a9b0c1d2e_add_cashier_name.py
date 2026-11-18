"""add_cashier_name

Revision ID: 6f8a9b0c1d2e
Revises: 5d7e8f9a0b1c
Create Date: 2026-11-18 09:00:00.000000

Adds:
- name VARCHAR(100) NOT NULL DEFAULT '' to cashiers table.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '6f8a9b0c1d2e'
down_revision: Union[str, None] = '5d7e8f9a0b1c'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE public.cashiers
        ADD COLUMN IF NOT EXISTS name VARCHAR(100) NOT NULL DEFAULT '';
        """
    )


def downgrade() -> None:
    op.execute(
        """
        ALTER TABLE public.cashiers
        DROP COLUMN IF EXISTS name;
        """
    )
