"""Add registration_attempts table for database-backed rate limiting.

Revision ID: h8b9c0d1e2f3
Revises: g7a8b9c0d1e2
Create Date: 2026-11-27 16:30:00.000000
"""

from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa
from sqlalchemy.sql import text

revision: str = 'h8b9c0d1e2f3'
down_revision: Union[str, None] = 'g7a8b9c0d1e2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'registration_attempts',
        sa.Column('id', sa.BigInteger(), sa.Identity(always=True), nullable=False),
        sa.Column('client_ip', sa.String(length=45), nullable=False),
        sa.Column('attempted_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.PrimaryKeyConstraint('id'),
    )

    op.create_index(
        'idx_registration_attempts_ip_time',
        'registration_attempts',
        ['client_ip', 'attempted_at'],
        unique=False,
    )

    op.execute(text("GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.registration_attempts TO lumapos_app;"))
    op.execute(text("GRANT USAGE, SELECT ON SEQUENCE public.registration_attempts_id_seq TO lumapos_app;"))


def downgrade() -> None:
    op.execute(text("REVOKE ALL ON SEQUENCE public.registration_attempts_id_seq FROM lumapos_app;"))
    op.execute(text("REVOKE ALL ON TABLE public.registration_attempts FROM lumapos_app;"))
    op.drop_index('idx_registration_attempts_ip_time', table_name='registration_attempts')
    op.drop_table('registration_attempts')
