"""Tests for bounded deadlock retry engine (Milestone 6, SC-15)."""

import pytest
from unittest.mock import AsyncMock, patch
from sqlalchemy.exc import DBAPIError

from app.core.retry import (
    DeadlockException,
    is_deadlock_error,
    with_deadlock_retry,
    deadlock_retry,
)


class MockDeadlockError(Exception):
    def __init__(self, message="deadlock detected"):
        super().__init__(message)
        self.sqlstate = "40P01"
        self.pgcode = "40P01"


class MockLockTimeoutError(Exception):
    def __init__(self, message="lock not available"):
        super().__init__(message)
        self.sqlstate = "55P03"
        self.pgcode = "55P03"


def test_is_deadlock_error_detection():
    """Verify is_deadlock_error correctly identifies 40P01 and rejects other errors."""
    assert is_deadlock_error(MockDeadlockError()) is True
    assert is_deadlock_error(Exception("ERROR: 40P01: deadlock detected")) is True

    # DBAPIError with orig
    orig = MockDeadlockError()
    dbapi_err = DBAPIError("statement", [], orig)
    assert is_deadlock_error(dbapi_err) is True

    # Non-deadlock errors
    assert is_deadlock_error(MockLockTimeoutError()) is False
    assert is_deadlock_error(ValueError("Invalid value")) is False
    assert is_deadlock_error(Exception("some other error")) is False


@pytest.mark.asyncio
async def test_deadlock_retry_success_first_attempt():
    """Verify function executes once without retry when no error occurs."""
    mock_fn = AsyncMock(return_value="success")

    result = await with_deadlock_retry(mock_fn, base_backoff=0.001, max_jitter=0.001)
    assert result == "success"
    assert mock_fn.call_count == 1


@pytest.mark.asyncio
async def test_deadlock_retry_recovers_after_transient_deadlock():
    """Verify function retries on 40P01 and succeeds when deadlock clears on 3rd attempt."""
    mock_fn = AsyncMock(
        side_effect=[
            MockDeadlockError("Deadlock attempt 1"),
            MockDeadlockError("Deadlock attempt 2"),
            "recovered_value",
        ]
    )

    result = await with_deadlock_retry(
        mock_fn,
        max_retries=3,
        base_backoff=0.001,
        max_jitter=0.001,
    )
    assert result == "recovered_value"
    assert mock_fn.call_count == 3


@pytest.mark.asyncio
async def test_deadlock_retry_exhausted_raises_503_exception():
    """Verify exceeding max_retries (3 retries = 4 total attempts) raises DeadlockException."""
    mock_fn = AsyncMock(side_effect=MockDeadlockError("Persistent deadlock"))

    with pytest.raises(DeadlockException) as exc_info:
        await with_deadlock_retry(
            mock_fn,
            max_retries=3,
            base_backoff=0.001,
            max_jitter=0.001,
        )

    assert exc_info.value.status_code == 503
    assert "Maximum retry attempts exceeded" in exc_info.value.message
    # 1 initial + 3 retries = 4 total attempts
    assert mock_fn.call_count == 4


@pytest.mark.asyncio
async def test_non_deadlock_error_fails_immediately():
    """Verify non-deadlock error (e.g. 55P03 lock timeout or ValueError) fails on attempt 1 without retry."""
    mock_fn = AsyncMock(side_effect=MockLockTimeoutError())

    with pytest.raises(MockLockTimeoutError):
        await with_deadlock_retry(
            mock_fn,
            max_retries=3,
            base_backoff=0.001,
            max_jitter=0.001,
        )

    assert mock_fn.call_count == 1


@pytest.mark.asyncio
async def test_deadlock_retry_decorator():
    """Verify @deadlock_retry decorator works as expected."""
    attempts = 0

    @deadlock_retry(max_retries=2, base_backoff=0.001, max_jitter=0.001)
    async def sample_task():
        nonlocal attempts
        attempts += 1
        if attempts < 2:
            raise MockDeadlockError()
        return "decorated_success"

    res = await sample_task()
    assert res == "decorated_success"
    assert attempts == 2
