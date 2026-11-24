"""Server-side administrative and support CLI for Raftaar Flow POS (A7).

Usage:
    python -m app.cli reset-password <username>
"""

import argparse
import asyncio
import getpass
import sys
from datetime import datetime, timedelta, timezone
from typing import Optional
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import settings
from app.core.security import hash_password
from app.models.audit_log import AuditLog
from app.models.cashier import Cashier, RevokedToken
from app.models.login_attempt import LoginAttempt


async def execute_password_reset(username: str, new_password: str) -> None:
    """Core logic for server-side password reset (testable without getpass interactive prompt)."""
    db_url = settings.database_admin_url or settings.database_url
    engine = create_async_engine(db_url, echo=False)
    session_maker = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)

    normalized_username = username.strip().lower()

    async with session_maker() as session:
        # 1. Locate cashier
        stmt = select(Cashier).where(Cashier.username == normalized_username)
        res = await session.execute(stmt)
        cashier = res.scalar_one_or_none()
        if cashier is None:
            # Fallback case-insensitive
            from sqlalchemy import func
            stmt_ci = select(Cashier).where(func.lower(Cashier.username) == normalized_username)
            res_ci = await session.execute(stmt_ci)
            cashier = res_ci.scalar_one_or_none()

        if cashier is None:
            raise ValueError(f"Cashier account '{username}' was not found.")

        # 2. Hash new password using Argon2id
        cashier.password_hash = hash_password(new_password)

        # 3. Clear all active login lockout / rate-limiting counters for this user
        await session.execute(
            delete(LoginAttempt).where(LoginAttempt.username == normalized_username)
        )

        # 3b. Revoke all active tokens for this cashier (A7)
        now_utc = datetime.now(timezone.utc)
        await session.execute(
            delete(RevokedToken).where(RevokedToken.jti == f"ALL:{cashier.id}")
        )
        all_revoked = RevokedToken(
            jti=f"ALL:{cashier.id}",
            cashier_id=cashier.id,
            revoked_at=now_utc,
            expires_at=now_utc + timedelta(days=30),
        )
        session.add(all_revoked)

        # 4. Write audit log entry
        audit_entry = AuditLog(
            shop_id=cashier.shop_id,
            cashier_id=cashier.id,
            action="PASSWORD_RESET",
            entity_type="cashier",
            entity_id=str(cashier.id),
            details="Administrative password reset performed via server CLI.",
        )
        session.add(audit_entry)

        await session.commit()

    await engine.dispose()


def main() -> None:
    parser = argparse.ArgumentParser(
        prog="python -m app.cli",
        description="Raftaar Flow POS Server-Side Management CLI",
    )
    subparsers = parser.add_subparsers(dest="command", required=True)

    # Subcommand: reset-password
    reset_parser = subparsers.add_parser(
        "reset-password",
        help="Reset cashier password securely via server CLI without exposing password in history.",
    )
    reset_parser.add_argument("username", type=str, help="Username of the cashier")

    # Subcommand: cleanup-ephemeral-data (PROP-06)
    cleanup_parser = subparsers.add_parser(
        "cleanup-ephemeral-data",
        help="Prune expired tokens, stale rate-limit attempts, and old audit logs per PROP-06 retention policy.",
    )
    cleanup_parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Simulate cleanup and print eligible row counts without deleting.",
    )

    args = parser.parse_args()

    if args.command == "reset-password":
        username = args.username.strip()
        if not username:
            print("ERROR: Username cannot be blank.", file=sys.stderr)
            sys.exit(1)

        print(f"Initiating administrative password reset for cashier: '{username}'")
        pwd1 = getpass.getpass("Enter new password (min 8 chars): ")
        if len(pwd1) < 8:
            print("ERROR: Password must be at least 8 characters long.", file=sys.stderr)
            sys.exit(1)

        pwd2 = getpass.getpass("Confirm new password: ")
        if pwd1 != pwd2:
            print("ERROR: Passwords do not match.", file=sys.stderr)
            sys.exit(1)

        try:
            asyncio.run(execute_password_reset(username, pwd1))
            print(f"SUCCESS: Password for cashier '{username}' was reset successfully.")
            print("Lockout counters cleared. Cashier can now log in.")
        except Exception as e:
            print(f"ERROR: Failed to reset password: {e}", file=sys.stderr)
            sys.exit(1)

    elif args.command == "cleanup-ephemeral-data":
        from app.tasks.cleanup_worker import cleanup_ephemeral_data
        dry_run = getattr(args, "dry_run", False)
        mode_str = "[DRY RUN] " if dry_run else ""
        print(f"{mode_str}Executing consolidated database cleanup worker (PROP-06)...")
        try:
            stats = asyncio.run(cleanup_ephemeral_data(dry_run=dry_run))
            action_str = "Eligible for purge" if dry_run else "Successfully purged"
            print(f"{action_str}:")
            print(f"  - Expired Revoked Tokens: {stats['revoked_tokens']}")
            print(f"  - Stale Login Attempts:   {stats['login_attempts']}")
            print(f"  - Aged Audit Logs (>90d): {stats['audit_logs']}")
        except Exception as e:
            print(f"ERROR: Cleanup job failed: {e}", file=sys.stderr)
            sys.exit(1)


if __name__ == "__main__":
    main()
