"""Consolidated scheduled background cleanup worker for ephemeral tables (PROP-06)."""

from datetime import datetime, timedelta, timezone
from typing import Dict
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import settings
from app.models.audit_log import AuditLog
from app.models.cashier import RevokedToken
from app.models.login_attempt import LoginAttempt


async def cleanup_ephemeral_data(dry_run: bool = False) -> Dict[str, int]:
    """Prune expired revoked tokens, stale login attempts, and aged audit logs per PROP-06 retention policy.
    
    Retention policy:
    - revoked_tokens: 7 days post-expiry (expires_at < NOW() - 7 days)
    - login_attempts: 30 days (last_failed_at < NOW() - 30 days)
    - audit_logs: 90 days (created_at < NOW() - 90 days)
    """
    db_url = settings.database_admin_url or settings.database_url
    engine = create_async_engine(db_url, echo=False)
    session_maker = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)

    now = datetime.now(timezone.utc)
    tokens_cutoff = now - timedelta(days=7)
    login_cutoff = now - timedelta(days=30)
    audit_cutoff = now - timedelta(days=90)

    stats: Dict[str, int] = {
        "revoked_tokens": 0,
        "login_attempts": 0,
        "audit_logs": 0,
    }

    async with session_maker() as session:
        # 1. Revoked tokens
        tok_stmt = select(func.count(RevokedToken.jti)).where(RevokedToken.expires_at < tokens_cutoff)
        tok_res = await session.execute(tok_stmt)
        stats["revoked_tokens"] = tok_res.scalar_one() or 0

        # 2. Login attempts
        log_stmt = select(func.count(LoginAttempt.id)).where(LoginAttempt.last_failed_at < login_cutoff)
        log_res = await session.execute(log_stmt)
        stats["login_attempts"] = log_res.scalar_one() or 0

        # 3. Audit logs
        aud_stmt = select(func.count(AuditLog.id)).where(AuditLog.created_at < audit_cutoff)
        aud_res = await session.execute(aud_stmt)
        stats["audit_logs"] = aud_res.scalar_one() or 0

        if not dry_run:
            if stats["revoked_tokens"] > 0:
                await session.execute(delete(RevokedToken).where(RevokedToken.expires_at < tokens_cutoff))
            if stats["login_attempts"] > 0:
                await session.execute(delete(LoginAttempt).where(LoginAttempt.last_failed_at < login_cutoff))
            if stats["audit_logs"] > 0:
                await session.execute(delete(AuditLog).where(AuditLog.created_at < audit_cutoff))
            await session.commit()

    await engine.dispose()
    return stats
