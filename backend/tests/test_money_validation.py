"""Python-level unit tests for monetary scale and boundary validation (M1 Scope).

Boundary Note:
These are pure Python-level unit tests. They validate agreed Python Decimal
input scale and schema validation error behavior in-memory. They do not claim
to verify actual PostgreSQL storage boundaries (which are verified in Milestone 2
with live database constraints), and do not decide ADR-0006 JSON wire serialization.
"""

from decimal import Decimal
import pytest
from pydantic import BaseModel, ValidationError

from app.core.constants import MAX_INPUT_MONEY, MIN_INPUT_MONEY
from app.schemas.common import MoneyAmount


class SampleItem(BaseModel):
    """Test schema modeling an item with monetary fields."""
    price: MoneyAmount


def test_money_accepts_valid_string_with_two_decimals() -> None:
    """Verify standard two-decimal string is accepted and converted to Decimal."""
    item = SampleItem(price="10.99")
    assert isinstance(item.price, Decimal)
    assert item.price == Decimal("10.99")


def test_money_accepts_valid_integer_input() -> None:
    """Verify integer inputs are accepted without fractional precision loss."""
    item = SampleItem(price=10)
    assert isinstance(item.price, Decimal)
    assert item.price == Decimal("10")


def test_money_accepts_valid_decimal_instance() -> None:
    """Verify Decimal instances with scale <= 2 are accepted directly."""
    item = SampleItem(price=Decimal("1900.50"))
    assert item.price == Decimal("1900.50")


def test_money_rejects_more_than_two_decimal_places() -> None:
    """
    Verify scale validation rejects values with > 2 decimal places.
    Pure Python unit test asserts pydantic.ValidationError is raised.
    """
    with pytest.raises(ValidationError) as exc_info:
        SampleItem(price="10.999")
    errors = exc_info.value.errors()
    assert len(errors) > 0
    assert "cannot have more than 2 decimal places" in str(errors[0]["msg"])


def test_money_rejects_binary_floating_point_input() -> None:
    """Verify IEEE-754 float is rejected directly to prevent silent precision loss."""
    with pytest.raises(ValidationError) as exc_info:
        SampleItem(price=10.99)
    errors = exc_info.value.errors()
    assert "Floating-point numbers are not permitted" in str(errors[0]["msg"])


def test_money_accepts_exact_boundary_max_input() -> None:
    """Verify MAX_INPUT_MONEY (99,999,999.99) is accepted."""
    item = SampleItem(price=MAX_INPUT_MONEY)
    assert item.price == Decimal("99999999.99")


def test_money_rejects_exceeding_max_input() -> None:
    """Verify values exceeding MAX_INPUT_MONEY raise ValidationError."""
    with pytest.raises(ValidationError) as exc_info:
        SampleItem(price="100000000.00")
    errors = exc_info.value.errors()
    assert "exceeds maximum input limit" in str(errors[0]["msg"])


def test_money_rejects_negative_value() -> None:
    """Verify negative monetary values raise ValidationError."""
    with pytest.raises(ValidationError) as exc_info:
        SampleItem(price="-0.01")
    errors = exc_info.value.errors()
    assert "cannot be negative" in str(errors[0]["msg"])


def test_money_rejects_nan_and_infinity() -> None:
    """Verify NaN and Infinity Decimal representations are strictly rejected."""
    with pytest.raises(ValidationError):
        SampleItem(price="NaN")
    with pytest.raises(ValidationError):
        SampleItem(price="Infinity")
