"""first_run_registration

Adds first_run_markers tracking table for first-run cashier registration state.

This is a MINIMAL schema change. The migration introduces no business data,
no schema alterations to existing tables, and no permission model changes.

Migration impact:
    - A new table `public.first_run_markers` is created with a single row (id=1).
    - The `cashiers` table is NOT modified.
    - The `shop_settings` table is NOT modified.
    - No database indexes or constraints are added to existing tables.
    - No changes to `lumapos` application logic.

Use for:
    - Atomic first-run cashier registration.
    - Preventing two simultaneous first-account registration requests.
    - Eliminating reliance on a hardcoded "empty table" heuristic in the frontend.

Rollback:
    - Drops the `first_run_markers` table (with CASCADE) in downgrade().
    - No data loss for existing cashier accounts.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = '5d7e8f9a0b1c'
down_revision: Union[str, None] = '4b5d6e7f8a9b'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. Create first_run_markers table (singleton row, id=1)
    # Explicit primary key without SERIAL so no sequence object is created.
    op.execute(
        """
        CREATE TABLE public.first_run_markers (
            id INTEGER NOT NULL,
            is_complete BOOLEAN NOT NULL DEFAULT FALSE,
            CONSTRAINT pk_first_run_markers PRIMARY KEY (id)
        );
        """
    )

    # 2. Seed singleton row with is_complete = FALSE
    op.execute(
        """
        INSERT INTO public.first_run_markers (id, is_complete)
        VALUES (1, FALSE)
        ON CONFLICT (id) DO NOTHING;
        """
    )

    # 3. Grant minimal privileges to lumapos_app runtime role
    # Note: No sequence object is created since id is an explicit integer primary key.
    op.execute(
        "GRANT SELECT, INSERT, UPDATE ON public.first_run_markers TO lumapos_app;"
    )


def downgrade() -> None:
    # Remove the table (with CASCADE to avoid dependency issues)
    op.execute("DROP TABLE IF EXISTS public.first_run_markers CASCADE;")
