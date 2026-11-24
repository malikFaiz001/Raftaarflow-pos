"""Tests for consolidated scheduled cleanup worker (PROP-06)."""

from datetime import datetime, timedelta, timezone
import pytest
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import settings
from app.models.audit_log import AuditLog
from app.models.cashier import RevokedToken
from app.models.login_attempt import LoginAttempt
from app.tasks.cleanup_worker import cleanup_ephemeral_data

pytestmark = pytest.mark.asyncio


async def test_cleanup_ephemeral_data_dry_run_and_execution():
    """Verify that cleanup_ephemeral_data correctly identifies and purges expired rows,
    while --dry-run leaves rows intact.
    """
    engine = create_async_engine(settings.database_admin_url, isolation_level="AUTOCOMMIT")
    now = datetime.now(timezone.utc)

    # 1. Insert aged records into revoked_tokens, login_attempts, and audit_logs
    async with engine.connect() as conn:
        sid = await conn.scalar(text("INSERT INTO shops (name, timezone, is_active) VALUES ('Cleanup Shop', 'Asia/Karachi', TRUE) RETURNING id"))
        cid = await conn.scalar(text("INSERT INTO cashiers (username, password_hash, name, shop_id, is_active) VALUES ('cleanup_cashier', 'hash', 'Cleanup', :sid, TRUE) RETURNING id"), {"sid": sid})

        # Expired token 10 days ago (retention is 7d)
        await conn.execute(text("""
            INSERT INTO revoked_tokens (jti, cashier_id, revoked_at, expires_at)
            VALUES ('jti-aged-test-1', :cid, NOW() - INTERVAL '15 days', NOW() - INTERVAL '10 days')
            ON CONFLICT (jti) DO NOTHING
        """), {"cid": cid})
        # Active token expiring in 1 day
        await conn.execute(text("""
            INSERT INTO revoked_tokens (jti, cashier_id, revoked_at, expires_at)
            VALUES ('jti-active-test-1', :cid, NOW(), NOW() + INTERVAL '1 day')
            ON CONFLICT (jti) DO NOTHING
        """), {"cid": cid})

        # Aged login attempt 40 days ago (retention is 30d)
        await conn.execute(text("""
            INSERT INTO login_attempts (username, client_ip, failed_count, first_failed_at, last_failed_at)
            VALUES ('aged_user_probe', '127.0.0.99', 5, NOW() - INTERVAL '40 days', NOW() - INTERVAL '35 days')
            ON CONFLICT (username, client_ip) DO UPDATE SET last_failed_at = NOW() - INTERVAL '35 days'
        """))

    await engine.dispose()

    # 2. Run with dry_run=True: counts must reflect aged rows, but rows must NOT be deleted
    dry_stats = await cleanup_ephemeral_data(dry_run=True)
    assert dry_stats["revoked_tokens"] >= 1
    assert dry_stats["login_attempts"] >= 1

    engine2 = create_async_engine(settings.database_admin_url, isolation_level="AUTOCOMMIT")
    async with engine2.connect() as conn:
        tok_check = await conn.scalar(text("SELECT count(*) FROM revoked_tokens WHERE jti = 'jti-aged-test-1'"))
        assert tok_check == 1, "Dry-run should not delete expired token"

    # 3. Run with dry_run=False: aged rows must be deleted, active rows kept
    run_stats = await cleanup_ephemeral_data(dry_run=False)
    assert run_stats["revoked_tokens"] >= 1
    assert run_stats["login_attempts"] >= 1

    async with engine2.connect() as conn:
        tok_check_after = await conn.scalar(text("SELECT count(*) FROM revoked_tokens WHERE jti = 'jti-aged-test-1'"))
        assert tok_check_after == 0, "Aged token must be deleted"

        active_tok_check = await conn.scalar(text("SELECT count(*) FROM revoked_tokens WHERE jti = 'jti-active-test-1'"))
        assert active_tok_check == 1, "Active token must be preserved"

    await engine2.dispose()
