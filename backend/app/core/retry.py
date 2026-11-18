"""Bounded deadlock retry engine (Milestone 6, SC-15)."""

import asyncio
import functools
import random
from typing import Any, Callable, Coroutine, TypeVar
from app.core.exceptions import AppException
from app.core.logging import logger

T = TypeVar("T")

DEADLOCK_SQLSTATE = "40P01"
DEFAULT_MAX_RETRIES = 3  # 3 retries = 4 total attempts
BASE_BACKOFF_SECONDS = 0.05
MAX_JITTER_SECONDS = 0.05


class DeadlockException(AppException):
    """Raised when deadlock retries are exhausted (mapped to HTTP 503)."""

    def __init__(
        self,
        message: str = "Transaction deadlock detected. Maximum retry attempts exceeded. Please retry request.",
    ) -> None:
        super().__init__(message=message, status_code=503)


def is_deadlock_error(exc: BaseException) -> bool:
    """Check if an exception is caused by PostgreSQL SQLSTATE 40P01 (deadlock detected)."""
    # Direct asyncpg exception
    if getattr(exc, "sqlstate", None) == DEADLOCK_SQLSTATE or getattr(exc, "pgcode", None) == DEADLOCK_SQLSTATE:
        return True

    # Wrapped SQLAlchemy DBAPIError
    orig = getattr(exc, "orig", None)
    if orig is not None:
        if getattr(orig, "sqlstate", None) == DEADLOCK_SQLSTATE or getattr(orig, "pgcode", None) == DEADLOCK_SQLSTATE:
            return True
        if "40P01" in str(orig) or "deadlock detected" in str(orig).lower():
            return True

    if "40P01" in str(exc) or "deadlock detected" in str(exc).lower():
        return True

    return False


async def with_deadlock_retry(
    fn: Callable[..., Coroutine[Any, Any, T]],
    *args: Any,
    max_retries: int = DEFAULT_MAX_RETRIES,
    base_backoff: float = BASE_BACKOFF_SECONDS,
    max_jitter: float = MAX_JITTER_SECONDS,
    **kwargs: Any,
) -> T:
    """Execute an async operation with bounded exponential backoff on SQLSTATE 40P01 deadlock."""
    attempts = 0
    total_attempts = max_retries + 1

    while True:
        attempts += 1
        try:
            return await fn(*args, **kwargs)
        except Exception as exc:
            if not is_deadlock_error(exc):
                # Non-deadlock errors fail immediately without retry
                raise

            # Roll back active session if present among arguments
            for item in list(args) + list(kwargs.values()):
                if hasattr(item, "rollback") and callable(getattr(item, "rollback")):
                    try:
                        await item.rollback()
                    except Exception:
                        pass
                elif hasattr(item, "session") and hasattr(item.session, "rollback"):
                    try:
                        await item.session.rollback()
                    except Exception:
                        pass

            if attempts >= total_attempts:
                logger.error(
                    "Deadlock (40P01) detected; max retries (%d) exhausted after %d attempts: %s",
                    max_retries,
                    attempts,
                    exc,
                )
                raise DeadlockException() from exc

            jitter = random.uniform(0, max_jitter)
            delay = (base_backoff * (2 ** (attempts - 1))) + jitter
            logger.warning(
                "Deadlock (40P01) detected on attempt %d/%d; retrying in %.3fs...",
                attempts,
                total_attempts,
                delay,
            )
            await asyncio.sleep(delay)


def deadlock_retry(
    max_retries: int = DEFAULT_MAX_RETRIES,
    base_backoff: float = BASE_BACKOFF_SECONDS,
    max_jitter: float = MAX_JITTER_SECONDS,
):
    """Decorator for functions that should retry on deadlock."""
    def decorator(func: Callable[..., Coroutine[Any, Any, T]]) -> Callable[..., Coroutine[Any, Any, T]]:
        @functools.wraps(func)
        async def wrapper(*args: Any, **kwargs: Any) -> T:
            return await with_deadlock_retry(
                func,
                *args,
                max_retries=max_retries,
                base_backoff=base_backoff,
                max_jitter=max_jitter,
                **kwargs,
            )
        return wrapper
    return decorator
