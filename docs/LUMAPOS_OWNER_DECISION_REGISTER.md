# LumaPOS — Product Owner Decision Register

**Document Identifier:** `docs/LUMAPOS_OWNER_DECISION_REGISTER.md`  
**Target Workspace:** `E:\pos system by bitneks`  
**Date:** 2026-11-16  
**Governance Status:** OFFICIAL OWNER DECISION REGISTER & GOVERNANCE GATE  
**Auditor / Architect:** Senior Backend Architect & Independent Technical Auditor  

---

## 1. Overview & Governance Rules

This register documents all strategic, commercial, security, and hardware decisions requiring formal **Product Owner** determination.

### Governance Rules:
1. **No Agent Approvals:** AI agents, auditors, and engineering teams **must not** mark any decision as "Approved" or select business options on the owner's behalf.
2. **Approved vs. Undecided:** Only decisions with explicit written owner authorization are labeled `[OWNER APPROVED]`. All other decisions are labeled `[UNDECIDED]`.
3. **Milestone Scheduling:** Each decision specifies the **latest milestone** at which it must be resolved. Early backend milestones (M0 and M1) are deliberately decoupled so foundational work is never blocked by pending business decisions.

---

## 2. Strategic Owner Decisions Register

### DEC-02: Authentication & Cashier Authorization
- **Current Status:** `UNDECIDED — Pending Owner Selection`
- **Latest Required Milestone:** **Before Production-Readiness Gate (PG-1 / Milestone 10)**. Foundations (M1–M8) do not require authentication. If early local physical device testing is conducted in Milestone 9 (Mobile Integration), a preliminary unauthenticated or fixed-token LAN testing agreement applies.
- **Context:** LumaPOS is initially targeted at an isolated local Wi-Fi LAN single-counter store.
- **Available Options:**
  - **Option A: 4-digit Cashier PINs.** Cashier enters PIN on mobile app. Server issues short-lived JWT. Enables audit attribution (`actor_reference = 'cashier_4'`).
  - **Option B: Terminal API Key.** Pre-shared cryptographic API key provisioned per Android tablet/phone. All requests from the device are authenticated.
  - **Option C: Open Unauthenticated LAN.** No authentication header required. All devices on local Wi-Fi can execute sales. (High operational risk if LAN is untrusted).
- **Technical Consequences:**
  - Option A requires Cashier table, PIN hashing, login endpoint, and client login modal.
  - Option B requires terminal configuration screen and API key middleware.
  - Option C requires zero extra backend code but offers zero access control.
- **Required Owner Action:** Select Option A, B, or C before physical store deployment.

---

### DEC-03: Offline Sales Operation
- **Current Status:** `UNDECIDED — Pending Owner Selection (Online-LAN Only is an ENGINEERING BASELINE — NOT OWNER APPROVED)`
- **Latest Required Milestone:** **Before Milestone 5 (Checkout Engine)**.
- **Context:** Retail counters experience occasional Wi-Fi dropouts or local power fluctuations.
- **Available Options:**
  - **Option A: Online-LAN Only (ENGINEERING BASELINE — NOT OWNER APPROVED).** Mobile app operates only when connected to local server via Wi-Fi. If connection drops, register displays "Connection Lost" and blocks checkout.
  - **Option B: Local SQLite Offline Sales Queue.** Mobile app buffers sales locally in SQLite/WatermelonDB during network loss and synchronizes via background queue upon reconnection.
- **Technical Consequences:**
  - Option A requires zero client-side offline queuing logic. Recommended for initial single-device pilot.
  - Option B requires client-side stock reservation models, sync conflict resolution, and offline receipt printing.
- **Required Owner Action:** Confirm whether pilot release requires offline queuing (Option B) or online-LAN only (Option A).

---

### DEC-04: Hardware Peripherals (Printers & Barcode Scanners)
- **Current Status:** `UNDECIDED — Pending Owner Selection`
- **Latest Required Milestone:** **Before Milestone 9 (Mobile Integration & Verification)**.
- **Context:** Thermal receipt printing and barcode scanning hardware must be specified.
- **Available Options:**
  - **Option A: Bluetooth / USB ESC/POS Thermal Printer.** Direct mobile client printing using standard 58mm / 80mm ESC/POS commands.
  - **Option B: Network (LAN/Ethernet) ESC/POS Printer.** Mobile sends print commands over Wi-Fi/Ethernet socket directly to printer IP.
  - **Option C: Camera-based Scanning Only.** Barcode scanning uses Android camera (`react-native-camera` / MLKit) without dedicated hardware scanner.
  - **Option D: Dedicated USB/Bluetooth HID Barcode Scanner.** Handheld scanner acts as keyboard input into register search field.
- **Technical Consequences:** Hardware drivers are isolated to the mobile client and do not alter backend API schemas.
- **Required Owner Action:** Specify exact make, model, and interface (USB/Bluetooth/LAN) of printer and scanner.

---

### DEC-05: Tax Engine and Order-Level Discounts
- **Current Status:** `UNDECIDED — Pending Owner Selection (Flat Tax-Inclusive Pricing & Zero Discounts is an ENGINEERING BASELINE — NOT OWNER APPROVED)`
- **Latest Required Milestone:** **Before Milestone 5 (Checkout Engine)**.
- **Context:** The current client operates with flat retail prices and manual price overrides.
- **Available Options:**
  - **Option A: Flat Tax-Inclusive Pricing & Zero Discounts (ENGINEERING BASELINE — NOT OWNER APPROVED).** Prices are all-inclusive. Zero tax line calculation. Receipt displays static tax info text from `shop_settings.tax_info`. Order discounts handled solely via line-item price overrides.
  - **Option B: Percentage VAT Engine.** System calculates line-item tax (e.g. 18% GST) and adds to total.
  - **Option C: Order-Level Coupon / Flat Discounts.** Cashier can apply an order-level discount (e.g. Rs. 200 off entire bill), requiring discount distribution across line items for gross profit accounting.
- **Technical Consequences:** Option B or C requires additional schema columns (`tax_amount`, `discount_amount`) on `sales` and `sale_items`. Option A fits current v2.2.3 schema with zero changes.
- **Required Owner Action:** Confirm whether Phase 1 requires automatic tax/discounts or flat-rate pricing.

---

### DEC-06: Refunds, Voids & Returns Policy
- **Current Status:** `UNDECIDED — Pending Owner Selection (Strictly Immutable Sales is an ENGINEERING BASELINE — NOT OWNER APPROVED)`
- **Latest Required Milestone:** **Post-Phase 1 Release (Feature Milestone)**.
- **Context:** v2.2.3 enforces complete sales immutability (`status = 'completed'`).
- **Available Options:**
  - **Option A: Strictly Immutable Sales (ENGINEERING BASELINE — NOT OWNER APPROVED).** Completed sales can never be edited, refunded, or voided in software. Physical cash discrepancies handled manually.
  - **Option B: Compensating Return Transactions.** Full or partial returns generate a distinct `RETURN` sale record with negative totals and a `SALE_REVERSAL` stock movement, leaving past sales untouched.
  - **Option C: Sale Voiding.** Cashier can void a sale within 15 minutes, transitioning status to `'voided'` and restoring inventory.
- **Technical Consequences:** Option A requires zero extra code. Option B preserves append-only immutability. Option C requires weakening the `sales` immutability trigger.
- **Required Owner Action:** Approve Option A for Phase 1 and determine return policy for Phase 2.

---

### DEC-07: Multi-Store Scaling
- **Current Status:** `UNDECIDED — Pending Owner Selection (Dedicated Single-Store Instance is an ENGINEERING BASELINE — NOT OWNER APPROVED)`
- **Latest Required Milestone:** **Post-Phase 1 Architecture Gate**.
- **Context:** Determine whether LumaPOS remains single-store or expands to multi-location retail chains.
- **Available Options:**
  - **Option A: Dedicated Single-Store Instance (ENGINEERING BASELINE — NOT OWNER APPROVED).** Each physical store runs its own independent server and database instance.
  - **Option B: Multi-Tenant Schema.** Add `store_id` foreign key to all 6 tables, partition inventory, and aggregate reports centrally.
- **Technical Consequences:** Option A is clean, resilient, and offline-friendly for single shops. Option B requires complex multi-tenant query filtering.
- **Required Owner Action:** Confirm single-store standalone model for current commercial rollout.

---

### DEC-08: Unknown Custom Item Cost Policy
- **Current Status:** `UNDECIDED — Pending Owner Selection (Permit Checkout with Null Profit is an ENGINEERING BASELINE — NOT OWNER APPROVED)`
- **Latest Required Milestone:** **Before Milestone 5 (Checkout Engine)**.
- **Context:** In `CustomItemModal.jsx`, cashiers add uncataloged items (e.g. repair services) without entering cost.
- **Available Options:**
  - **Option A: Permit Checkout with Null Profit (ENGINEERING BASELINE — NOT OWNER APPROVED).** Record `cost_unknown = TRUE`. Master `total_cost` and `gross_profit` become `NULL`. Analytics flags incomplete profit.
  - **Option B: Permit Checkout Assuming 0 Cost.** Assume acquisition cost is 0.00 (100% gross profit margin).
  - **Option C: Mandate Cost Entry.** Backend rejects checkout with `HTTP 422` if custom item cost is missing, forcing cashier to input a cost.
- **Technical Consequences:** Option A preserves exact truth without blocking cashier. Option B distorts gross margins. Option C adds cashier friction.
- **Required Owner Action:** Select Option A, B, or C before Milestone 5.

---

### DEC-09: First-Release Payment Methods (SC-16)
- **Current Status:** `UNDECIDED — Pending Owner Selection (Cash-only is an ENGINEERING BASELINE — NOT OWNER APPROVED)`
- **Latest Required Milestone:** **Before Milestone 5 (Checkout Engine)**.
- **Context:** `RegisterScreen.jsx` currently models cash checkout.
- **Available Options:**
  - **Option A: Cash-Only (ENGINEERING BASELINE — NOT OWNER APPROVED).** `payment_method = 'cash'`. Database constraint `ck_sales_payment_method CHECK (payment_method IN ('cash'))`.
  - **Option B: Cash and External Card Terminal.** Cashier can choose `'cash'` or `'card'`. (Card terminal operates standalone; cashier marks payment received).
  - **Option C: Split Tender / Multiple Payment Methods.** Customer can pay partial cash, partial card.
- **Technical Consequences:** Option A is currently implemented in DDL. Option B requires expanding `ck_sales_payment_method` to `IN ('cash', 'card')`. Option C requires a `sale_payments` child table.
- **Required Owner Action:** Formally authorize cash-only for Phase 1 or specify additional payment types before M5.

---

## 3. Architecture Decision Records (ADR-0001 through ADR-0009)

In accordance with strict governance rules, all ADRs are categorized with their exact status:

| ADR ID | Decision Title | Governance Status | Next Action / Condition |
|---|---|---|---|
| **ADR-0001** | Modular Monolith Architecture Style | `Accepted — owner approved` | **Owner Approved (M0-03, 2026-11-16)** |
| **ADR-0002** | FastAPI 0.115+ & Python 3.12+ Backend Stack | `Accepted — owner approved` | **Owner Approved (TECH-01)** |
| **ADR-0003** | PostgreSQL 18 & SQLAlchemy 2.0 Async Migration Stack | `Accepted — owner approved` | **Owner Approved (TECH-02)** |
| **ADR-0004** | Stock Mutation Security Enforcement Architecture | `Proposed — owner/lead decision required` | **Pending M2 PostgreSQL 18 PoC comparing Option A (DB trigger) vs Option B (SECURITY DEFINER); decision before M4** |
| **ADR-0005** | Mandatory Itemized Checkout & Rejection of Aggregates | `Accepted — owner approved` | **Owner Approved (DEC-01)** |
| **ADR-0006** | Monetary Representation and JSON Serialization | `Proposed — undecided` | **M1 Node.js (V8) experiment completed; decision required before M5** |
| **ADR-0007** | Transaction Management & Unit of Work (`use_cases`) | `Proposed — recommended for owner approval` | Awaiting owner sign-off at M0 |
| **ADR-0008** | Two-Integer Advisory Lock Idempotency Engine | `Proposed — recommended for owner approval` | Awaiting owner sign-off at M0 |
| **ADR-0009** | Category Lifecycle & Referential Integrity (`RESTRICT`) | `Proposed — recommended for owner approval` | Awaiting owner sign-off at M0 |

---

## 4. Technical Governance Decisions

### SC-15: Deadlock Retry Policy
- **Status:** `Proposed — recommended for owner approval`
- **Deadline:** **Before Milestone 6 (Checkout Concurrency)**.
- **Policy:** Bounded 4-attempt total execution (1 initial + 3 retries) exclusively on `SQLSTATE 40P01` with exponential jittered backoff ($50\text{ms}$, $100\text{ms}$, $200\text{ms}$). Retries the entire use case.
- **Owner Action:** Approve bounded retry policy or mandate immediate failure without retry.

### ADR-0004: Stock Mutation Security Enforcement
- **Status:** `Proposed — owner/lead decision required`
- **Deadline:** **Before Milestone 4 (Stock Stepper Completion)**.
- **Alternatives Under Evaluation:**
  - **Option A — Database-Enforced Stock/Ledger Consistency:** Application uses a single-writer stock mutation architecture. A PostgreSQL deferred constraint trigger validates consistency between product stock adjustments and `stock_movements` rows at transaction commit (`INITIALLY DEFERRED`). Enforces consistency against application DML (noting that superuser operations and DDL remain distinct administrative boundaries; not described as absolutely tamper-proof).
  - **Option B — Restricted `SECURITY DEFINER` Stock Mutation:** Direct `UPDATE` on `products.stock` is revoked from `lumapos_app`. Stock mutations occur strictly via `fn_mutate_product_stock(...)` owned by `lumapos_admin` with strictly restricted search path (`SET search_path = pg_catalog, public`), schema-qualified references, and execute permissions granted only to `lumapos_app` (`ALL` revoked from `PUBLIC`).
- **Owner Action:** Review empirical M2 PostgreSQL 18 Proof of Concept results (covering all 10 test cases including direct bypass attempts, concurrency, and rollback) and formally select production enforcement model before Milestone 4.

### ADR-0006: Money JSON Serialization Format
- **Status:** `Proposed — undecided (owner decision required before Milestone 5)`
- **Deadline:** **Before Milestone 5 (Checkout Implementation)**.
- **Policy:** Choice between fixed-point string (e.g. `"1900.00"`) vs. decimal numeric (e.g. `1900.00`) in API responses.
- **Context:** Milestone 1 isolated serialization experiment executed via Node.js v24.13.0 (V8 Engine). JavaScript numeric equality verified up to 9.99 billion cents, but standard JSON numbers discard trailing zero scale semantics (`0.10` becomes `0.1`).
- **Owner Action:** Review serialization experiment trade-offs and formally select canonical JSON wire format before Milestone 5.

### Network Security and Deployment Boundaries
- **Status:** `Proposed — recommended for owner approval`
- **Deadline:** **Before Production-Readiness Gate (PG-1 / Milestone 10)**.
- **Strict Boundary Rules:**
  - **Local Development:** Default to `localhost` access (`127.0.0.1`). Strictly zero public internet exposure.
  - **CORS Configuration Guard:** In local development, `allow_origins = ["*"]` is permitted for rapid prototyping; however, combining wildcard CORS with `allow_credentials = True` is a **production configuration concern**. Explicit allowed origins must be configured and enforced prior to authenticated browser access.
  - **Isolated Integration Testing:** Access permitted exclusively within an explicitly isolated physical test environment. Zero real customer data or production credentials. Permitted client devices and temporary purpose must be documented.
  - **Temporary LAN Testing:** Must have an explicitly documented and owner-accepted testing policy before enabling network access. Never assume every device on an unrestricted LAN may access the backend. No router port forwarding or public exposure.
  - **Production Deployment:** Production store deployment mandates formal resolution of DEC-02 (Authentication) and implementation of TLS (HTTPS) via reverse proxy (Caddy/Nginx) with physical network isolation before external device exposure.
- **Owner Action:** Approve network access policies and confirm TLS requirements before PG-1.

---

*Register maintained under strict audit governance. No option is selected without owner authorization.*
