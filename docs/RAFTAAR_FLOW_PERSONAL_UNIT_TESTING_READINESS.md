# Raftaar Flow POS — Personal Unit-Testing Readiness

**Audit date:** 2026-11-20 (Asia/Karachi)  
**Mode:** read-only inspection, except creation of this report  
**Overall verdict:** **NO-GO**

## Decision

Personal online unit testing on an Android device is **not approved yet**. The source and mobile test evidence are promising, but the configured runtime target is the protected `lumapos` database and there is no direct evidence of a separately designated, safe test shop/cashier. The requested read-only database metadata query was not authorized, so the current migration revision, shops, and cashier-to-shop assignments could not be verified. No Android device is attached for the required controlled-device checks.

This is a safety decision, not a claim that the application is non-functional.

| Scope | Conclusion |
| --- | --- |
| Personal online unit testing | **NO-GO** until the prerequisites below are met. |
| Controlled online pilot | **NO-GO**; requires the personal-testing prerequisites plus successful controlled-device evidence. |
| Offline testing | **NO-GO for approval in this audit**; it is explicitly out of scope and has unresolved design risks. |
| Normal daily grocery-store operation | **NO-GO**; this audit provides neither operational validation nor production-readiness evidence. |

## Environment and Git state

- Repository: `E:\pos system by bitneks`
- Branch: `main`, tracking `origin/main`.
- HEAD: `39478b68da213665aeb2b51a0b87e0a47bede914` (`39478b6`, `feat: master grocery POS implementation, offline-first sync, and financial integrity`).
- Working tree is **not clean**, including untracked files:
  - modified: `frontend/mobile/src/services/api.js`
  - untracked: `docs/RAFTAAR_FLOW_POST_IMPLEMENTATION_VERIFICATION.md`
- No existing work was changed, reset, committed, or pushed by this audit.

### Runtime, build, and connectivity

- Backend: FastAPI, launched through Uvicorn as `app.main:app`; configuration is loaded from `backend/.env` by `backend/app/core/config.py:141-145`.
- The configured application database target is PostgreSQL at `127.0.0.1:5433`, database **`lumapos`**. Credentials are intentionally omitted.
- Two Uvicorn processes were observed using `--host 0.0.0.0 --port 8000`; `GET http://127.0.0.1:8000/health` returned `{"status":"healthy"}`. This is liveness only; it does not establish database readiness.
- The mobile app is React Native 0.88.1 (`frontend/mobile/package.json`), with Android Gradle configuration in `frontend/mobile/android/build.gradle` and `frontend/mobile/android/app/build.gradle`. Debug builds permit cleartext traffic (`app/build.gradle:66-69`).
- Mobile dependency tree exists (`frontend/mobile/node_modules` present; 565 top-level entries), and the Gradle wrapper exists. A production/development APK was **not built**: doing so could download dependencies, and build success was not otherwise evidenced.
- Backend virtual environment exists and imports FastAPI, SQLAlchemy, pytest, httpx, and asyncpg successfully (Python 3.14.8).
- The local mobile override exists and targets `http://127.0.0.1:8000`; resolution order and physical-device requirements are documented in `frontend/mobile/src/config/apiConfig.js:8-22, 56-118`. This URL only works on a physical device after `adb reverse` or equivalent reachable LAN configuration.
- `adb devices -l` returned no devices. Model/version are therefore unavailable, and no physical Android verification was performed.

## Database, migration, and test-shop safety

**Current migration revision: BLOCKED.** A read-only query of `alembic_version`, `shops`, and `cashiers` was requested but not authorized. No replacement inference is made from filenames.

**Designated manual-test shop/cashier: BLOCKED.** The current `lumapos` target may contain real shop data. This audit did not inspect or alter it, did not create a shop/cashier, and cannot confirm an explicitly designated test shop, the test cashier user ID, or that Shops 1–3 would remain untouched.

The backend test fixture is not evidence of a safe live test shop. It creates and destroys a separate database named `lumapos_test_db`, applies migrations, truncates tables, inserts `Test Shop` with ID 1, and finally drops that database: `backend/tests/conftest.py:18-108`. It is isolated by design, but running it was prohibited by this audit because it performs migrations and destructive database operations. It must never be pointed at `lumapos`.

Application tenant resolution is source-evidenced: authenticated requests load the cashier, set `app.current_shop_id` from `cashier.shop_id`, and return that cashier (`backend/app/api/deps.py:18-34`); login tokens include `shop_id` (`backend/app/services/auth_service.py:55-64`), and inactive/missing shops are rejected (`backend/app/services/auth_service.py:305-316`). This does not prove the identity or safety of any current live shop.

## Build and automated-test evidence

### Executed safely

`npm test -- --runInBand` was executed in `frontend/mobile` without contacting the backend or database:

- **PASS:** 9 test suites, 69 tests, 0 snapshots; completed in 4.023 seconds.
- Passing suites: `App`, `authFlow`, `apiConfig`, `apiError`, `apiInterceptor`, `categoryAndUIModals`, `offlineDatastoreAndModals`, `theme`, and `uuid`.
- Console warnings/errors in the output are expected mocked error-path diagnostics in tests; they did not fail the suite.

### Not executed

- Backend pytest suite: **not run**. Its session fixture creates, migrates, truncates, and drops `lumapos_test_db` (`backend/tests/conftest.py:23-108`), which conflicts with the audit instruction not to run migrations or database-destructive operations.
- Android development build: **not run**. The wrapper/configuration and installed Node dependencies show it is plausibly buildable, but no direct build result exists.
- Database readiness endpoint `/ready`, migration revision query, and any data query: **not performed**; database access authorization was declined.
- Physical Android install, login, API connectivity, restart/persistence, and all manual workflows: **not performed**; no ADB device is connected.

## Implementation-risk assessment

| Risk | Classification | Evidence and conclusion |
| --- | --- | --- |
| Restore script can drop protected `lumapos` | **PARTIAL** | `backend/scripts/run_backup_restore_drill.py:66-70` only drops the fixed `lumapos_restore_verify` name, not the configured source DB. However it takes its source database from `DATABASE_ADMIN_URL` (`:25-31`) and has no explicit protected-database denylist/assertion. It was not run. |
| Outbox idempotency keys | **PARTIAL** | `offlineDb.enqueueOutbox` generates `queue_id` plus an `idempotency_key`, but independently calls `generateUUID()` for outer and inner values when no payload key is supplied (`frontend/mobile/src/services/offlineDb.js:177-185`). `syncWorker` submits `item.payload` only (`syncWorker.js:109-127`), so the inner payload key is consumed by the backend; `queue_id` is local only and the outer key can differ. Checkout itself supplies one `activeKey` both online and into the queued payload (`RegisterScreen.jsx:253-284`), which mitigates checkout only. |
| F33 stock-movement shop isolation | **IMPLEMENTED BUT UNTESTED** | The endpoint forwards `current_cashier.shop_id` (`backend/app/api/v1/endpoints/products.py:148-167`); the service verifies the product under that shop and passes the same shop ID to the repository (`backend/app/services/stock_mutation_service.py:86-103`); the repository adds `StockMovement.shop_id == shop_id` when supplied (`backend/app/repositories/stock_movement_repo.py:59-85`). The optional repository parameter is not intrinsically enforced for arbitrary future callers, and the backend suite was not run in this audit. |
| Fractional quantities / JSON precision | **PARTIAL** | Backend accepts `Decimal` quantity (`backend/app/schemas/checkout.py:12-21`) and uses Decimal math/canonicalization (`backend/app/services/checkout_service.py:33-84, 158-180`). But response serializers intentionally emit a JSON `float` for fractional values (`backend/app/schemas/checkout.py:96-106`; `backend/app/schemas/stock.py:71-80`). Mobile checkout quantity is a JS number and performs number arithmetic (`RegisterScreen.jsx:186-198, 263-283`); inventory creation also uses `Number(...)` (`InventoryScreen.jsx:281-288`). Receiving/returns serialize quantities as decimal strings but calculate via `parseFloat` (`ReceiveStockModal.jsx:25-43`; `ReturnModal.jsx:28-84`). Unsafe binary floating-point risks remain. |
| Unknown cost / zero cost | **IMPLEMENTED BUT UNTESTED** | Checkout ignores client catalog cost and uses server product cost (`backend/app/services/checkout_service.py:172-180`). A custom item marked `cost_unknown` stores null cost/profit and makes sale totals unknown (`:184-225`). Receiving only updates product cost when `unit_cost > 0`; a zero-cost receiving record therefore does not overwrite a prior cost (`backend/app/services/receiving_service.py:54-67`). Not executed against a disposable database in this audit. |
| Offline storage implementation | **VERIFIED** | It is **not** a real local relational database: catalog, cart, outbox, and metadata are JSON strings in `react-native-keychain` services (`frontend/mobile/src/services/offlineDb.js:12-62`). This is durable Keychain-backed JSON plus an in-memory cache, not SQLite/WatermelonDB/Realm. |
| HTTP 409 offline conflicts | **PARTIAL** | `syncWorker` marks a 409 item failed and retains it (`frontend/mobile/src/services/syncWorker.js:79-85`); `offlineDb` can reset failed records to pending (`offlineDb.js:210-227`). There is no observed resolution UX or automatic reconciliation, so recoverability is manual/retry-only. Unit tests cover error mapping but not physical recovery. |
| Logout with a pending outbox | **MISSING** | Mobile logout posts `/auth/logout` and always clears auth storage (`frontend/mobile/src/services/api.js:172-180`), while outbox data uses separate Keychain services (`offlineDb.js:15-18`). No observed logout guard, warning, user choice, ownership binding, or outbox purge/reassignment exists. Pending mutations may remain and later be replayed without a defined user/session policy. |

## Controlled online workflow assessment

“Automated passed” means the mobile Jest run above, not an end-to-end backend or physical-device test. “Physical” is **not performed** for every row.

| Workflow | Source implementation | Automated evidence | Physical | Limitation/risk |
| --- | --- | --- | --- | --- |
| Sign in | Yes: `api.js:124-143`, `AuthContext.jsx:58-61` | `authFlow.test.tsx` passed | Not performed | No device; safe test cashier not identified. |
| Product creation/editing | Yes: `InventoryScreen.jsx:271-338`; API endpoint `products.py:62-123` | Backend tests exist but were not run | Not performed | Mobile sends monetary/stock values through JS `Number`. |
| Product archive/restore | Yes: product PATCH flow in `products.py:104-123` | Backend product tests exist, not run | Not performed | No live safe shop. |
| Category operations | Yes: `categories.py:13-35` and mobile category components | `categoryAndUIModals.test.tsx` passed | Not performed | UI tests are mocked, not backend integration. |
| Stock adjustment | Yes: `products.py:126-145`, `stock_mutation_service.py:21-84` | Backend stock tests exist, not run | Not performed | Must prove actual DB migration/tenant function before writes. |
| Stock receiving | Yes: `receiving.py:13-52`, `receiving_service.py:22-99` | Backend receiving test exists, not run | Not performed | Receiving has an offline queue type but no approved offline scope. |
| Online checkout | Yes: `RegisterScreen.jsx:253-336`, `checkout.py:15-34` | Backend checkout/idempotency tests exist, not run | Not performed | No designated shop; JS floating-point calculations. |
| Sale history | Yes: `checkout.py:36-79`, `SalesHistoryScreen.jsx` | Backend checkout tests exist, not run | Not performed | No end-to-end data evidence. |
| Returns | Yes: `returns.py:13-53`, `ReturnModal.jsx` | Backend returns test exists, not run | Not performed | Decimal UI uses `parseFloat`. |
| Cash sessions | Yes: `cash_sessions.py` service/API and `CashDrawerModal.jsx` | Backend cash-session test exists, not run | Not performed | No live safe cashier/shop. |
| Dashboard/reports | Yes: `AnalysisScreen.jsx` and analysis API | Backend analytics tests exist, not run | Not performed | No live figures verified. |
| App restart/persistence | Auth and Keychain persistence exist: `storage.js:30-108`; offline persistence in `offlineDb.js:35-97` | `authFlow` and `offlineDatastoreAndModals` passed | Not performed | Keychain-backed JSON, not a transactional local DB. |

Offline checkout is deliberately excluded from online-testing approval. Its source exists, but it has the unresolved outbox-key, conflict-recovery, storage, and logout risks above.

## Exact prerequisites before any personal online testing

1. Obtain approval for a **read-only** database inspection and record the current migration revision, the actual target, candidate test-shop ID, and its test-cashier ID. Do not expose credentials.
2. Identify an explicitly designated test shop/cashier, with affirmative confirmation it is not Shop 1, 2, or 3 and that no real/store data is associated with it. Do not create it as part of this audit.
3. Confirm the authenticated test cashier resolves to that shop in the live database and use only that account during testing.
4. Confirm the target remains the intended environment before each session; do not point tests/manual writes at the protected `lumapos` data unless its approved test-shop isolation is established.
5. Connect an Android device through ADB, record model and Android version, configure either `adb reverse tcp:8000 tcp:8000` or a reachable LAN URL, and verify backend liveness plus authenticated API access from the device.
6. Produce and install a debug build only after confirming dependency/build policy permits it, then perform the scoped online workflows manually under the designated cashier.
7. Before any offline work, resolve or explicitly accept the separate offline risks: mismatched outbox keys, 409 resolution, Keychain JSON storage, floating-point arithmetic, and logout with pending records.

## Audit boundaries

No source code, configuration, database records/schemas/migrations, Git history, commits, pushes, resets, seeds, cleans, or test shops were changed. No backend tests, migrations, destructive scripts, Android builds, or physical-device workflows were run.
