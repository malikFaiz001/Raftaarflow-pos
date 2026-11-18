"""Common schemas and reusable monetary validation types."""

from decimal import Decimal, InvalidOperation
from typing import Annotated, Any
from pydantic import BaseModel, BeforeValidator, Field
from app.core.constants import MAX_INPUT_MONEY, MIN_INPUT_MONEY


def validate_money_decimal(v: Any) -> Decimal:
    """
    Validate monetary input into an exact Python Decimal with scale <= 2.

    Rules:
    - Rejects binary floats directly to avoid silent precision loss.
    - Accepts str, int, and Decimal.
    - Enforces scale <= 2 decimal places (e.g. 10.99 is valid; 10.999 raises ValueError).
    - Enforces input bounds (MIN_INPUT_MONEY <= value <= MAX_INPUT_MONEY).
    """
    if v is None:
        raise ValueError("Monetary value cannot be None")

    if isinstance(v, float):
        raise ValueError(
            "Floating-point numbers are not permitted for monetary values. "
            "Use exact string, integer, or Decimal."
        )

    if not isinstance(v, Decimal):
        try:
            v = Decimal(str(v).strip())
        except (InvalidOperation, TypeError):
            raise ValueError(f"Invalid monetary value: {v}")

    # Check for NaN / Infinity
    if v.is_nan() or v.is_infinite():
        raise ValueError("Monetary value cannot be NaN or Infinity")

    # Scale check: exponent represents fractional digits (-2 means 2 decimal places)
    # E.g. Decimal('10.99').as_tuple().exponent == -2
    # E.g. Decimal('10.999').as_tuple().exponent == -3
    if v.as_tuple().exponent < -2:
        raise ValueError(
            f"Monetary value cannot have more than 2 decimal places (got {abs(v.as_tuple().exponent)})"
        )

    # Input boundary check
    if v < MIN_INPUT_MONEY:
        raise ValueError(f"Monetary value cannot be negative: {v}")

    if v > MAX_INPUT_MONEY:
        raise ValueError(f"Monetary input exceeds maximum input limit of {MAX_INPUT_MONEY}: {v}")

    return v


# Reusable annotated Decimal type for monetary fields in Pydantic schemas
MoneyAmount = Annotated[
    Decimal,
    BeforeValidator(validate_money_decimal),
    Field(description="Exact monetary amount with scale <= 2")
]


class HealthResponse(BaseModel):
    """Process liveness health check response model (pure application health)."""

    status: str = "healthy"


class ReadinessResponse(BaseModel):
    """Database readiness probe response model (active PostgreSQL connectivity)."""

    status: str = "ready"
    database: str = "connected"
