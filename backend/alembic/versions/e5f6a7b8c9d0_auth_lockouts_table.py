"""Add login_attempts table for database-backed rate limiting and lockout (A2).

Revision ID: e5f6a7b8c9d0
Revises: d4e5f6a7b8c9
Create Date: 2026-11-22 10:00:00.000000
"""

from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa
from sqlalchemy.sql import text

# revision identifiers, used by Alembic.
revision: str = 'e5f6a7b8c9d0'
down_revision: Union[str, None] = 'd4e5f6a7b8c9'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. Create login_attempts table
    op.create_table(
        'login_attempts',
        sa.Column('id', sa.BigInteger(), sa.Identity(always=True), nullable=False),
        sa.Column('username', sa.String(length=50), nullable=False),
        sa.Column('client_ip', sa.String(length=45), nullable=False),
        sa.Column('failed_count', sa.Integer(), server_default='0', nullable=False),
        sa.Column('first_failed_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('last_failed_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('locked_until', sa.DateTime(timezone=True), nullable=True),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('username', 'client_ip', name='uq_login_attempts_user_ip'),
    )

    op.create_index(
        'idx_login_attempts_lookup',
        'login_attempts',
        ['username', 'client_ip'],
        unique=False,
    )

    # 2. Grant table and sequence permissions to application runtime role lumapos_app
    op.execute(text("GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.login_attempts TO lumapos_app;"))
    op.execute(text("GRANT USAGE, SELECT ON SEQUENCE public.login_attempts_id_seq TO lumapos_app;"))


def downgrade() -> None:
    op.execute(text("REVOKE ALL ON SEQUENCE public.login_attempts_id_seq FROM lumapos_app;"))
    op.execute(text("REVOKE ALL ON TABLE public.login_attempts FROM lumapos_app;"))
    op.drop_index('idx_login_attempts_lookup', table_name='login_attempts')
    op.drop_table('login_attempts')
