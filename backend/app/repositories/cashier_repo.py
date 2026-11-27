"""Repository for Cashier accounts and session revocation management."""

from datetime import datetime, timezone
from typing import Optional
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.cashier import Cashier, RevokedToken


class CashierRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_by_id(self, cashier_id: int) -> Optional[Cashier]:
        stmt = select(Cashier).options(selectinload(Cashier.shop)).where(Cashier.id == cashier_id)
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def get_by_username(self, username: str) -> Optional[Cashier]:
        normalized = username.strip().lower()
        stmt = (
            select(Cashier)
            .options(selectinload(Cashier.shop))
            .where(func.lower(func.trim(Cashier.username)) == normalized)
        )
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_by_shop(self, shop_id: int) -> list[Cashier]:
        stmt = (
            select(Cashier)
            .options(selectinload(Cashier.shop))
            .where(Cashier.shop_id == shop_id)
            .order_by(Cashier.id.asc())
        )
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    async def get_count(self) -> int:
        """Return the total number of cashier accounts in the database."""
        stmt = select(func.count(Cashier.id))
        result = await self.session.execute(stmt)
        return result.scalar() or 0

    async def mark_first_run_complete(self) -> None:
        """Mark first-run registration as complete (idempotent)."""
        stmt = text("UPDATE first_run_markers SET is_complete = TRUE WHERE id = 1")
        await self.session.execute(stmt)
        await self.session.flush()

    async def create(self, cashier: Cashier) -> Cashier:
        self.session.add(cashier)
        await self.session.flush()
        return cashier

    async def update_last_login(self, cashier_id: int, login_time: Optional[datetime] = None) -> None:
        cashier = await self.get_by_id(cashier_id)
        if cashier:
            cashier.last_login_at = login_time or datetime.now(timezone.utc)
            await self.session.flush()

    async def revoke_token(
        self,
        jti: str,
        cashier_id: int,
        expires_at: datetime,
        revoked_at: Optional[datetime] = None,
    ) -> None:
        existing = await self.session.get(RevokedToken, jti)
        if existing is not None:
            existing.expires_at = expires_at
            existing.revoked_at = revoked_at or datetime.now(timezone.utc)
        else:
            revoked = RevokedToken(
                jti=jti,
                cashier_id=cashier_id,
                expires_at=expires_at,
                revoked_at=revoked_at or datetime.now(timezone.utc),
            )
            self.session.add(revoked)
        await self.session.flush()

    async def is_token_revoked(
        self,
        jti: str,
        cashier_id: Optional[int] = None,
        iat: Optional[datetime] = None,
    ) -> bool:
        stmt = select(RevokedToken.jti).where(RevokedToken.jti == jti)
        result = await self.session.execute(stmt)
        if result.scalar_one_or_none() is not None:
            return True

        if cashier_id is not None:
            stmt_all = select(RevokedToken).where(
                RevokedToken.jti == f"ALL:{cashier_id}",
                RevokedToken.cashier_id == cashier_id,
            )
            res_all = await self.session.execute(stmt_all)
            marker = res_all.scalar_one_or_none()
            if marker is not None:
                if iat is None:
                    return True
                if iat <= marker.revoked_at:
                    return True

        return False
