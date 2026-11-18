# LumaPOS — Milestone 0 Sign-Off Checklist & Governance Gate

**Document Identifier:** `docs/LUMAPOS_M0_SIGNOFF_CHECKLIST.md`  
**Target Workspace:** `E:\pos system by bitneks`  
**Date:** 2026-11-16  
**Governance Principle:** No checkbox may be checked without explicit evidence of Product Owner sign-off.  
**Auditor / Architect:** Senior Backend Architect & Independent Technical Auditor  

---

## 1. Overview & Purpose

Milestone 0 (M0) establishes the complete, verified, and consistent documentation, architectural baseline, and governance framework for LumaPOS.

This checklist provides the Product Owner with an auditable approval gate. It clearly separates:
- **Foundational decisions needed to authorize Milestone 1 (M1).**
- **Business and technical decisions that safely remain open during M1.**
- **Scheduled decision gates required before subsequent milestones (M2, M4, M5, M6, M9).**

> [!IMPORTANT]
> **Owner Sign-off Rule & Milestone 1 Authorization Boundary:**
> In accordance with project governance, no checkbox in this document has been pre-checked by AI agents for pending decisions. Each item requires explicit written review and authorization by the Product Owner before work dependent on that decision begins.
> **Milestone 1 is strictly NOT authorized** until explicit Product Owner sign-off is recorded on Checklist items **M0-03** and **M0-05**. The authorization declaration at the end of this document remains an unsigned template.

---

## 2. Milestone 0 Decisions Required Before Milestone 1 Can Begin

These items represent the architectural core and engineering foundation for Milestone 1 (M1 cannot begin while M0-03 and M0-05 remain unsigned):

- [x] **M0-01: Approval of Backend Core Framework & Language (ADR-0002)** — `[OWNER APPROVED]`
  - *Approved:* FastAPI 0.115+ on Python 3.12+ (TECH-01).
  - *Context:* High-performance asynchronous framework, native Pydantic v2 validation, automated OpenAPI documentation.
  - *Status:* **Owner Approved**.

- [x] **M0-02: Approval of Database Engine & Migration Tooling (ADR-0003)** — `[OWNER APPROVED]`
  - *Approved:* PostgreSQL 18 with SQLAlchemy 2.0 (asyncio mode), asyncpg driver, and Alembic (TECH-02).
  - *Context:* ACID compliance, row-level pessimistic locking, advanced constraints, identity sequences.
  - *Status:* **Owner Approved**.

- [x] **M0-03: Approval of Modular Monolith Architecture Style (ADR-0001)** — `[OWNER APPROVED]`
  - *Proposal:* Single-service modular monolith structure with `use_cases/`, `services/`, and `models/` (SC-01).
  - *Context:* Rejects microservices and distributed message brokers as unnecessary overengineering for single-counter POS.
  - *Status:* **Owner Approved** (Written Product Owner Authorization, 2026-11-16).
  - *Sign-off:* Approved by Product Owner written instruction (Date: 2026-11-16)

- [x] **M0-04: Approval of Mandatory Itemized Checkout Invariant (ADR-0005)** — `[OWNER APPROVED]`
  - *Approved:* Mandatory itemized checkout lines; permanent rejection of aggregate-only checkout fallback (DEC-01).
  - *Context:* Ensures every completed sale records historical product snapshots and decrements stock accurately.
  - *Status:* **Owner Approved**.

- [x] **M0-05: Approval of Milestone 0 Documentation Closure** — `[OWNER APPROVED]`
  - *Proposal:* Acceptance of the Milestone 0 documentation baseline as the project's planning and review reference:
    - Canonical Requirements Specification v2.2.3 (`docs/LUMAPOS_BACKEND_REQUIREMENTS.md` — FROZEN; SHA-256: `03BA9BBA7A4F27047F5C402A5214DD2581A65525878EC6A0EBA2AED8904279C3`)
    - Proposed Candidate Specification v2.2.4 (`docs/LUMAPOS_BACKEND_REQUIREMENTS_v2.2.4_CANDIDATE.md` — `PROPOSED — NOT ADOPTED`)
    - Proposed Technical Addendum (`docs/LUMAPOS_REQUIREMENTS_V2.2.4_ADDENDUM.md` — `PROPOSED — NOT ADOPTED`)
    - Implementation Plan Revision 2 (`docs/LUMAPOS_BACKEND_IMPLEMENTATION_PLAN.md`)
    - Standalone ADRs (`docs/architecture/ADR-0004-stock-mutation-enforcement.md`, `docs/architecture/ADR-0006-money-representation.md`)
  - *Explicit Scope & Governance Boundaries:*
    1. **Planning Reference Only:** M0-05 approval accepts the documentation baseline strictly as the project's planning and review reference.
    2. **Canonical Baseline Invariant:** Canonical v2.2.3 remains the only adopted requirements specification.
    3. **Unadopted Proposals:** The v2.2.4 candidate and its technical addendum remain proposed and NOT adopted.
    4. **Undecided ADRs:** ADR-0004 and ADR-0006 remain undecided pending their respective empirical PoCs and formal owner decisions.
    5. **Authorization Record:** M1 implementation is explicitly authorized by the Product Owner's written instruction on 2026-11-16.
  - *Status:* **Owner Approved** strictly as planning and review reference (Written Product Owner Authorization, 2026-11-16).
  - *Sign-off:* Approved by Product Owner written instruction (Date: 2026-11-16)

---

## 3. Decisions That Can Safely Remain Open During Milestone 1

Milestone 1 is strictly bifurcated into two independent tracks:
1. **Track 1.1: Database-free FastAPI project bootstrap:** Scaffold, Pydantic settings, `GET /health` liveness probe. Strictly **zero modifications to frontend application screens or active API behavior** (`frontend/mobile/`), and strictly zero database connections or migrations.
2. **Track 1.2: ADR-0006 React Native Hermes serialization experiment:** A separately tracked spike deliverable recorded directly in Section 3 of `docs/architecture/ADR-0006-money-representation.md` and executed in an isolated test harness without modifying production mobile screens. (M1 monetary tests are Python-level unit tests only validating agreed Decimal input scale and schema validation errors, without claiming to verify HTTP 422 API responses or PostgreSQL storage boundaries, deciding ADR-0006, or introducing unapproved business limits).

The following strategic decisions do **not** block M1 and remain open for owner review (with initial technical baselines explicitly classified as unapproved):

- [ ] **DEC-02:** Authentication Architecture (Cashier PIN vs. Terminal Key vs. Open LAN) — Open during M1.
- [ ] **DEC-03:** Offline Sales Operation (Online-only LAN is an `ENGINEERING BASELINE — NOT OWNER APPROVED`) — Open during M1.
- [ ] **DEC-04:** Hardware Peripherals (Specific printer & barcode scanner models) — Open during M1.
- [ ] **DEC-05:** Tax & Order Discounts (Flat tax-inclusive pricing & zero discounts is an `ENGINEERING BASELINE — NOT OWNER APPROVED`) — Open during M1.
- [ ] **DEC-06:** Refunds & Voids Policy (Strict immutability is an `ENGINEERING BASELINE — NOT OWNER APPROVED`) — Open during M1.
- [ ] **DEC-07:** Multi-Store Scaling (Dedicated single-store instance is an `ENGINEERING BASELINE — NOT OWNER APPROVED`) — Open during M1.
- [ ] **DEC-08:** Unknown Custom Item Cost Policy (Permit with null profit is an `ENGINEERING BASELINE — NOT OWNER APPROVED`) — Open during M1.
- [ ] **DEC-09:** First-Release Payment Methods (Cash-only is an `ENGINEERING BASELINE — NOT OWNER APPROVED`) — Open during M1.

---

## 4. Scheduled Decision Gates for Later Milestones

### Gate A: Required Before Milestone 2 / Milestone 4 (Database & Stock Stepper)
- [ ] **ADR-0004: Stock Mutation Security Enforcement Architecture**
  - *Context:* Choose between Option A (Database-enforced stock/ledger consistency via PostgreSQL deferred constraint trigger enforcing consistency against application DML; not described as absolutely tamper-proof) vs Option B (Restricted `SECURITY DEFINER` stored function `fn_mutate_product_stock` with column-level update revocation on `products.stock` from `lumapos_app`, restricted search path `SET search_path = pg_catalog, public`, schema-qualified references, and execute revoked from `PUBLIC`).
  - *Prerequisite:* Owner review of Milestone 2 PostgreSQL 18 empirical Proof of Concept results (evaluating all 10 test cases including direct bypass attempts, concurrency, and rollback).
  - *Status:* `PROPOSED — OWNER/LEAD DECISION REQUIRED`.
  - *Deadline:* Before completion of Milestone 4.
  - *Sign-off:* ____________________ (Date: ____________)

- [ ] **SC-18: PostgreSQL Database Role Separation**
  - *Context:* Authorize separate credentials for migration owner (`lumapos_admin`) and runtime connection pool (`lumapos_app`).
  - *Deadline:* Before Milestone 2 database migration execution.
  - *Sign-off:* ____________________ (Date: ____________)

### Gate B: Required Before Milestone 5 (Checkout Implementation)
- [ ] **DEC-03: Offline Sales Operation Policy**
  - *Context:* Formally authorize whether initial release is strictly Online-LAN only or requires client offline queue.
  - *Deadline:* Before Milestone 5 checkout engine implementation.
  - *Sign-off:* ____________________ (Date: ____________)

- [ ] **DEC-08: Custom Item Cost Policy at Checkout**
  - *Context:* Confirm whether cashiers can complete checkout for custom items when cost is unknown (Option A: Permit with null profit; Option B: Assume 0 cost; Option C: Reject with HTTP 422).
  - *Deadline:* Before Milestone 5 checkout validation rules are implemented.
  - *Sign-off:* ____________________ (Date: ____________)

- [ ] **DEC-09: First-Release Payment Methods (SC-16)**
  - *Context:* Formally authorize whether Phase 1 checkout is strictly cash-only (Engineering Baseline) or includes external card terminal tracking.
  - *Deadline:* Before Milestone 5 checkout schema freeze.
  - *Sign-off:* ____________________ (Date: ____________)

- [ ] **DEC-05: Tax & Order Discount Policy**
  - *Context:* Confirm whether Phase 1 uses flat tax-inclusive pricing or requires tax calculation engine.
  - *Deadline:* Before Milestone 5 checkout totals calculation is coded.
  - *Sign-off:* ____________________ (Date: ____________)

- [ ] **ADR-0006: Money JSON Serialization Format (SC-19)**
  - *Context:* Authorize fixed-point strings (e.g. `"1900.00"`) vs. decimal numbers (e.g. `1900.00`) in API responses.
  - *Prerequisite:* Owner review of M1 React Native Hermes serialization spike results.
  - *Deadline:* Before Milestone 5 API response schemas are frozen.
  - *Sign-off:* ____________________ (Date: ____________)

### Gate C: Required Before Milestone 6 (Checkout Concurrency & Retries)
- [ ] **SC-15: Deadlock Bounded Retry Policy**
  - *Context:* Authorize automatic bounded 4-attempt retry (1 initial + 3 retries) on PostgreSQL `SQLSTATE 40P01` with exponential jittered backoff.
  - *Deadline:* Before Milestone 6 checkout concurrency engine is merged.
  - *Sign-off:* ____________________ (Date: ____________)

### Gate D: Required Before Milestone 9 / Milestone 10 (Mobile Integration & Production Deployment)
- [ ] **DEC-04: Hardware Peripherals (Printers & Barcode Scanners)**
  - *Context:* Select specific receipt printer (ESC/POS Bluetooth/USB/LAN) and barcode scanner model.
  - *Deadline:* Before Milestone 9 (Mobile Integration & Verification).
  - *Sign-off:* ____________________ (Date: ____________)

- [ ] **DEC-02: Production Authentication & Cashier Access Control**
  - *Context:* Select Cashier PINs (Option A) or Terminal API Key (Option B) before production store deployment. (Note: Early Milestone 9 mobile testing requires an explicitly isolated test environment and owner-accepted LAN testing policy).
  - *Deadline:* Before Milestone 10 / Production-Readiness Gate PG-1.
  - *Sign-off:* ____________________ (Date: ____________)

- [ ] **Network Security Boundaries & TLS Policy**
  - *Context:* Authorize network security policies: localhost for local dev; isolated environment for integration testing; owner-accepted policy for temporary LAN; mandatory TLS reverse proxy (Caddy/Nginx) and network isolation before production store hardware exposure.
  - *Deadline:* Before Milestone 10 / Production-Readiness Gate PG-1.
  - *Sign-off:* ____________________ (Date: ____________)

---

## 5. Owner Sign-Off Declaration

```
I hereby confirm that I have reviewed the Milestone 0 documentation baseline,
including Canonical Requirements Specification v2.2.3 (Frozen), the proposed v2.2.4 Candidate,
the proposed v2.2.4 Technical Addendum, standalone ADR-0004/0006, and Implementation Plan Revision 2.

Upon completion of the required M0 approvals and my signature below, I authorize the engineering team to commence Milestone 1 Track 1.1 (FastAPI Project Bootstrap,
database-free with zero frontend modifications) and Track 1.2 (Separately Tracked ADR-0006 Hermes
Serialization Spike). I acknowledge the scheduled decision deadlines for subsequent milestones.


Product Owner Name:      ____________________________________________________

Signature:               ____________________________________________________

Date:                    ____________________________________________________
```

> [!NOTE]
> **Authorization Record:** Explicit written authorization granted by Product Owner in project instruction on 2026-11-16 (M0-03 APPROVED, M0-05 APPROVED; M1 Track 1.1 and Track 1.2 authorized). Physical handwritten signature lines preserved above as formal document template.
> 
> **Milestone 1 Acceptance Record:** On 2026-11-16, the Product Owner formally accepted Milestone 1 following an independent acceptance audit. Milestone 1 is administratively closed with recorded qualifications (provisional guardrail classifications, Node.js V8 execution context for ADR-0006 spike, and wildcard CORS production alert). Milestone 2 remains UNAUTHORIZED pending explicit owner instruction.

---

*Checklist generated for formal governance. No item is approved without explicit owner sign-off.*
