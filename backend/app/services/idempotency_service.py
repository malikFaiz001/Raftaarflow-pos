"""Idempotency and concurrency service (Milestone 6, SC-08)."""

import hashlib
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

IDEMPOTENCY_NAMESPACE = 104  # Dedicated integer namespace for pg_advisory_xact_lock (SC-08)


def compute_key_hash(idempotency_key: str, shop_id: Optional[int] = None) -> int:
    """Compute signed 32-bit big-endian SHA-256 hash of the idempotency key (SC-08).

    When shop_id is provided, keys are scoped per tenant (f"{shop_id}:{idempotency_key}")
    so distinct shops using identical keys never block each other on advisory locks.
    """
    key_str = f"{shop_id}:{idempotency_key}" if shop_id is not None else idempotency_key
    digest_prefix = hashlib.sha256(key_str.encode("utf-8")).digest()[:4]
    return int.from_bytes(digest_prefix, byteorder="big", signed=True)


class IdempotencyService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def acquire_lock(self, idempotency_key: str, shop_id: Optional[int] = None) -> int:
        """Acquire transaction-scoped two-integer advisory lock (SC-08).

        pg_advisory_xact_lock(104, key_hash) serializes concurrent requests for the same
        idempotency key scoped to shop_id and automatically releases upon transaction commit or rollback.
        """
        key_hash = compute_key_hash(idempotency_key, shop_id=shop_id)
        stmt = text("SELECT pg_advisory_xact_lock(:namespace, :key_hash)")
        await self.session.execute(stmt, {"namespace": IDEMPOTENCY_NAMESPACE, "key_hash": key_hash})
        return key_hash
