"""Application exception hierarchy."""

from typing import Any, Optional


class AppException(Exception):
    """Base application exception."""

    def __init__(self, message: str, status_code: int = 500, detail: Optional[Any] = None) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.detail = detail or message


class ValidationException(AppException):
    """Raised when application domain validation fails."""

    def __init__(self, message: str, detail: Optional[Any] = None) -> None:
        super().__init__(message=message, status_code=422, detail=detail)


class ResourceNotFoundException(AppException):
    """Raised when a requested resource is not found."""

    def __init__(self, message: str = "Resource not found") -> None:
        super().__init__(message=message, status_code=404)


class ConflictException(AppException):
    """Raised when a business conflict occurs (e.g. unique constraint violation)."""

    def __init__(self, message: str = "Conflict detected") -> None:
        super().__init__(message=message, status_code=409)


class FirstRunRegistrationException(AppException):
    """Raised when first-run cashier registration is not available.

    Status: 409 Conflict. This endpoint is only available when no
    cashier account exists in the database. Once the first cashier
    account is registered, this endpoint permanently refuses further
    public registrations.
    """

    def __init__(self, message: str = "First-run registration is not available") -> None:
        super().__init__(message=message, status_code=409)



class AuthenticationException(AppException):
    """Raised when authentication fails, credentials are invalid, or token is revoked."""

    def __init__(self, message: str = "Could not validate credentials") -> None:
        super().__init__(message=message, status_code=401)


class ForbiddenException(AppException):
    """Raised when an authenticated user lacks permission for an action."""

    def __init__(self, message: str = "Access forbidden") -> None:
        super().__init__(message=message, status_code=403)


class RateLimitException(AppException):
    """Raised when an action is rate limited or locked out."""

    def __init__(self, message: str = "Too many requests. Please try again later.", retry_after_seconds: int = 60) -> None:
        super().__init__(message=message, status_code=429, detail={"message": message, "retry_after_seconds": retry_after_seconds})
        self.retry_after_seconds = retry_after_seconds


class DatabasePoolExhaustedException(AppException):
    """Raised when the database connection pool is exhausted and a request times out waiting for a connection."""

    def __init__(self, message: str = "Database connection pool exhausted. Server is temporarily busy. Please retry.", retry_after_seconds: int = 2) -> None:
        super().__init__(message=message, status_code=503, detail={"message": message, "code": "DATABASE_POOL_EXHAUSTED"})
        self.retry_after_seconds = retry_after_seconds
