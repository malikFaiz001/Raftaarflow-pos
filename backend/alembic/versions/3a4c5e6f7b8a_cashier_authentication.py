"""cashier_authentication

Revision ID: 3a4c5e6f7b8a
Revises: 0cfe7756495e
Create Date: 2026-11-17 15:15:00.000000

Adds:
- cashiers table for individual cashier accounts (no elevated roles, identical permissions).
- revoked_tokens table for database-backed immediate token revocation upon logout.
- Grants least-privilege permissions to lumapos_app.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '3a4c5e6f7b8a'
down_revision: Union[str, None] = '0cfe7756495e'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. Create cashiers table
    op.execute("""
    CREATE TABLE public.cashiers (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        username VARCHAR(50) NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_login_at TIMESTAMPTZ NULL,
        CONSTRAINT uq_cashiers_username UNIQUE (username)
    );
    """)

    op.execute("""
    CREATE UNIQUE INDEX uq_cashiers_username_lower
    ON public.cashiers (LOWER(TRIM(username)));
    """)

    op.execute("""
    CREATE INDEX idx_cashiers_is_active
    ON public.cashiers (is_active);
    """)

    # 2. Create revoked_tokens table
    op.execute("""
    CREATE TABLE public.revoked_tokens (
        jti VARCHAR(64) PRIMARY KEY,
        cashier_id BIGINT NOT NULL REFERENCES public.cashiers(id) ON DELETE CASCADE,
        revoked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        expires_at TIMESTAMPTZ NOT NULL
    );
    """)

    op.execute("""
    CREATE INDEX idx_revoked_tokens_expires_at
    ON public.revoked_tokens (expires_at);
    """)

    op.execute("""
    CREATE INDEX idx_revoked_tokens_cashier
    ON public.revoked_tokens (cashier_id);
    """)

    # 3. Grant runtime role privileges to lumapos_app
    op.execute("GRANT SELECT, INSERT, UPDATE ON public.cashiers TO lumapos_app;")
    op.execute("GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO lumapos_app;")
    op.execute("GRANT SELECT, INSERT, DELETE ON public.revoked_tokens TO lumapos_app;")


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS public.revoked_tokens CASCADE;")
    op.execute("DROP TABLE IF EXISTS public.cashiers CASCADE;")
