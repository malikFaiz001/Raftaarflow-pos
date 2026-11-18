"""CLI command for creating and provisioning cashier accounts.

Usage:
    python backend/scripts/create_cashier.py --username cashier1 --password SecretPass123
    python backend/scripts/create_cashier.py --username cashier1  # Prompts securely for password
"""

import argparse
import asyncio
import getpass
import os
import re
import sys
from pathlib import Path
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

backend_dir = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(backend_dir))

from app.core.config import settings
from app.core.security import hash_password


async def create_cashier(username: str, password: str) -> bool:
    normalized = username.strip()
    if not normalized or len(normalized) < 3 or len(normalized) > 50:
        print("[ERROR] Username must be between 3 and 50 characters.")
        return False

    if not re.match(r"^[a-zA-Z0-9_.-]+$", normalized):
        print("[ERROR] Username contains invalid characters. Use letters, numbers, underscores, dots, or dashes.")
        return False

    if len(password) < 6:
        print("[ERROR] Password must be at least 6 characters long.")
        return False

    pwd_hash = hash_password(password)

    db_url = settings.database_admin_url or settings.database_url
    engine = create_async_engine(db_url)
    async with engine.connect() as conn:
        # Check if username exists
        existing = await conn.scalar(
            text("SELECT id FROM cashiers WHERE LOWER(TRIM(username)) = LOWER(TRIM(:u))"),
            {"u": normalized},
        )
        if existing is not None:
            print(f"[ERROR] Cashier with username '{normalized}' already exists.")
            await engine.dispose()
            return False

        # Insert cashier
        await conn.execute(
            text("""
                INSERT INTO cashiers (username, password_hash, is_active, created_at)
                VALUES (:u, :p, TRUE, NOW())
            """),
            {"u": normalized, "p": pwd_hash},
        )
        await conn.commit()
    await engine.dispose()

    print(f"[SUCCESS] Cashier account '{normalized}' created successfully.")
    return True


def main() -> None:
    parser = argparse.ArgumentParser(description="Create a new LumaPOS cashier account.")
    parser.add_argument("--username", "-u", type=str, required=True, help="Cashier username (unique identifier)")
    parser.add_argument("--password", "-p", type=str, default=None, help="Cashier password (optional; prompted if omitted)")

    args = parser.parse_args()

    password = args.password
    if not password:
        password = getpass.getpass(prompt=f"Enter password for cashier '{args.username}': ")
        confirm = getpass.getpass(prompt="Confirm password: ")
        if password != confirm:
            print("[ERROR] Passwords do not match.")
            sys.exit(1)

    success = asyncio.run(create_cashier(args.username, password))
    if not success:
        sys.exit(1)


if __name__ == "__main__":
    main()
