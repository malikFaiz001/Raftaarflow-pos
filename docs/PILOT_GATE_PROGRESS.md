# Pilot-Gate Progress & Approved Proposals Register

This document records the exact implementation and verification status of all approved pilot-readiness proposals for **Raftaar Flow POS**.

---

## 1. Approved Proposals Implementation Status

| Proposal | Title | Domain | Status | Evidence / Test |
| :--- | :--- | :--- | :--- | :--- |
| **PROP-12** | Explicit Startup Migration Guard | Resilience | **DONE** | Bounded `/ready` returns HTTP 503 `migration_pending` if DB revision is behind head. Verified in `test_database_readiness.py`. |
| **PROP-13** | Cash Drawer Movement Idempotency Key Enforcement | Financial Integrity | **DONE** | Migration `a7b8c9d0e1f2` adds `idempotency_key` with unique index per shop. Verified in `test_cash_sessions.py`. |
| **PROP-14** | Minimum Supported Mobile Version Guard | Client Safety | **DONE** | Middleware `VersionGuardMiddleware` checks `X-App-Version`, returns HTTP 426 Upgrade Required if `< 0.2.0`. Verified in `test_version_guard.py`. |
| **PROP-10** | Multi-Zone Nginx Rate Limiting & Burst Buffers | Operations & DDoS | **DONE** | Dual-zone config in `deploy/nginx/theluma.tweenova.online.conf`: `auth_strict` (5 r/s, burst 10) + `api_general` (30 r/s, burst 50). |
| **PROP-11** | Continuous WAL Archiving & Point-in-Time Recovery | Disaster Recovery | **DONE** | `deploy/wal/wal-sync-s3.sh`, systemd service/timer, and verified drill runbook in `docs/DISASTER_RECOVERY_PITR_DRILL.md`. |
| **PROP-06** | Consolidated Background Cleanup Worker | Operations | **DONE** | `backend/app/tasks/cleanup_worker.py` with `--dry-run` and systemd daily timer. Verified in `test_cleanup_worker.py`. |
| **PROP-15** | Mobile Diagnostic Ring Buffer & Log Export | Client Observability | **DONE** | 100-entry in-memory FIFO buffer with strict credential redaction fuzzing. Verified in `loggerRingBuffer.test.ts`. |
| **CARRY-01**| Simultaneous Concurrent Checkout Idempotency | Concurrency | **DONE** | Parallel `asyncio.gather` checkout replay verified in `test_idempotency.py`. |
| **CARRY-02**| Mobile 503 Retry-After Backoff in SyncWorker | Resilience | **DONE** | Queue pauses on 503/429 without marking items permanently failed. Verified in `checkoutRetry503.test.ts`. |

---

## 2. Test Suite Progression & Reconciled Counts

All test counts represent non-destructive, additive enhancements. **Zero tests were removed, skipped, or weakened.**

| Commit | Component | Tests Passed | Delta | Added Test Coverage |
| :--- | :--- | :--- | :--- | :--- |
| `8666948` | Backend | **242** | +2 | Connection pool timeout (5.0s) & 503 mapping (`test_database_config.py`). |
| `8666948` | Mobile | **151** | Baseline | Full mobile test baseline green across 20 suites. |
| `36ad09a` | Backend | **257** | +15 | Initial security audit attack tests (`test_security_audit_enforcement.py`). |
| `3c07708` | Mobile | **156** | +5 | Five distinct login error states & retry mappings (`apiError.test.ts`). |
| `5c8a3a4` | Mobile | **159** | +3 | Adaptive Android icon & BrandBottomWave layering (`bitnekaFooterAndBrandWave.test.tsx`). |
| `dbdc8d2` | Backend | **260** | +3 | Tenant isolation, staff listing, and refund cap attack tests (`test_security_audit_enforcement.py`). |
| `f8ac556` | Backend | **263** | +3 | Role migration backfill safety & production preflight checks (`test_role_migration_safety.py`, `test_database_config.py`). |
| `c0b31da` | Backend / Mobile | **264 / 160** | +1 / +1 | Concurrent checkout idempotency (`test_idempotency.py`), Mobile 503 backoff (`checkoutRetry503.test.ts`). |
| `a81a08c` | Backend | **265** | +1 | Startup migration guard probe (`test_database_readiness.py`). |
| `4f1d5d6` | Backend | **266** | +1 | Cash movement idempotency key replay (`test_cash_sessions.py`). |
| `961cdbd` | Backend | **269** | +3 | Minimum version guard header enforcement (`test_version_guard.py`). |
| `bd7f375` | Backend | **270** | +1 | Consolidated ephemeral cleanup worker dry-run & live purge (`test_cleanup_worker.py`). |
| `890bd58` | Mobile | **165** | +5 | Diagnostic ring buffer & credential redaction fuzzing (`loggerRingBuffer.test.ts`). |

---

## 3. Brand Spelling Audit Table

Comprehensive inventory of `"Raftaar Flow"` vs `"Raftar Flow"` across the repository:

| Location | Text String | Spelling | Context / Owner Decision Needed |
| :--- | :--- | :--- | :--- |
| `frontend/mobile/app.json` | `"name": "Raftar Flow"` | Raftar Flow | Mobile Launcher Name (User-facing) |
| `frontend/mobile/app.json` | `"displayName": "Raftar Flow"` | Raftar Flow | Expo Display Name |
| `android/.../strings.xml` | `<string name="app_name">Raftar Flow</string>` | Raftar Flow | Android Home Screen Label (User-facing) |
| `frontend/mobile/src/components/AppHeader.jsx` | `Raftar Flow` | Raftar Flow | In-app header brand title (User-facing) |
| `frontend/mobile/src/components/AnnouncementBar.jsx` | `Raftar Flow POS · PKR` | Raftar Flow | In-app notification ticker (User-facing) |
| `frontend/mobile/src/components/AnnouncementMarquee.jsx`| `Raftar Flow POS · Product by Bitneka Technologies` | Raftar Flow | Footer ticker (User-facing) |
| `frontend/mobile/src/components/ThemeSelector.jsx` | `Choose how Raftaar Flow looks...` | Raftaar Flow | Settings subtext (Typo discrepancy) |
| `frontend/mobile/src/services/apiError.js` | `Please update Raftaar Flow POS to continue.` | Raftaar Flow | Error alert copy (Typo discrepancy) |
| `frontend/mobile/ios/lumapos/Info.plist` | `<string>Raftaar Flow</string>` | Raftaar Flow | iOS Bundle Display Name |
| Android Keystore | `CN=Raftaar Flow POS` | Raftaar Flow | Cryptographic build signing certificate |
| Backend code / docs | `Raftaar Flow POS` | Raftaar Flow | Internal documentation & backend OpenAPI titles |

> [!NOTE]
> Per the owner approval rule, user-facing text retains its exact current state until the project owner decides on a unified spelling standard.
