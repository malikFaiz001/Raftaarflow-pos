# Architecture Decision Record: ADR-0006
# Monetary Representation and JSON Serialization

**Status:** `PROPOSED — UNDECIDED (OWNER DECISION REQUIRED BEFORE MILESTONE 5)`  
**Date:** 2026-11-16  
**Deciders:** Product Owner, Lead Backend Architect  
**Technical Scope:** Currency Arithmetic, Precision Guarantees, JSON API Serialization, Mobile Client Compatibility  
**Target Milestone:** Milestone 1 (JavaScript / Node.js Serialization Spike) / Milestone 5 (Owner Decision & Checkout)

---

## 1. Context and Problem Statement

Point-of-sale applications require exact financial calculations. Rounding errors, floating-point imprecision, or silent truncation can cause cash drawer discrepancies, incorrect tax attributions, and corrupted sales records.

Across our system architecture, money is processed in three distinct tiers:
1. **Database Tier (PostgreSQL 18):** Stored as `NUMERIC(12, 2)` (supporting exact values from $-9,999,999,999.99$ to $+9,999,999,999.99$).
2. **Backend Application Tier (FastAPI / Python 3.12+):** Calculated strictly using Python's `decimal.Decimal` initialized from strings or integers. IEEE-754 binary floats (`float`) are strictly forbidden.
3. **Transport & Client Tier (HTTP / JSON / React Native Hermes):** Transported via JSON payloads over HTTP to the mobile client (`frontend/mobile`). In JavaScript, JSON numbers are parsed into IEEE-754 double-precision floats by default.

We must decide the canonical JSON representation for monetary amounts in API requests and responses.

---

## 2. Alternatives Considered

### Option 1: Fixed-Point String Serialization (e.g., `"1900.00"`)

- **Mechanism:** All monetary fields in JSON requests and responses are serialized as formatted strings with exactly two decimal places (e.g., `"1900.00"`).
- **Advantages:**
  - Absolute immunity to floating-point rounding errors in any client JSON parser.
  - Zero risk of JavaScript IEEE-754 float distortion during deserialization.
- **Trade-offs:**
  - Requires React Native client to explicitly parse strings before performing calculations or formatting.
  - Differs from existing React Native code in `frontend/mobile/src/` which currently treats monetary values as numbers.

### Option 2: Decimal Numeric Representation with Strict Scale Enforcement (e.g., `1900.00`)

- **Mechanism:** Monetary fields in JSON are serialized as decimal numbers with exactly two fractional digits (e.g., `1900.00`).
  - Backend Pydantic models validate incoming values with scale check: reject any value with $> 2$ decimal places with `HTTP 422 Unprocessable Entity`.
  - Backend enforces explicit boundary constants: `MAX_INPUT_MONEY = Decimal("99999999.99")` and `MAX_DATABASE_MONEY = Decimal("9999999999.99")`.
- **Advantages:**
  - Directly compatible with existing React Native mobile components (`RegisterScreen.jsx`, `InventoryScreen.jsx`, `EditPricesModal.jsx`).
  - JavaScript IEEE-754 double precision has 53 bits of mantissa, ensuring exact integer precision up to $2^{53} - 1 \approx 9.007 \times 10^{15}$. For currency values in cents, amounts up to $\$90,000,000,000,000$ (90 trillion) are represented with zero precision loss.
- **Trade-offs:**
  - Requires discipline on the client side to avoid intermediate unrounded floating-point calculations.

---

## 3. Milestone 1 JavaScript / Node.js (V8) Serialization Spike & Empirical Findings

During **Milestone 1**, a dedicated isolated research spike was conducted (`sandbox/hermes-spike/test_money_serialization.js`) using **Node.js v24.13.0 with the Google V8 ECMAScript engine** (acting as an execution proxy for client-side JavaScript IEEE-754 double precision behavior, as the standalone Hermes CLI was not installed on the host PATH). The spike evaluated JavaScript double-precision floating-point behavior, JSON parsing, and precision limits across all boundary cases (`0.01`, `0.10`, `0.20`, `19.99`, `1900.50`, `99,999,999.99`, `9,999,999,999.99`).

### Empirical Observations:
1. **Trailing Zero Truncation in JSON Numbers:**  
   Standard JSON numeric serialization omits trailing fractional zeros (e.g. `0.10` becomes `{"amount":0.1}`, `1900.50` becomes `{"amount":1900.5}`). In contrast, fixed-point string wire serialization (`"0.10"`, `"1900.50"`) explicitly preserves the 2-decimal scale.
2. **JavaScript IEEE-754 Floating-Point Arithmetic:**  
   As expected, native JavaScript floating-point arithmetic exhibits rounding artifacts (`0.1 + 0.2 === 0.30000000000000004`). If the client receives numeric values and performs intermediate additions without integer cents conversion (`Math.round(val * 100)`) or `.toFixed(2)`, display discrepancies can emerge.
3. **Safe Integer Capacity for Cents Arithmetic:**  
   JavaScript's `Number.MAX_SAFE_INTEGER` ($9,007,199,254,740,991$) supports exact integer arithmetic up to **$90 trillion cents**. The maximum possible database value under `NUMERIC(12, 2)` ($9,999,999,999.99 = 999,999,999,999\text{ cents}$) requires only 40 bits of mantissa, which is well within JavaScript's 53-bit safe integer limit.
4. **JavaScript Numeric Equality vs. Exact Decimal Fidelity:**  
   For all tested values from `0.01` up to `9,999,999,999.99`, `parsedNum === item.rawNum` verified **JavaScript IEEE-754 double-precision numeric equality**, not exact decimal fidelity. While numeric equality held across all tested values, JSON number deserialization does **not** preserve decimal scale or formatting (e.g. `0.10` parses as `0.1`), meaning numeric payloads discard trailing zero scale semantics that fixed-point strings explicitly retain.

### Comparative Trade-Offs for Product Owner Determination:
- **Option 1 (Fixed-Point String e.g. `"1900.50"`):**
  - *Pros:* Immune to JSON float representation differences; guarantees exact string scale formatting in payloads.
  - *Cons:* Requires modifying the existing React Native client (`frontend/mobile/src/`) to parse strings before performing calculations or formatting.
- **Option 2 (Decimal Numeric e.g. `1900.50` with strict backend scale validation):**
  - *Pros:* Fully compatible with existing React Native code in `frontend/mobile/` without client refactoring.
  - *Cons:* Client must use integer cents or format numbers (`.toFixed(2)`) to avoid intermediate float artifacts.

### Scope and Governance Isolation:
- **Isolation Confirmed:** The experiment was executed strictly in `sandbox/hermes-spike/test_money_serialization.js`. **Zero modifications were made to React Native production code (`frontend/mobile/`).**
- **Test Boundary:** Milestone 1 backend unit tests (`backend/tests/test_money_validation.py`) validate internal Python `Decimal` scale and in-memory schema validation behavior only. They do not claim to verify HTTP 422 API responses (which are API-level tests reserved for endpoint integration in later milestones) or actual PostgreSQL storage boundaries.
- **Decision Status:** ADR-0006 is **not decided**. It remains `PROPOSED — UNDECIDED (OWNER DECISION REQUIRED BEFORE MILESTONE 5)` and will be decided by the Product Owner before **Milestone 5 (Checkout Implementation)**.

---

## 4. Current Decision Status & Governance Gate

- **Status:** `PROPOSED — UNDECIDED (OWNER DECISION REQUIRED BEFORE MILESTONE 5)`.
- **No Format Selected:** The Product Owner has not selected either Option 1 (String) or Option 2 (Number). Neither JSON representation is adopted into the canonical API contract.
- **Milestone 1 Scope Fulfilled:** The research spike and empirical trade-off analysis are complete. Milestone 1 backend types enforce two-decimal scale (`scale <= 2`) and Decimal parsing in Python without constraining future JSON serialization to either format. Formal determination remains scheduled before Milestone 5 (Checkout Implementation).
