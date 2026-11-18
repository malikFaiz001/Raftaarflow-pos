"""Application-wide constants and boundary definitions."""

from decimal import Decimal

# Monetary input bounds (validated at application schema boundary)
MAX_INPUT_MONEY = Decimal("99999999.99")       # Maximum single input: 99,999,999.99 (99.99 million)
MIN_INPUT_MONEY = Decimal("0.00")              # Minimum input for price fields

# Database destination storage bounds for NUMERIC(12, 2)
# Documented here for reference; database enforcement and migration occurs in Milestone 2
MAX_DATABASE_MONEY = Decimal("9999999999.99")  # Maximum NUMERIC(12, 2): 9,999,999,999.99 (9.99 billion)
MIN_DATABASE_MONEY = Decimal("-9999999999.99") # Minimum NUMERIC(12, 2): -9,999,999,999.99

# Currency precision
MONEY_SCALE = 2

# Business operational limits
MAX_QUANTITY_INPUT = 10000
