"""m2_baseline_verification

Revision ID: faa3da9da0ac
Revises:
Create Date: 2026-11-17 10:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = 'faa3da9da0ac'
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

def upgrade() -> None:
    # M2 Baseline: Database ownership and schema privileges
    op.execute("ALTER DATABASE lumapos OWNER TO lumapos_admin")
    op.execute("REVOKE CREATE ON SCHEMA public FROM PUBLIC")
    op.execute("GRANT USAGE, CREATE ON SCHEMA public TO lumapos_admin")
    op.execute("GRANT USAGE ON SCHEMA public TO lumapos_app")
    op.execute("GRANT CONNECT ON DATABASE lumapos TO lumapos_app")
    op.execute("ALTER DEFAULT PRIVILEGES FOR ROLE lumapos_admin IN SCHEMA public GRANT SELECT, INSERT ON TABLES TO lumapos_app")
    op.execute("ALTER DEFAULT PRIVILEGES FOR ROLE lumapos_admin IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO lumapos_app")

def downgrade() -> None:
    op.execute("ALTER DEFAULT PRIVILEGES FOR ROLE lumapos_admin IN SCHEMA public REVOKE SELECT, INSERT ON TABLES FROM lumapos_app")
    op.execute("ALTER DEFAULT PRIVILEGES FOR ROLE lumapos_admin IN SCHEMA public REVOKE USAGE, SELECT ON SEQUENCES FROM lumapos_app")
    op.execute("REVOKE CONNECT ON DATABASE lumapos FROM lumapos_app")
    op.execute("REVOKE USAGE ON SCHEMA public FROM lumapos_app")
    op.execute("REVOKE CREATE ON SCHEMA public FROM lumapos_admin")
    op.execute("GRANT CREATE ON SCHEMA public TO PUBLIC")