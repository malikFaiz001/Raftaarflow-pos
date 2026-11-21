"""Alembic environment configuration for asynchronous SQLAlchemy 2.0 migrations."""

import asyncio
from logging.config import fileConfig
import os
from pathlib import Path
import sys

# Ensure backend directory (containing app package) is on sys.path regardless of execution CWD
backend_dir = Path(__file__).resolve().parent.parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

from sqlalchemy import pool
from sqlalchemy.engine import Connection
from sqlalchemy.ext.asyncio import async_engine_from_config
from alembic import context

from app.core.config import settings
from app.models import Base

# this is the Alembic Config object, which provides
# access to the values within the .ini file in use.
config = context.config

# Interpret the config file for Python logging.
# This line sets up loggers basically.
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

# Enforce mandatory explicit administrative database connection for migrations (F-04)
# Silent fallback to runtime application credentials (lumapos_app) is strictly prohibited.
if not settings.database_admin_url:
    raise ValueError(
        "Alembic migration execution requires an explicit administrative database URL. "
        "Set DATABASE_ADMIN_URL in environment configuration with schema-owner credentials "
        "(e.g. lumapos_admin). Fallback to runtime application credentials (lumapos_app) "
        "is prohibited because runtime roles lack schema creation privileges."
    )

migration_url = settings.database_admin_url
override_url = os.environ.get("ALEMBIC_DB_URL")
if override_url:
    migration_url = override_url
admin_url = migration_url

from urllib.parse import urlparse
u = urlparse(admin_url)
sanitized_host = u.hostname or "localhost"
sanitized_port = u.port or 5432
sanitized_db = (u.path or "").lstrip("/")

print(f"[ALEMBIC TARGET GUARD] Migration target database: '{sanitized_db}' on {sanitized_host}:{sanitized_port}")

# Guard: Refuses to run unless ALEMBIC_DB_URL is set explicitly or --confirm-db <name> matches
has_explicit_alembic_url = bool(os.environ.get("ALEMBIC_DB_URL"))
confirmed_name = None

for idx, arg in enumerate(sys.argv):
    if arg == "--confirm-db" and idx + 1 < len(sys.argv):
        confirmed_name = sys.argv[idx + 1]
    elif arg.startswith("--confirm-db="):
        confirmed_name = arg.split("=", 1)[1]

if not confirmed_name:
    try:
        x_args = context.get_x_argument(as_dictionary=True)
        if x_args and "confirm_db" in x_args:
            confirmed_name = x_args["confirm_db"]
    except Exception:
        pass

if not confirmed_name:
    confirmed_name = os.environ.get("CONFIRM_DB")

is_test_env = "pytest" in sys.modules or "test" in sanitized_db.lower()

if not has_explicit_alembic_url:
    if confirmed_name:
        if confirmed_name.lower() != sanitized_db.lower():
            raise ValueError(
                f"[ALEMBIC TARGET GUARD VIOLATION] Target confirmation mismatch: "
                f"--confirm-db specified '{confirmed_name}', but target database is '{sanitized_db}'."
            )
    elif not is_test_env:
        raise ValueError(
            f"[ALEMBIC TARGET GUARD VIOLATION] Target database '{sanitized_db}' requires explicit confirmation. "
            f"Pass --confirm-db {sanitized_db} (or -x confirm_db={sanitized_db}) or set ALEMBIC_DB_URL explicitly."
        )

migration_url = admin_url
config.set_main_option("sqlalchemy.url", migration_url)

# Add your model's MetaData object here for 'autogenerate' support.
target_metadata = Base.metadata


def run_migrations_offline() -> None:
    """Run migrations in 'offline' mode.

    This configures the context with just a URL
    and not an Engine, though an Engine is acceptable
    here as well.  By skipping the Engine creation
    we don't even need a DBAPI to be available.

    Calls to context.execute() here emit the given string to the
    script output.
    """
    url = config.get_main_option("sqlalchemy.url")
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )

    with context.begin_transaction():
        context.run_migrations()


def do_run_migrations(connection: Connection) -> None:
    context.configure(
        connection=connection,
        target_metadata=target_metadata,
        compare_type=True,
    )

    with context.begin_transaction():
        context.run_migrations()


async def run_async_migrations() -> None:
    """In this scenario we need to create an Engine
    and associate a connection with the context.
    """
    connectable = async_engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )

    async with connectable.connect() as connection:
        await connection.run_sync(do_run_migrations)

    await connectable.dispose()


def run_migrations_online() -> None:
    """Run migrations in 'online' mode."""
    asyncio.run(run_async_migrations())


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
