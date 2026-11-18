# LumaPOS — Backend Implementation Plan & Engineering Roadmap (Revision 2)

**Document Identifier:** `docs/LUMAPOS_BACKEND_IMPLEMENTATION_PLAN.md`  
**Revision:** 2.0 (Milestone 0 Closure & Engineering Alignment)  
**Target Workspace:** `E:\pos system by bitneks`  
**Approved Framework:** FastAPI (Python 3.12+)  
**Approved Database:** PostgreSQL 18  
**Canonical Base Specification:** `docs/LUMAPOS_BACKEND_REQUIREMENTS.md` (v2.2.3 — FROZEN; SHA-256: `03BA9BBA7A4F27047F5C402A5214DD2581A65525878EC6A0EBA2AED8904279C3`)  
**Proposed Candidate Specification:** `docs/LUMAPOS_BACKEND_REQUIREMENTS_v2.2.4_CANDIDATE.md` (Proposed — Pending Owner Approval)  
**Proposed Technical Addendum:** `docs/LUMAPOS_REQUIREMENTS_V2.2.4_ADDENDUM.md` (Proposed — Pending Owner Adoption; SC-01 through SC-19)  
**Architecture Style:** Modular Monolith with Clean Use Case Orchestration  
**Date:** 2026-11-16  

---

## 1. Architectural Principles & Invariants

LumaPOS backend is engineered as a clean, performant, transaction-safe **modular monolith** optimized for single-counter retail operations.

### 1.1. Module Dependency Direction & Orchestration Layer (SC-01)
Strict inward dependency direction is enforced:
$$\text{API Endpoints (Routers)} \longrightarrow \text{Use Cases (`app/use_cases/`)} \longrightarrow \text{Domain Services / Repositories} \longrightarrow \text{SQLAlchemy Models}$$

- **API Routers (`app/api/v1/endpoints/`):** Pure transport mapping. Handles HTTP request deserialization, status codes, and response serialization. Routers never execute raw SQL, never manage database transactions, and never coordinate multiple services.
- **Use Cases (`app/use_cases/`):** Primary business orchestration layer. Coordinates domain operations, validates business rules across aggregates, and manages transaction lifecycles.
- **Domain Services (`app/services/`):** Stateless business logic modules (e.g. `StockMutationService`, `PricingService`, `IdempotencyService`).
- **Repositories (`app/repositories/`):** Encapsulated database access using SQLAlchemy 2.0 async select/insert expressions.

### 1.2. Transaction Ownership & Unit of Work (`apply_within(uow)`) (SC-02)
- Exactly one **Unit of Work** (`uow`) wrapping an active `AsyncSession` transaction is owned by the outermost use case.
- Domain services are passed the active unit of work:
  ```python
  await stock_service.apply_within(uow, product_id=pid, delta=qty_delta, ...)
  ```
- Domain services must **never** call `commit()` or `rollback()` independently.

### 1.3. Explicit Monetary Constants & Precision Rules (SC-04, SC-05)
- Explicit boundary constants distinguishing input limits from database storage limits:
  ```python
  MAX_INPUT_MONEY = Decimal("99999999.99")      # Maximum single input: 99,999,999.99 (99.99 million)
  MIN_INPUT_MONEY = Decimal("0.00")             # Minimum single price input: 0.00
  MAX_DATABASE_MONEY = Decimal("9999999999.99") # Maximum storage in NUMERIC(12,2): 9,999,999,999.99 (9.99 billion)
  MIN_DATABASE_MONEY = Decimal("-9999999999.99")# Minimum database storage limit: -9,999,999,999.99
  MAX_QUANTITY_INPUT = 10000                    # Maximum units per line item
  ```
- **Provisional Engineering Guardrail Classification:** `MAX_INPUT_MONEY`, `MIN_INPUT_MONEY`, and `MAX_QUANTITY_INPUT` are explicitly classified as **provisional engineering guardrails** derived from proposed requirements (MATH-01 in v2.2.3 §3.2). They serve to protect against arithmetic overflow and non-negative unit price corruption at the technical schema boundary, but are **not owner-approved commercial policies**.
- **Input Bounds:** Individual client monetary inputs exceeding `MAX_INPUT_MONEY` are rejected at the Pydantic schema validation boundary with `HTTP 422 Unprocessable Entity`.
- **Scale Enforcement:** Pydantic rejects incoming numbers with $> 2$ decimal places with `HTTP 422` (no silent rounding).
- **Arithmetic Rules:** All monetary computations strictly use Python `decimal.Decimal` initialized from strings or integers; IEEE-754 binary floating-point numbers (`float`) are strictly prohibited; reject `NaN` and `Infinity`.
- **Pre-Persistence Validation of All Calculated Values:** Every calculated financial value must be validated independently before SQL execution:
  $$\text{MIN\_DATABASE\_MONEY} \le \text{calculated\_value} \le \text{MAX\_DATABASE\_MONEY}$$
  This validation applies to:
  - Individual sale-line totals (`line_total = quantity * unit_sale_price`)
  - Individual sale-line costs (`line_cost = quantity * unit_cost_price`)
  - Individual sale-line gross profits (`line_gross_profit = line_total - line_cost`)
  - Sale subtotals
  - Discounts, when defined
  - Taxes, when defined
  - Final sale totals (`total_amount = sum(line_total)`)
  - Final sale costs (`total_cost = sum(line_cost)`)
  - Final gross profits (`gross_profit = total_amount - total_cost`)
  - Any persisted monetary aggregates.
- **Independent Validation Invariant:** Valid inputs do not guarantee a valid aggregate. Any calculated value exceeding `MAX_DATABASE_MONEY` (`9,999,999,999.99`) or less than `MIN_DATABASE_MONEY` is rejected with `HTTP 422` prior to SQL execution, preventing an unhandled database overflow.
- No arbitrary lower business cap is introduced. ADR-0006 (money JSON representation) remains undecided pending owner determination before Milestone 5.

### 1.4. Network Security & Development Deployment Boundaries
To prevent unauthorized network exposure during development:
- **Local Development:** Default strictly to `localhost` access (`127.0.0.1`). Zero public internet exposure.
- **CORS Configuration Guard:** In local development, `allow_origins = ["*"]` is permitted for rapid prototyping; however, combining wildcard CORS with `allow_credentials = True` is a **production configuration concern**. Explicit allowed origins (`settings.allowed_origins` from environment) must be configured and enforced prior to authenticated browser or web-client access.
- **Isolated Integration Testing:** Access permitted exclusively within an explicitly isolated physical test environment. Zero real customer data or production credentials. Permitted client devices, network scope, and temporary testing purpose must be documented.
- **Temporary LAN Testing:** Must have an explicitly documented and owner-accepted testing policy before enabling network access. Do not imply that every device on an unrestricted LAN may access the backend. No router port forwarding or public exposure.
- **Production Deployment:** Production store deployment mandates formal resolution of DEC-02 (Authentication) and implementation of TLS (HTTPS) via reverse proxy (Caddy/Nginx) with physical network isolation before external device exposure. Unauthenticated APIs are strictly prohibited in production.

---

## 2. Directory Layout & Module Structure

```text
backend/
├── app/
│   ├── main.py                     # FastAPI app factory, CORS, exception handlers, lifespan
│   ├── api/
│   │   ├── deps.py                 # AsyncSession and UnitOfWork dependency injection
│   │   └── v1/
│   │       ├── router.py           # Master v1 router aggregating all sub-routers
│   │       └── endpoints/
│   │           ├── health.py       # GET /api/v1/health, GET /health
│   │           ├── products.py     # Product CRUD & stock adjustment stepper
│   │           ├── categories.py   # Category CRUD
│   │           ├── checkout.py     # POST /api/v1/checkout
│   │           ├── sales.py        # GET /api/v1/sales, GET /api/v1/sales/{id}
│   │           ├── analysis.py     # GET /api/v1/analysis
│   │           └── settings.py     # GET/PUT /api/v1/settings, POST /api/v1/settings/logo
│   ├── use_cases/                  # Business orchestration layer (SC-01)
│   │   ├── __init__.py
│   │   ├── checkout_use_case.py    # Multi-product lock, stock deduction, sale insertion
│   │   ├── stock_use_case.py       # Stock stepper & zero-delta no-op orchestration
│   │   ├── product_use_case.py     # Product create with atomic INITIAL_STOCK movement
│   │   ├── category_use_case.py    # Category deletion & RESTRICT verification
│   │   └── analytics_use_case.py   # Timezone aggregation & profit reporting
│   ├── core/
│   │   ├── config.py               # Pydantic Settings (.env, DATABASE_URL, CORS)
│   │   ├── database.py             # async_engine, async_sessionmaker, Base
│   │   ├── uow.py                  # SqlAlchemyUnitOfWork implementation
│   │   ├── constants.py            # MAX_INPUT_MONEY, MAX_DATABASE_MONEY
│   │   └── exceptions.py           # Custom POS domain exceptions & HTTP handlers
│   ├── models/                     # SQLAlchemy 2.0 declarative database models
│   │   ├── __init__.py             # Exports all SQLAlchemy models
│   │   ├── settings.py             # ShopSettings model
│   │   ├── category.py             # Category model
│   │   ├── product.py              # Product model
│   │   ├── sale.py                 # Sale & SaleItem models
│   │   └── stock_movement.py       # StockMovement model
│   ├── repositories/               # Data access layer
│   │   ├── __init__.py
│   │   ├── product_repo.py         # Product queries with FOR UPDATE
│   │   ├── sale_repo.py            # Sale & SaleItem queries & inserts
│   │   └── stock_repo.py           # StockMovement queries & inserts
│   ├── schemas/                    # Pydantic v2 request/response schemas
│   │   ├── __init__.py
│   │   ├── common.py               # StrictMoney (scale <= 2), Pagination
│   │   ├── settings.py             # Settings schemas
│   │   ├── category.py             # Category schemas
│   │   ├── product.py              # Product schemas
│   │   ├── stock.py                # Stock stepper schemas
│   │   ├── checkout.py             # Itemized checkout schemas
│   │   ├── sale.py                 # Sale query & detail schemas
│   │   └── analysis.py             # Analytics & reporting schemas
│   └── services/                   # Stateless domain services
│       ├── __init__.py
│       ├── stock_mutation_service.py # Stock adjustment & movement record logic
│       ├── idempotency_service.py    # SHA-256 payload canonicalization
│       └── pricing_service.py        # Decimal arithmetic, tax & discount logic
├── alembic/                        # Database migration scripts
│   ├── env.py                      # Async migration runner (run_sync)
│   ├── script.py.mako              # Migration template
│   └── versions/                   # Versioned migration scripts
├── tests/                          # Automated test suite
│   ├── conftest.py                 # Async test fixtures, test DB container/setup
│   ├── test_health.py              # Health check tests
│   ├── test_money_validation.py    # Pydantic scale & boundary tests
│   ├── test_serialization_spike.py # M1 Hermes JSON serialization spike
│   ├── test_categories.py          # Category lifecycle & restriction tests
│   ├── test_products.py            # Product CRUD, SKU uniqueness, soft delete tests
│   ├── test_stock.py               # Stepper, zero-delta, movement trigger tests
│   ├── test_checkout.py            # Itemized checkout, idempotency, locking, overflow tests
│   ├── test_deadlock_retry.py      # Bounded deadlock retry tests
│   ├── test_sales.py               # Sale query & detail tests
│   └── test_analysis.py            # Analytics aggregations & timezone tests
├── .env.example                    # Environment template
├── pyproject.toml                  # Python package & tool configuration
├── requirements.txt                # Pinned production dependencies
└── README.md                       # Setup, migration, and run instructions
```

---

## 3. Implementation Milestones

### Milestone 0: Documentation Closure, Consistency Audit & Governance Sign-off
- **Scope:** Complete consistency pass across all documentation, freeze canonical specification v2.2.3, prepare proposed v2.2.4 candidate and Technical Addendum, establish Owner Decision Register, prepare standalone ADRs, and prepare M0 Sign-off Checklist.
- **Dependencies:** None.
- **Deliverables:**
  - `docs/LUMAPOS_BACKEND_REQUIREMENTS.md` (v2.2.3 Frozen; SHA-256: `03BA9BBA7A4F27047F5C402A5214DD2581A65525878EC6A0EBA2AED8904279C3`)
  - `docs/LUMAPOS_BACKEND_REQUIREMENTS_v2.2.4_CANDIDATE.md` (Proposed Candidate — Pending Owner Approval)
  - `docs/LUMAPOS_REQUIREMENTS_V2.2.4_ADDENDUM.md` (Proposed Technical Addendum — SC-01 through SC-19)
  - `docs/LUMAPOS_OWNER_DECISION_REGISTER.md`
  - `docs/LUMAPOS_M0_SIGNOFF_CHECKLIST.md`
  - `docs/LUMAPOS_BACKEND_IMPLEMENTATION_PLAN.md` (Revision 2)
  - `docs/LUMAPOS_FINAL_AUDIT_RND_AND_DEVELOPMENT_READINESS.md`
  - `docs/architecture/ADR-0004-stock-mutation-enforcement.md`
  - `docs/architecture/ADR-0006-money-representation.md`
- **Definition of Done:** Documentation internally consistent; zero contradictory claims; owner review checklist prepared.
- **Authorization Boundary:** **Milestone 1 is strictly NOT authorized until explicit Product Owner sign-off is recorded on Checklist items M0-03 and M0-05.**
- **Explicit Exclusions:** Code generation, database execution.

---

### Milestone 1: FastAPI Project Bootstrap & ADR-0006 Serialization Experiment (Database-Free) — `[ACCEPTED & ADMINISTRATIVELY CLOSED]`

**Status:** `ACCEPTED & ADMINISTRATIVELY CLOSED` (Product Owner Acceptance: 2026-11-16)  
**Governance Qualifications Recorded on Closure:**
1. **Provisional Engineering Guardrails:** `MAX_INPUT_MONEY` (`Decimal("99999999.99")`), `MIN_INPUT_MONEY` (`Decimal("0.00")`), and `MAX_QUANTITY_INPUT` (`10000`) are explicitly classified as provisional engineering guardrails derived from proposed requirements, not owner-approved commercial policies.
2. **ADR-0006 Serialization Experiment:** Executed via Node.js v24.13.0 with Google V8 engine (as a proxy for client JavaScript double precision, as standalone Hermes was not installed on host PATH). JavaScript IEEE-754 numeric equality is distinguished from exact decimal fidelity (where JSON numbers strip trailing zero scale).
3. **ADR-0006 Undecided:** ADR-0006 remains `PROPOSED — UNDECIDED`. Neither fixed-point string nor decimal numeric wire representation is adopted into the canonical API contract at M1; formal determination is deferred to Milestone 5.
4. **CORS Configuration Guard:** Wildcard CORS (`"*"`) with `allow_credentials=True` is recorded as a development-only configuration. Explicit allowed origins must be configured prior to authenticated browser access.
5. **Database & Frontend Boundaries:** 100% verified. Zero database connections or migrations created; `frontend/mobile/` is completely untouched.

Milestone 1 was executed in two independent, decoupled tracks:

#### Track 1.1: Backend Project Bootstrap (FastAPI / Database-Free)
- **Scope:** Scaffold the Python 3.12+ virtual environment, install pinned dependencies, configure Pydantic Settings, configure structured logging, create authorized health check endpoint (`GET /health`), implement strict two-decimal scale Pydantic monetary types (SC-05), and establish the backend unit test suite.
- **Decoupled Business Decisions:** Does **not** require DEC-02 (Auth), DEC-03 (Offline), DEC-05 (Tax), DEC-08 (Custom Cost), or DEC-09 (Payment Methods) approval.
- **Delivered Backend Files:**
  - `backend/app/main.py`
  - `backend/app/core/config.py`
  - `backend/app/core/constants.py`
  - `backend/app/core/exceptions.py`
  - `backend/app/schemas/common.py`
  - `backend/app/api/v1/endpoints/health.py`
  - `backend/pyproject.toml`
  - `backend/requirements.txt`
  - `backend/.env.example`
  - `backend/tests/test_health.py`
  - `backend/tests/test_money_validation.py`
- **Acceptance Tests:**
  - `GET /health` and `GET /api/v1/health` return `HTTP 200 OK` with `{"status": "healthy"}` (verified; 3 tests pass).
  - Pydantic schema validation raises `ValidationError` on inputs with $> 2$ decimal places (verified).
  - Monetary validation suite (`test_money_validation.py`) enforces strict Python `Decimal` string initialization and scale boundaries without deciding ADR-0006 (verified; 9 tests pass). Total suite: 12/12 passing.
- **Monetary Test Boundary:** M1 monetary validation tests (`test_money_validation.py`) are **Python-level unit tests only**. They validate agreed Python `Decimal` input scale and schema validation behavior (raising `ValidationError` on invalid scale), but **do not claim to verify actual PostgreSQL storage boundaries** because Milestone 1 has zero database connection and zero database migrations. M1 unit tests do not test HTTP 422 status codes (labeled strictly as API-level tests for subsequent milestone endpoint suites), do **not** decide ADR-0006, do not introduce an unapproved JSON wire format, and do not invent unresolved monetary business limits.
- **Strict Frontend Boundary:** **Zero modifications to existing React Native mobile application code** (`frontend/mobile/`).
- **Strict Database Boundary:** Zero database connection, zero migrations, zero database models.

#### Track 1.2: ADR-0006 JavaScript / Node.js (V8) Serialization Experiment (Separately Tracked Deliverable)
- **Scope:** An isolated, non-invasive client experimentation script to evaluate fixed-point string (e.g. `"1900.00"`) vs. decimal numeric (e.g. `1900.00`) parsing and round-trip fidelity inside the JavaScript runtime environment.
- **Deliverables:**
  - Results recorded directly into Section 3 of `docs/architecture/ADR-0006-money-representation.md` (Spike findings and trade-offs documented)
  - `sandbox/hermes-spike/test_money_serialization.js` (Standalone experiment harness script executed via Node.js v24.13.0 V8)
- **Strict Boundary:** The experiment executed in a standalone scratch/sandbox harness with zero modifications to existing frontend screens or active API endpoints. Findings are submitted for Product Owner review to decide ADR-0006 prior to Milestone 5 (Checkout).
- **Definition of Done:** Completed and accepted.

---

### Milestone 2: PostgreSQL 18 Database Engine, Migrations & Role Foundation — `[AUTHORIZED & IN PROGRESS — FOUNDATION IMPLEMENTED]`

**Status:** `AUTHORIZED & IN PROGRESS` (Authorized by Product Owner: 2026-11-16)  
**Verified Host Environment:** PostgreSQL 18.6 (`C:\Program Files\PostgreSQL\18\bin\psql.exe`, service `postgresql-x64-18` active on port `5433`).

#### Implementation Progress & Track Status:
1. **Track 2.1 — Connection Foundation:** `PASS`. SQLAlchemy stable 2.0 series (`sqlalchemy>=2.0.30,<2.1.0`), `asyncpg>=0.29.0`, and `alembic>=1.13.0` explicitly declared in `pyproject.toml` and `requirements.txt` (F-01). Connection pool settings validated with strict positive bounds (F-07). Async engine lazy initialization and disposal verified.
2. **Track 2.2 — Health vs. Readiness:** `PASS`. Preserved unversioned `/health` and versioned `/api/v1/health` as pure process health checks. Fixed `/ready` and `/api/v1/ready` readiness probe so `asyncio.wait_for(..., timeout=3.0)` encloses the entire operation (connection acquisition, execution, and release), verified by regression test (F-02).
3. **Track 2.3 — Alembic Foundation:** `PASS`. Enforced mandatory explicit `DATABASE_ADMIN_URL` for migration execution, blocking silent fallback to runtime credentials (F-04). Configured dynamic `sys.path` prepending in `env.py` and anchored script location in `alembic.ini` for reliable root and backend invocation (F-05).
4. **Track 2.4 — Roles & Privileges:** `PASS (CODE COMPLETE)`. Prerequisite database verification guard added to `bootstrap_roles.sql` and provisioning order documented in `scripts/README.md` (F-06). Live superuser execution pending local credential provision.
5. **Track 2.5 — Backup & Restore Drill:** `PASS WITH QUALIFICATIONS`. Custom format (`-Fc`) procedure documented targeting temporary verification DB; live drill execution pending local admin credentials.
6. **Track 2.6 — Automated Testing:** `PASS (41/41 PASSING)`. 41 unit/mock/config tests passing (12 M1 tests, 29 M2 tests). Live PostgreSQL 18 integration tests remain blocked pending administrator password configuration.

> [!WARNING]
> **Live Integration Blocker:** Live execution against local PostgreSQL 18.6 service on port 5433 requires the local superuser password (scram-sha-256 authentication). Once credentials are provided in `.env`, live role bootstrapping, migrations, and integration drills can proceed.

- **Scope:** Configure asynchronous SQLAlchemy 2.0 engine with `asyncpg`, connection pooling, Unit of Work pattern (`uow.py`), Alembic migration runner (`env.py`), PostgreSQL role separation (`lumapos_admin` vs `lumapos_app`), all 6 database tables, indexes, CHECK constraints, immutability triggers (`trg_sales_immutable`, `trg_sale_items_immutable`, `trg_stock_movements_immutable`), and execute the **M2 Stock Mutation Enforcement Proof of Concept** (SC-10 / ADR-0004).
- **Prerequisites:** Milestone 1; running PostgreSQL 18 instance; authorization of SC-18 role model.
- **Expected Files:**
  - `backend/app/core/database.py`
  - `backend/app/core/uow.py`
  - `backend/app/models/*.py`
  - `backend/alembic/env.py`
  - `backend/alembic/versions/001_initial_schema.py`
  - `backend/tests/conftest.py`
- **Dependencies:** Milestone 1, PostgreSQL 18.
- **ADR-0004 PoC Execution Scope:**
  - Evaluate both actual architectural alternatives against live PostgreSQL 18:
    - **Option A — Database-Enforced Stock/Ledger Consistency:** Application uses single-writer stock mutation architecture. A PostgreSQL deferred constraint trigger validates consistency between product stock adjustments and `stock_movements` rows at transaction commit (`INITIALLY DEFERRED`). Enforces consistency against application DML (noting that superuser operations and DDL remain distinct administrative boundaries; not described as absolutely tamper-proof).
    - **Option B — Restricted `SECURITY DEFINER` Stock Mutation:** Direct `UPDATE` on `products.stock` is revoked from `lumapos_app`. Stock mutations occur strictly via `fn_mutate_product_stock(...)` owned by `lumapos_admin` with strictly restricted search path (`SET search_path = pg_catalog, public`), schema-qualified references, and execute permissions granted only to `lumapos_app` (`ALL` revoked from `PUBLIC`).
  - Explicit test cases required:
    1. Initial product creation with zero stock.
    2. Initial product creation with nonzero stock and corresponding `INITIAL_STOCK` movement.
    3. Updating existing product stock with matching valid movement.
    4. Updating existing stock without a matching movement (assert rollback/exception).
    5. Creating a movement record without modifying product stock (assert rollback/exception).
    6. Multiple stock updates and movements for the same product within a single transaction.
    7. Full transaction rollback behavior upon error.
    8. Concurrent transactional updates and locking contention.
    9. Trigger execution timing and deferred constraint validation under load.
    10. Runtime-role (`lumapos_app`) direct SQL update bypass attempts (assert rejected).
- **Acceptance Tests:**
  - Alembic `upgrade head` generates all 6 tables and `sale_number_seq`.
  - Direct SQL test verifying `UPDATE` and `DELETE` on `sales`, `sale_items`, and `stock_movements` are rejected by triggers.
  - Role test verifying `lumapos_app` cannot modify schema or drop tables.
  - Recorded test evidence of all 10 ADR-0004 PoC test cases documented directly in `docs/architecture/ADR-0004-stock-mutation-enforcement.md`.
- **Definition of Done:** Schema migration applies cleanly; immutability triggers verified; PoC documented for owner review. ADR-0004 remains `PROPOSED — OWNER/LEAD DECISION REQUIRED`.
- **Explicit Exclusions:** HTTP business endpoints.

---

### Milestone 3: Categories & Product Catalog Management APIs
- **Scope:** Implement full catalog CRUD for `/api/v1/categories`, `/api/v1/products`, and `/api/v1/settings`. Enforce case-insensitive uniqueness, soft deletion (`is_active = FALSE`), SKU uniqueness (`uq_products_sku_upper`), category deletion referential protection (`ON DELETE RESTRICT`), and **atomic coordination of product creation with `INITIAL_STOCK` movements** (SC-03).
- **Expected Files:**
  - `backend/app/schemas/category.py`
  - `backend/app/schemas/product.py`
  - `backend/app/schemas/settings.py`
  - `backend/app/repositories/product_repo.py`
  - `backend/app/use_cases/category_use_case.py`
  - `backend/app/use_cases/product_use_case.py`
  - `backend/app/api/v1/endpoints/categories.py`
  - `backend/app/api/v1/endpoints/products.py`
  - `backend/app/api/v1/endpoints/settings.py`
  - `backend/tests/test_categories.py`
  - `backend/tests/test_products.py`
- **Dependencies:** Milestone 2.
- **Acceptance Tests:**
  - Creating category with duplicate case-insensitive name returns `HTTP 409 Conflict`.
  - Deleting category with linked products returns `HTTP 409 Conflict`; deleting empty category returns `HTTP 204 No Content`.
  - Creating product with stock $> 0$ atomically inserts product and `INITIAL_STOCK` movement row in a single UoW transaction (SC-03).
  - Omitted SKU generates collision-resistant `SKU-YYYYMMDD-XXXXX` (SC-13).
- **Definition of Done:** All catalog endpoints return correct status codes; full test coverage for edge cases and conflicts.
- **Explicit Exclusions:** Stock updates, checkout transactions.

---

### Milestone 4: Stock Mutation Service & Inventory Stepper API
- **Scope:** Implement `StockMutationService` and `PUT /api/v1/products/{id}/stock` using `StockUseCase`. Support concurrency-safe stock count corrections with pessimistic row locking (`SELECT ... FOR UPDATE`), **zero-delta no-op handling** (SC-11), and automated append-only `stock_movements` audit logging under the owner-approved ADR-0004 model.
- **Prerequisites:** Explicit Product Owner / Lead selection of ADR-0004 enforcement model (Option A vs Option B) based on Milestone 2 PoC results.
- **Expected Files:**
  - `backend/app/schemas/stock.py`
  - `backend/app/services/stock_mutation_service.py`
  - `backend/app/use_cases/stock_use_case.py`
  - `backend/app/repositories/stock_repo.py`
  - `backend/app/api/v1/endpoints/products.py` (stepper route)
  - `backend/tests/test_stock.py`
- **Dependencies:** Milestone 3, ADR-0004 owner decision.
- **Acceptance Tests:**
  - Stepper request with `stock == current_stock` returns `HTTP 200 OK` with `"Stock unchanged"` and creates zero movement records (SC-11).
  - Stepper adjustment with delta updates stock and inserts `COUNT_CORRECTION` movement record.
  - Negative stock values rejected with `HTTP 422`.
- **Definition of Done:** Stepper operates safely under concurrent load; zero-delta verified as no-op.
- **Explicit Exclusions:** Checkout engine.

---

### Milestone 5: Transactional Checkout Engine & Sales History
- **Scope:** Implement `POST /api/v1/checkout`, `GET /api/v1/sales`, and `GET /api/v1/sales/{id}` using `CheckoutUseCase`. Enforce mandatory itemized schema, deterministic ascending product row locking (`ORDER BY id ASC FOR UPDATE`, SC-06), duplicate product quantity aggregation (SC-07), stock deduction via `StockMutationService.apply_within(uow)` (SC-02), non-truncating sale number generation (`sale_number_seq`, SC-12), and pre-insertion monetary overflow validation against exact `MAX_DATABASE_MONEY = Decimal("9999999999.99")` (SC-04).
- **Prerequisites & Unresolved Gates:** Checkout implementation **cannot proceed** while its mandatory unresolved owner decisions remain open: DEC-03 (Offline), DEC-05 (Tax), DEC-08 (Custom Cost), DEC-09 (Payment Methods), and ADR-0006 (Money Format).
- **Expected Files:**
  - `backend/app/schemas/checkout.py`
  - `backend/app/schemas/sale.py`
  - `backend/app/use_cases/checkout_use_case.py`
  - `backend/app/repositories/sale_repo.py`
  - `backend/app/api/v1/endpoints/checkout.py`
  - `backend/app/api/v1/endpoints/sales.py`
  - `backend/tests/test_checkout.py`
  - `backend/tests/test_sales.py`
- **Dependencies:** Milestone 4, DEC-03, DEC-05, DEC-08, DEC-09, ADR-0006.
- **Acceptance Tests:**
  - Unitemized or empty cart rejected with `HTTP 422`.
  - Insufficient stock rolls back entire transaction and returns `HTTP 409 Conflict`.
  - Duplicate product lines in cart aggregate quantities correctly while retaining separate line item snapshots.
  - Calculation producing total $> 9,999,999,999.99$ rejected with `HTTP 422` overflow warning before SQL execution (rejecting $> \text{MAX\_DATABASE\_MONEY}$).
  - Sale number generated using non-truncating format `f"SALE-{date}-{seq:06d}"`.
- **Definition of Done:** Checkout engine completes itemized sales transactionally; sales query endpoints return complete historical snapshots.
- **Explicit Exclusions:** Retries on deadlock, external card processing.

---

### Milestone 6: Checkout Idempotency, Concurrency & Bounded Retry Engine
- **Scope:** Implement transaction-scoped two-integer advisory locking (`pg_advisory_xact_lock(104, key_hash)` using dedicated namespace integer `104` and signed 32-bit big-endian SHA-256 hash of the 64-character idempotency key, SC-08), existing record lookup before product row locks, SHA-256 canonical payload hashing (with client-supplied `unit_cost_price` normalized to `null` for catalog items, H-6), and **bounded deadlock retry logic** (SC-15) for `POST /api/v1/checkout`.
- **Mandatory Execution Sequence:**
  1. Validate client `idempotency_key` (length $\le 64$).
  2. Compute signed 32-bit big-endian key hash: `int.from_bytes(hashlib.sha256(key.encode("utf-8")).digest()[:4], byteorder="big", signed=True)`.
  3. Acquire advisory lock `pg_advisory_xact_lock(104, key_hash)`.
  4. Query database for existing sale by **exact string** `idempotency_key`.
  5. If existing: return committed sale on matching payload hash; return `HTTP 409` on mismatch.
  6. Only if key is new, acquire row locks in strict ascending ID order (`ORDER BY id ASC FOR UPDATE`).
  7. Validate stock and execute checkout.
  8. Persist sale, sale items, stock movements, and idempotency record atomically.
  9. Retain unique constraint `uq_sales_idempotency` as final race-condition safeguard.
- **Prerequisites:** Owner approval of SC-15 retry policy.
- **Expected Files:**
  - `backend/app/services/idempotency_service.py`
  - `backend/app/core/retry.py` (Deadlock retry decorator / runner)
  - `backend/tests/test_deadlock_retry.py`
  - `backend/tests/test_idempotency.py`
- **Dependencies:** Milestone 5, SC-15 approval.
- **Acceptance Tests:**
  - Identical request replay with matching `idempotency_key` and matching payload returns `HTTP 200 OK` with existing sale and zero additional stock deductions.
  - Replay with matching key but altered payload returns `HTTP 409 Conflict`.
  - Validate that catalog items (`is_custom = FALSE`) with client-supplied `unit_cost_price` are normalized to `null` before computing the canonical payload hash, asserting identical hashes on replay (H-6).
  - Advisory lock serializes concurrent requests for identical key; hash collisions safely serialize without false conflicts.
  - Simulated `SQLSTATE 40P01` deadlock triggers up to 3 retries (4 total attempts) with randomized exponential jitter before returning controlled `HTTP 503`.
  - Non-deadlock errors (`55P03`, integrity errors) fail immediately without retry.
- **Definition of Done:** Idempotency and concurrency engine verified under parallel load.
- **Explicit Exclusions:** Distributed caches.

---

### Milestone 7: Analytics Aggregation & Timezone Reporting
- **Scope:** Implement `GET /api/v1/analysis` using `AnalyticsUseCase`. Support store wall-clock timezone conversion (`shop_settings.timezone`), Net Sales, Transactions, Average Bill, category share calculations, weekly aggregation buckets, and partial gross profit completeness flagging (`gross_profit_is_complete = FALSE` when custom items have unknown cost).
- **Expected Files:**
  - `backend/app/schemas/analysis.py`
  - `backend/app/use_cases/analytics_use_case.py`
  - `backend/app/api/v1/endpoints/analysis.py`
  - `backend/tests/test_analysis.py`
- **Dependencies:** Milestone 3 (store settings / timezone) and Milestone 5 (sales transactions).
- **Acceptance Tests:**
  - Aggregation correctly converts UTC timestamps to store timezone (`Asia/Karachi`) before applying date boundaries.
  - Sales containing unknown-cost custom items report `gross_profit_is_complete = false` and output count of uncosted items.
  - Category breakdown groups unassigned custom items under `'Custom Items / Services'` and uncategorized catalog items under `'Uncategorized'`.
- **Definition of Done:** Analytics queries match verified financial formulas.
- **Explicit Exclusions:** PDF export, background cron jobs.

---

### Milestone 8: Optional Store Logo Upload
- **Scope:** Implement optional store logo upload (`POST /api/v1/settings/logo`, `multipart/form-data`, SC-17) with MIME validation (PNG, JPEG, WebP), file size limit ($2\text{ MB}$), and disk storage path persistence in `shop_settings.logo_url`. Note: Core settings CRUD (`GET /api/v1/settings`, `PUT /api/v1/settings`) is established in Milestone 3 to ensure store timezone is available for Milestone 7 analytics.
- **Status Note:** Company logo upload remains strictly optional if the product owner has not mandated it as a first-release requirement.
- **Expected Files:**
  - `backend/app/api/v1/endpoints/settings.py` (logo upload route)
  - `backend/tests/test_logo_upload.py`
- **Dependencies:** Milestone 3.
- **Acceptance Tests:**
  - Valid image upload persists file to media directory and updates `logo_url`.
  - Disallowed file types (e.g. `.exe`, `.svg`) or files $> 2\text{ MB}$ rejected with `HTTP 422`.
- **Definition of Done:** Settings logo upload operates securely.
- **Explicit Exclusions:** External cloud object storage (S3).

---

### Milestone 9: React Native Mobile Client Integration & Verification
- **Scope:** Reconcile React Native mobile application (`frontend/mobile/src/`) with `/api/v1` backend endpoints. Accurately addresses all verified mobile client gaps identified in Requirements §12: update `api.js` base URL, update `RegisterScreen.jsx` to pass itemized cart, UUIDv4 idempotency keys, and dynamic categories, update `InventoryScreen.jsx` to use category picker with integer `category_id` and collision-resistant SKUs, connect `AnalysisScreen.jsx` live endpoint, wire `ProfileScreen.jsx` logo upload, and integrate peripheral hardware (printers and scanners) per DEC-04 determination.
- **Prerequisites:** Owner decision on DEC-04 (Hardware Peripherals). Temporary LAN testing requires an explicitly documented and owner-accepted testing policy before enabling network access.
- **Expected Files (Frontend):**
  - `frontend/mobile/src/services/api.js` (base URL update to `/api/v1` and itemized payload)
  - `frontend/mobile/src/screens/RegisterScreen.jsx` (itemized cart + UUIDv4 idempotency key + dynamic category loading)
  - `frontend/mobile/src/screens/InventoryScreen.jsx` (category picker dropdown with integer `category_id` + collision-resistant SKU)
  - `frontend/mobile/src/screens/AnalysisScreen.jsx` (connect live `/api/v1/analysis` endpoint)
  - `frontend/mobile/src/screens/ProfileScreen.jsx` (connect store logo upload to `POST /api/v1/settings/logo`)
- **Dependencies:** Milestone 8, DEC-04, isolated local Wi-Fi test environment with owner testing policy.
- **Acceptance Tests:**
  - Cashier adds catalog items and custom items to cart and taps checkout: sale succeeds, inventory decrements, and cart resets.
  - Cashier taps inventory stepper: stock increments/decrements with optimistic UI update and server persistence.
  - Analysis tab displays real live net sales and category shares matching database.
  - Profile screen allows uploading store logo to backend with receipt preview.
  - Register screen displays dynamically fetched categories from `/api/v1/categories`.
  - Inventory screen category picker assigns correct integer `category_id`.
- **Definition of Done:** Mobile app communicates seamlessly with FastAPI backend over isolated test network.

---

### Milestone 10 / Production-Readiness Gate (PG-1): Security Hardening & Deployment
- **Scope:** Production environment hardening, Uvicorn systemd unit / Docker container setup, PostgreSQL backup automation (`pg_dump` cron), log rotation, and final deployment verification. Production deployment cannot bypass security and owner-decision gates: mandates DEC-02 authentication enforcement and TLS reverse proxy (HTTPS) configuration before any store device exposure.
- **Prerequisites:** Milestones 1–9; owner decision on DEC-02 (Authentication) and TLS / LAN Network Security.
- **Expected Files:**
  - `backend/Dockerfile`
  - `backend/docker-compose.yml`
  - `backend/scripts/backup.sh`
- **Dependencies:** Milestones 1–9, DEC-02, TLS policy.
- **Acceptance Tests:**
  - Server auto-restarts upon reboot; database restores cleanly from automated backup dump.
  - End-to-end checkout test executed from physical Android device over secure network.
- **Definition of Done:** Production-ready single-counter deployment documented, hardened, and verified under formal owner sign-off.

---

*Implementation Plan Revision 2 establishes the complete engineering sequence from M0 through M10 and Production Gate PG-1.*
