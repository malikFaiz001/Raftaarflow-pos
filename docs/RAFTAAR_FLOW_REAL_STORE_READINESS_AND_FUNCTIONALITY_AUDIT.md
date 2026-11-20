# Raftaar Flow POS — Complete Functionality Implementation Audit

**Audit date:** 20 November 2026 (Asia/Karachi)  
**Scope:** repository-only, read-only audit of the React Native client, FastAPI/SQLAlchemy backend, selected migrations, test sources, package configuration, and Git state.  
**Permitted write:** this report only. No application code, configuration, Git state, running service, database record/schema, or migration was changed.

## 1. Audit scope and limitations

This is an evidence-led codebase audit, not a claim that every planned feature was executed. The working tree was inspected before analysis and already contained modifications; they were preserved. No backend or mobile test command was run because the repository's PostgreSQL-oriented tests create/mutate database records and the audit did not establish a disposable database target. No database metadata/data query, Android device run, login, checkout, printer test, or live cross-tenant request was executed.

Status definitions follow the requested vocabulary. **IMPLEMENTED — TESTED** is used only where test source materially covers an implementation; test execution itself is not claimed. **IMPLEMENTED AND VERIFIED** is not assigned: no current test/device/database results were produced in this audit.

## 2. Project identity and architecture

Raftaar Flow (some technical identifiers still read `lumapos`) is a React Native Android/iOS mobile client plus FastAPI API, SQLAlchemy ORM, Alembic migrations, and PostgreSQL-oriented persistence. `frontend/mobile/package.json` identifies React Native 0.88, Axios, React Navigation, Keychain, and Jest. It does **not** include SQLite, Realm, WatermelonDB, MMKV, or another local relational/offline database dependency.

The backend uses endpoint → service → repository → SQLAlchemy model layering. Core models include `shops`, `cashiers`, `categories`, `products`, `stock_movements`, `sales`, and `sale_items`. The approved ADR-0004 stock path is preserved in code: `StockMovementRepository.mutate_stock` calls `public.fn_mutate_product_stock`.

## 3. Preserved Git working-tree state

`git status --short` at audit start showed pre-existing modifications:

- Modified: `frontend/mobile/.gitignore`, `App.tsx`, API configuration/interceptor tests, category modal/screen, inventory, login, profile, register/POS, registration, sales-history, and API service files.
- Untracked: `docs/RAFTAAR_FLOW_REAL_STORE_READINESS_AND_FUNCTIONALITY_AUDIT.md`, `frontend/mobile/__tests__/apiError.test.ts`, `frontend/mobile/src/services/apiError.js`.

This report is an additional untracked file. No listed file was altered by the audit.

## 4. Evidence map

| Layer | Directly inspected evidence |
|---|---|
| Mobile persistence/API | `frontend/mobile/src/services/storage.js`, `services/api.js`, `config/apiConfig.js`, `context/AuthContext.jsx` |
| Mobile functions | `screens/RegisterScreen.jsx`, `InventoryScreen.jsx`, `AnalysisScreen.jsx`, `SalesHistoryScreen.jsx`, `ProfileScreen.jsx` (partially) |
| API | product, category, checkout/sales, analysis, settings, and auth endpoint modules |
| Business layer | product, checkout, stock mutation, analytics services; product and stock-movement repositories |
| Database model | product, category, sale/sale item, stock movement, shop/cashier models; schemas |
| Security/tests | ADR-0004 migration/test paths and representative product/multitenant/security test sources |

## 5. Key architecture findings

1. The client is **online-dependent**, not offline-first. Keychain stores JWT/cashier/shop information only (`storage.js:24-108`); products, sales, cart, stock, receipts, and queues are not locally persisted.
2. Axios has a 10-second backend timeout and intentionally does not auto-retry mutating requests (`api.js:7-16`). This avoids blind duplicate POSTs but is not synchronization.
3. Checkout is server-side transactional and has UUIDv4 idempotency (`schemas/checkout.py:44-69`; `checkout_service.py:101-120`), which protects online retry/lost-response cases if the same key is retained. The client does not persist a retry payload/key after termination.
4. Core tenant design is sound: current cashier determines `shop_id`; products, categories, sales, items, and movements include tenant ownership and composite FK protections. Runtime IDOR/deployed-schema verification remains unperformed.
5. Product archive/restore exists at the backend API level as `PATCH /products/{id}` with `is_active`; there is no product `DELETE` route. The mobile API service exposes no archive/restore method, so it is backend-only unless UI code bypasses that service (not found in inspected source).
6. Categories have both `is_active` support and a hard-delete endpoint for empty categories. This is inconsistent with an all-soft-delete policy.
7. Stock and sale quantities are integers throughout inspected model/schema paths. Weighed/fractional sales are not supported.
8. Receipt display/history exists; no Android print, Bluetooth, PDF/share, 58/80mm, cash-tendered/change, or offline-receipt implementation was found.
9. There is no purchase/receiving module, returns/refunds module, cash-drawer session module, supplier/customer/credit module, or batch/expiry module in the discovered models/endpoints/dependencies.
10. Stock adjustment and checkout correctly use the ADR-0004 mutation repository path. One repository weakness exists: `StockMovementRepository.list_by_product_id` filters only `product_id`, not `shop_id` (`stock_movement_repo.py:59-73`). Global product primary keys currently limit practical leakage, and the calling service first verifies current-shop ownership, but this is still an incomplete defense-in-depth tenant query.

## 6. Module A — Dashboard

Dashboard equivalent evidence is `AnalysisScreen.jsx` backed by `GET /analysis` and `AnalyticsService.get_analysis`. It is reporting/analytics, not a separately established “today dashboard.” Default period is the **current calendar month**, not today (`analytics_service.py:40-51`).

| ID | Functionality | Status | Evidence and limitation |
|---|---|---|---|
| A01 | Today total sales | PARTIALLY IMPLEMENTED | `/analysis` aggregates a requested date range; default is month. Caller may pass dates, but a dedicated today calculation/UI was not proven. |
| A02 | Transaction count | IMPLEMENTED — UNVERIFIED | `count(Sale.id)` is tenant/range/status filtered (`analytics_service.py:53-73`). |
| A03 | Today profit | PARTIALLY IMPLEMENTED | Gross-profit snapshots are summed; default period is month; unknown costs are surfaced as incomplete. |
| A04 | Inventory value | NOT IMPLEMENTED | No inventory-value query/response field found in `AnalysisResponse`/service. |
| A05 | Low stock | IMPLEMENTED — UNVERIFIED | tenant query counts active products where `stock <= min_stock` (`:75-81`). |
| A06 | Out of stock | NOT IMPLEMENTED | No separate stock=0 calculation found. |
| A07 | Recent transactions | IMPLEMENTED — UNVERIFIED | `GET /sales` is scoped to current shop with pagination/date filters. |
| A08 | Quick checkout access | UNKNOWN / NOT INSPECTED | Navigation source not fully inspected. |
| A09 | Inventory shortcuts | UNKNOWN / NOT INSPECTED | Navigation source not fully inspected. |
| A10 | Offline dashboard | NOT IMPLEMENTED | All analysis fetches use Axios/backend; no cache/local analytics store exists. |

Analytics uses sale snapshots rather than live product price for sales totals/category (`analytics_service.py:53-105`), which is correct. It has no returns netting because returns do not exist.

## 7. Module B — Products and inventory

| ID | Functionality | Status | Evidence and limitation |
|---|---|---|---|
| B01 | Add products | IMPLEMENTED — TESTED | `POST /products`; service validates category and tenant SKU, creates product, records initial stock via ADR-0004 (`product_service.py:59-122`). Tests exist including initial-stock transaction tests. |
| B02 | Edit products | IMPLEMENTED — TESTED | `PUT /products/{id}` tenant lookup, optimistic version handling, category/SKU validation (`:124-184`). |
| B03 | Archive products | BACKEND ONLY | `PATCH /products/{id}` accepts `is_active`; no product archive client method was found. |
| B04 | Restore products | BACKEND ONLY | Patch `is_active=true` rejects collision with another active SKU (`:172-178`); no client restore UI/service found. |
| B05 | Product name | IMPLEMENTED — UNVERIFIED | Pydantic trims/rejects blank name; `String(255)`. Unicode is not prohibited but not test-proven. |
| B06 | SKU/barcode | IMPLEMENTED — UNVERIFIED | SKU unique per shop among active products; barcode is merely schema alias mapped to SKU (`schemas/product.py:13-27, 123-124`), not separate barcode storage. |
| B07 | Purchase cost | IMPLEMENTED — UNVERIFIED | Numeric money schema/model; cost snapshot used at checkout. No purchase-cost history/receiving policy. |
| B08 | Selling price | IMPLEMENTED — UNVERIFIED | Two-decimal money validation and server checkout calculation. |
| B09 | Available stock | IMPLEMENTED — TESTED | `products.stock` source of truth, controlled stock service/function path. |
| B10 | Minimum stock | IMPLEMENTED — UNVERIFIED | Integer, nonnegative threshold; analytics applies `<=`. |
| B11 | Units | PARTIALLY IMPLEMENTED | Free-text non-empty string/default `Piece`; no approved enum/conversion/precision semantics. |
| B12 | Categories | PARTIALLY IMPLEMENTED | CRUD/endpoints and active state exist; delete is hard delete only when empty. No confirmed mobile archive/restore. |
| B13 | Product search | IMPLEMENTED — UNVERIFIED | Backend `ILIKE` name/SKU query; register screen also filters fetched list. No offline index/cache. |
| B14 | Barcode lookup | PARTIALLY IMPLEMENTED | Exact client matching against `barcode`/SKU in POS; no camera/hardware integration dependency. |
| B15 | Low-stock alerts | IMPLEMENTED — UNVERIFIED | Backend condition exists; full frontend alert lifecycle unverified. |
| B16 | Inventory valuation | NOT IMPLEMENTED | No aggregate valuation implementation found. |
| B17 | Stock history | IMPLEMENTED — TESTED | movement ledger endpoint/service/model exists; repository missing explicit shop filter noted above. |
| B18 | Package sizes | PARTIALLY IMPLEMENTED | Separate product records can model each size with independent SKU/prices/stock; no parent/variant/pack-size model. |
| B19 | Decimal quantities | BLOCKED BY ARCHITECTURE | Product stock/min stock, sale item quantity, checkout schema, and movement quantities are integers. |
| B20 | Product data offline | NOT IMPLEMENTED | No local product persistence. |
| B21 | Product synchronization | NOT IMPLEMENTED | No local store, outbox, sync API, conflict policy, or reconciliation engine. |

### Archive/delete conclusion

The actual product operation is **archive/restore via `is_active`**, not hard deletion: endpoint `PATCH /products/{id}` is explicitly described as “toggle archival status” (`endpoints/products.py:104-123`), and service checks restoration SKU collisions. Checkout rejects inactive products (`checkout_service.py:143-149`), so archived products cannot be sold through checkout. Product listing defaults `is_active=None`, meaning the API returns active **and archived** products unless client supplies a filter (`product_repo.py:48-90`); this is a UX/data-visibility risk. The mobile `productService` has list/create/update/stock/movements only (`api.js:190-216`), therefore the complete user workflow is not established.

Historical sale records are preserved by restrictive composite FK plus sale-item snapshots; physical product deletion route was not found. SKU reuse is allowed only after archive because unique index is partial to active products; restore is blocked if that SKU is now active elsewhere in the same shop.

## 8. Module C — Checkout/POS

| ID | Functionality | Status | Evidence and limitation |
|---|---|---|---|
| C01 | Search products | IMPLEMENTED — UNVERIFIED | POS client search after API-loaded catalog; backend searchable by name/SKU. |
| C02 | Barcode scanning | PARTIALLY IMPLEMENTED | Text/button handler matches code; no camera/scanner/permission library or device proof. |
| C03 | Add cart items | IMPLEMENTED — UNVERIFIED | `RegisterScreen` maintains React state; no durability. |
| C04 | Change quantities | IMPLEMENTED — UNVERIFIED | Integer limits checked client/server; decimal absent. |
| C05 | Remove items | IMPLEMENTED — UNVERIFIED | Cart state removal logic exists in POS source. |
| C06 | Price override | IMPLEMENTED — UNVERIFIED | Client sends line `unit_sale_price`; backend computes from that agreed price. No separate authorization (all cashiers equal by decision). |
| C07 | Line totals | IMPLEMENTED — UNVERIFIED | Backend `Decimal(qty) * unit_sale`, rounded 2dp. |
| C08 | Final bill | IMPLEMENTED — UNVERIFIED | Server asserts optional client total/items count; cash-only, no order discount/tax fields. |
| C09 | Stock validation | IMPLEMENTED — TESTED | Tenant-scoped row lock, active test, aggregate requested quantity versus stock. |
| C10 | Cash payment | IMPLEMENTED — TESTED | Schema/model constrain payment to `cash`, sale to `completed`. |
| C11 | Sale number | IMPLEMENTED — UNVERIFIED | Service invokes repository `next_sale_number`; database `sale_number` is unique. |
| C12 | Checkout idempotency | IMPLEMENTED — TESTED | UUIDv4 key, advisory lock, payload hash, tenant-scoped existing sale behavior. |
| C13 | Sale persistence | IMPLEMENTED — TESTED | Sale and immutable sale-item snapshots are created in server transaction. |
| C14 | Stock deduction | IMPLEMENTED — TESTED | Calls ADR-0004 function with `SALE_DEDUCTION`. |
| C15 | Offline checkout | NOT IMPLEMENTED | Checkout is `POST /checkout`; no local sale/stock/cart database or queue. |
| C16 | Offline receipt | NOT IMPLEMENTED | Receipt derives from completed server sale/UI state; no persistent local receipt. |
| C17 | Offline sale queue | NOT IMPLEMENTED | No queue model/storage/dependency/API. |
| C18 | Retry safety | PARTIALLY IMPLEMENTED | Server idempotency is strong only if original key/payload are retained and resent; client retains neither durably. |
| C19 | App restart recovery | NOT IMPLEMENTED | Cart/pending checkout are React state, not persisted. |
| C20 | Server reconciliation | NOT IMPLEMENTED | No synchronization/reconciliation implementation. |

Checkout service details: it locks only products within `cashier.shop_id` (`checkout_service.py:122-141`), refuses archived/insufficient stock (`:143-156`), snapshots product name/SKU/category/cost/price, keeps unknown custom-item cost from fabricating profit, creates sale/item records, then deducts using the function (`:158-279`). This is solid online transaction architecture worth preserving.

## 9. Module D — Billing, receipts, and printing

| ID | Functionality | Status | Evidence and limitation |
|---|---|---|---|
| D01 | Receipt generation/display | IMPLEMENTED — UNVERIFIED | POS completed-sale modal and `SalesHistoryScreen` itemized detail. |
| D02 | Shop details | PARTIALLY IMPLEMENTED | Shop settings fields exist; POS receipt contents/configuration use needs runtime review. |
| D03 | Receipt number | IMPLEMENTED — UNVERIFIED | persistent unique `sale_number`. |
| D04 | Date/time | IMPLEMENTED — UNVERIFIED | sale timestamp; history formats browser/device locale, analysis uses shop timezone. |
| D05-D07 | Item/line/final amount | IMPLEMENTED — UNVERIFIED | immutable sale snapshots and detail UI. |
| D08 | Cash payment detail | IMPLEMENTED — UNVERIFIED | cash is stored/displayed. |
| D09 | Cash received | NOT IMPLEMENTED | No tendered-cash field found. |
| D10 | Change returned | NOT IMPLEMENTED | No calculation/storage/UI found. |
| D11 | Reprint | PARTIALLY IMPLEMENTED | historical receipt detail can be reopened; no print/reprint output. |
| D12 | Digital sharing | NOT IMPLEMENTED | no PDF/image/share library found. |
| D13 | Bluetooth printing | NOT IMPLEMENTED | no Bluetooth/printer dependency or integration found. |
| D14-D15 | 58/80mm layout | NOT IMPLEMENTED | no printer layout implementation found. |
| D16 | Print preview | PARTIALLY IMPLEMENTED | screen modal resembles receipt; no printer-target preview. |
| D17-D18 | Offline/pending receipts | NOT IMPLEMENTED | no offline sale state. |

## 10. Module E — Stock receiving/purchases

| ID range | Status | Finding |
|---|---|---|
| E01-E12 | NOT IMPLEMENTED | No receiving/purchase/supplier model, endpoint, service, UI, history, cost-policy, or offline workflow was found. ADR movement type `RECEIVING_STOCK` exists, but generic function support is not a receiving module. The app exposes target-stock manual adjustment, which cannot capture supplier, quantities/costs/invoice/atomic receiving record. |

## 11. Module F — Stock adjustments/history

| ID | Functionality | Status | Evidence and limitation |
|---|---|---|---|
| F01 | Physical count | PARTIALLY IMPLEMENTED | Inventory target-stock stepper/correction, no dedicated count session. |
| F02-F03 | Increase/decrease | IMPLEMENTED — TESTED | tenant scoped adjustment to nonnegative target; function records count correction. |
| F04 | Damage | PARTIALLY IMPLEMENTED | ledger supports `DAMAGE_OR_LOSS`, but mobile/API workflow uses count correction; no damage UI/type selection established. |
| F05 | Expiry | NOT IMPLEMENTED | no expiry records/fields/workflow. |
| F06 | Lost stock | PARTIALLY IMPLEMENTED | function has damage/loss type, no dedicated workflow. |
| F07 | Reason | IMPLEMENTED — UNVERIFIED | adjustment accepts optional reason; defaults to manual-adjustment reason. |
| F08-F10 | Before/after/history | IMPLEMENTED — TESTED | ledger model stores delta, previous/new and endpoint reads movements. |
| F11 | Offline adjustments | NOT IMPLEMENTED | backend PUT only; no local persistence/outbox. |
| F12 | Mutation security | IMPLEMENTED — TESTED | function path and ADR security tests exist; deployed grants unverified. |

`StockMutationService.adjust_stock` locks product by `(shop_id, product_id)`, validates no negative stock, uses a no-op delta, and calls the trusted function (`stock_mutation_service.py:20-76`). ADR test source includes direct stock update and movement-insert denial tests plus function execution/concurrency/rollback scenarios. These are valuable tests but have **not been executed in this audit**.

## 12. Module G — Sales, returns, and refunds

| ID | Functionality | Status | Evidence and limitation |
|---|---|---|---|
| G01 | Sales list | IMPLEMENTED — UNVERIFIED | `/sales`, current shop scoped/paginated. |
| G02 | Receipt-number search | NOT IMPLEMENTED | no query parameter/UI search found. |
| G03 | Date filtering | IMPLEMENTED — UNVERIFIED | backend start/end filters. |
| G04 | Detail | IMPLEMENTED — UNVERIFIED | `/sales/{sale_id}` and detail modal. |
| G05 | Receipt re-open | PARTIALLY IMPLEMENTED | view history detail; physical reprint absent. |
| G06-G12 | Returns/refunds/return history/offline returns | NOT IMPLEMENTED | no return table/model/endpoint/UI; sale status constraint is `completed` only. |
| G13 | Session attribution | NOT IMPLEMENTED | sale has cashier, no cash-session ID/model. |

Completed sales are immutable in intention. Returns must be future separate records linked to sales; editing/deleting completed sales is neither implemented nor acceptable.

## 13. Module H — Cash drawer/daily closing

All H01-H14 are **NOT IMPLEMENTED**. No cash-session, opening balance, pay-in/out, actual count, expected-versus-actual calculation, closing record, sale session FK, offline session, or closed-session control was found.

## 14. Module I — Reports and analytics

| ID | Status | Finding |
|---|---|---|
| I01-I06 | PARTIALLY IMPLEMENTED | date-range, transaction count, average bill and gross sales are server analytics; default monthly period, no returns/net-sales deduction. |
| I07 | IMPLEMENTED — UNVERIFIED | uses sale cost snapshots; `gross_profit_is_complete` signals unknown cost. |
| I08 | NOT IMPLEMENTED | category share exists, best-seller aggregation was not found. |
| I09 | IMPLEMENTED — UNVERIFIED | active low-stock count. |
| I10-I13 | NOT IMPLEMENTED | no out-of-stock, valuation, movement report, or cash-close report implementation found. |
| I14-I15 | NOT IMPLEMENTED | no local analytics/sync state. |

Tenant filters occur in inspected analytics SQL (`Sale.shop_id == shop_id`, `Product.shop_id == shop_id`). No physical/database execution validates actual deployed query behavior.

## 15. Module J — Shop profile/settings

| ID | Status | Finding |
|---|---|---|
| J01/J03/J04 | IMPLEMENTED — UNVERIFIED | `GET/PUT /settings` uses authenticated cashier shop ID; fields include name/phone/address. |
| J02 | IMPLEMENTED — UNVERIFIED | backend upload validates image content and persists through settings service; Profile UI previously labels upload mock, so end-to-end UI is unverified. |
| J05 | PARTIALLY IMPLEMENTED | UI formats `Rs.` with `en-IN`; no stored currency setting/multi-currency model found. |
| J06 | PARTIALLY IMPLEMENTED | shop receipt fields persist; printer-specific config not found. |
| J07 | NOT IMPLEMENTED | no printer settings. |
| J08 | NOT IMPLEMENTED | tax-info text field exists; no tax calculation/configuration. |
| J09 | PARTIALLY IMPLEMENTED | free-text product unit, no preferences/conversion. |
| J10-J12 | NOT IMPLEMENTED | no backup, sync status, or offline settings store. |

## 16. Module K — Offline database and synchronization (critical conclusion)

### K1: local persistence

| ID | Status | Direct evidence |
|---|---|---|
| K01 local database | NOT IMPLEMENTED | package dependencies have Keychain but no SQLite/Realm/WatermelonDB/MMKV; no local schema/migration found. |
| K02-K04 products/categories/settings | NOT IMPLEMENTED | fetched via Axios from backend; only auth object/token persisted. |
| K05 cart | NOT IMPLEMENTED | React component state only. |
| K06-K07 local sales/items | NOT IMPLEMENTED | only server checkout request and server response. |
| K08 local stock | NOT IMPLEMENTED | server product data only. |
| K09 receipts | NOT IMPLEMENTED | detail/display fetched from server. |
| K10-K12 adjustments/returns/cash sessions | NOT IMPLEMENTED | no durable local structures; later two features do not exist online either. |

`storage.js` specifically uses `react-native-keychain` to save/retrieve/reset access token plus serialized cashier/shop metadata (`:24-108`). It is secure credential persistence, not an offline business database. `api.js` calls Axios endpoints for every business action (`:190-285`).

### K2: synchronization engine

K13-K27 are **NOT IMPLEMENTED**: no persistent outbox, operation state, operation IDs beyond checkout's request idempotency key, retry queue, restart replay, conflict detection/resolution, partial-failure recovery, response reconciliation, ordering, or transaction dependency manager was found.

### K3: network scenario assessment

| Scenario | Expected current behavior | Status/risk |
|---|---|---|
| Offline before app open / restart offline | remembered token may be available, but protected screens require backend fetches. | No usable offline business state. |
| Disconnect while browsing | Axios fails/timeouts and UI error handling/toast occurs. | No cached catalogue/history fallback. |
| Disconnect during checkout/adjustment | request fails or response is lost; no durable pending operation. | Cashier cannot know/recover reliably after app termination. |
| Server commits but response lost | backend would return existing sale for same idempotency key/payload. | Only partially safe: client does not durably retain key/payload/retry task. |
| App terminated pending sale | React state lost. | No recovery. |
| Connectivity returns | user must manually reload/retry; nothing syncs. | No reconciliation. |
| Server product changes / two devices | online optimistic product version exists for product updates. | No offline conflict policy/merge. |
| Logout/token expiry with unsynced data | logout clears Keychain even if backend unavailable (`api.js:172-180`). | No pending-data protection because no queue; would be unsafe if one were added without changes. |

### K4: direct offline verdict

Raftaar Flow is **not genuinely offline-first today**. It is an online React Native POS with securely persisted login credentials and server-side checkout idempotency. It cannot complete checkout, stock adjustment, sale history, inventory lookup, receipt retrieval, or synchronization without backend connectivity. It has no durable local database and no synchronization engine. The intended one-phone deployment does not remove this blocker: a single device still loses availability on internet/backend failure.

## 17. Module L — authentication, security, backups, and isolation

| ID | Status | Finding |
|---|---|---|
| L01 registration | IMPLEMENTED — UNVERIFIED | registration endpoint/UI/service present. |
| L02 sign-in | IMPLEMENTED — UNVERIFIED | backend auth plus Bearer interceptor/Keychain persistence. |
| L03 forgot password | NOT IMPLEMENTED | no route/screen/service found. |
| L04 logout | IMPLEMENTED — UNVERIFIED | backend logout attempted, local credentials always cleared. |
| L05 session | PARTIALLY IMPLEMENTED | remembered JWT/cashier in Keychain and 401 invalidation; offline expiry behavior unaddressed. |
| L06/L15 tenant isolation | IMPLEMENTED — TESTED | endpoints resolve `current_cashier.shop_id`; composite tenant FKs and multitenant test suites exist. No live IDOR run. |
| L07 local-data protection | PARTIALLY IMPLEMENTED | auth credentials use Keychain; no local business DB to assess. |
| L08 API security | IMPLEMENTED — UNVERIFIED | auth dependency/interceptor pattern; exhaustive route review/deployment proof absent. |
| L09 stock security | IMPLEMENTED — TESTED | ADR function/repository and security test source cover denied direct stock/ledger mutations. |
| L10-L12 backups/restore | UNKNOWN / NOT INSPECTED | scripts/docs exist but no schedule/actual restoration evidence was inspected. |
| L13 sync error logging | NOT IMPLEMENTED | no sync system. |
| L14 pending data protection | NOT IMPLEMENTED | no pending operation mechanism. |

Tenant enforcement examples: product routes pass `current_cashier.shop_id` (`endpoints/products.py:25-44, 69-101`); checkout product locking filters tenant (`checkout_service.py:122-141`); sales service receives tenant; settings uses current-shop ID; analysis filters all shown aggregate queries. The database design also links `(shop_id, category_id)`, `(shop_id, sale_id)`, and `(shop_id, product_id)` through composite foreign keys. Nevertheless, a full live access-control test is still required, and the stock-movement list repository should add `shop_id` to its SQL predicate for defense in depth.

## 18. Additional grocery functionality

| ID | Feature | Status |
|---|---|---|
| M01-M03 | Suppliers/purchase orders/history | NOT IMPLEMENTED |
| M04-M05 | Expiry and batch/lot | NOT IMPLEMENTED |
| M06 | Customer credit/udhaar | NOT IMPLEMENTED |
| M07 | Camera barcode scanner | NOT IMPLEMENTED |
| M08 | Multiple devices | PARTIALLY IMPLEMENTED | server supports accounts/tenant design, but no offline sync/conflict/device workflow. |
| M09 | Multiple cashiers | BLOCKED BY ARCHITECTURE / UNVERIFIED | Shop model uses single `cashier` relationship; source search found unique shop mapping. |
| M10 | Multiple branches | NOT IMPLEMENTED | shops are tenants, not related branches/inventory transfers. |
| M11 | Accounting integration | NOT IMPLEMENTED |
| M12 | Urdu/Unicode names | IMPLEMENTED — UNVERIFIED | Unicode-capable strings/Pydantic do not prohibit it; no device/database test. |
| M13 | Tax configuration | NOT IMPLEMENTED | only tax information text, not calculations. |
| M14 | Thermal printer | NOT IMPLEMENTED |

## 19. Tests and Android readiness

### Test evidence

Backend pytest suite includes auth, registration, product, category, stock, checkout, idempotency, analytics, multitenancy, PostgreSQL integration, migrations, settings, and ADR-0004 test files. Representative ADR test source tests database permissions, function execution, atomic rollback, concurrency, initial stock ledger, and version increments. Mobile Jest files cover app/auth/theme/API config/interceptor/errors/category UI/UUID.

**Latest execution result: UNKNOWN.** Source presence is not a passing result. Tests were not run because they are capable of creating test products/categories and executing SQL; no disposable target was established. Offline/sync tests were not found because the feature is absent. There is no shown ESLint/build/TypeScript execution result.

### Android/physical-device

Android project and API resolver are present. `apiConfig.js` supports `adb reverse` loopback and LAN developer configuration, but production requires explicit `API_BASE_URL` (`:4-118`). Existing contextual claim of ADB/reverse/health/Metro configuration is not a device login or feature test. Physical Android login, inventory, checkout, receipt, offline operation, sync, and printing: **UNKNOWN / NOT VERIFIED**.

## 20. Functionality-status summary

Counts are conservative and count grouped requirements once; detailed tables above govern where a range aggregates multiple requested IDs.

| Module | Implemented | Partial | Missing | Broken | Unverified | Overall |
|---|---:|---:|---:|---:|---:|---|
| Dashboard | 3 | 2 | 2 | 0 | 3 | Partial |
| Products/Inventory | 11 | 5 | 2 | 0 | 3 | Partial |
| Checkout | 10 | 3 | 5 | 0 | 2 | Online-only |
| Billing/Printing | 6 | 3 | 9 | 0 | 0 | Partial/no printing |
| Stock receiving | 0 | 0 | 12 | 0 | 0 | Missing |
| Stock adjustments | 6 | 3 | 2 | 0 | 1 | Partial |
| Sales/returns | 3 | 1 | 9 | 0 | 0 | Missing returns |
| Cash drawer | 0 | 0 | 14 | 0 | 0 | Missing |
| Reports | 4 | 2 | 7 | 0 | 2 | Partial |
| Shop settings | 4 | 3 | 5 | 0 | 0 | Partial |
| Offline/sync | 0 | 1 | 26 | 0 | 0 | Not implemented |
| Security/backup | 5 | 2 | 3 | 0 | 5 | Partially verified |

No item is listed as **IMPLEMENTED AND VERIFIED** because no current runtime or test execution evidence was generated.

## 21. Critical missing functionality before a supervised grocery pilot

1. **Offline-first database and sync**: fundamental stated product requirement, entirely absent. This is the principal blocker.
2. **Durable offline checkout/stock queue and reconciliation**: without it, failed connectivity means no sale/stock operation and lost-response recovery is not user-safe across restart.
3. **Decimal quantities** if store sells loose kg/litre goods: current integer design cannot represent them.
4. **Complete archive/restore UI**: backend supports it but mobile has no service/UI workflow; product list default also includes archived rows unless filtered.
5. **Physical testing of online critical path**: device login, API connection, inventory, checkout, stock deduction, sales history, tenant rejection.
6. **Backup/restore evidence**: business data must be recoverable before operational dependence.

For normal daily operations after pilot, add returns/refunds, cash handling/closing, receiving/purchases, and printer workflow according to actual shop requirements. These are not merely cosmetic omissions.

## 22. Implementation worth preserving

- Server-side transactional checkout with row locks, stock validation, immutable price/cost snapshots, cash-only constraint, and idempotency.
- ADR-0004 function-based stock mutation and its intended least-privilege controls; do not casually replace it.
- Tenant-owned models, composite FKs, service-level tenant lookup, and shop-scoped analytics.
- Product optimistic concurrency version and restoration SKU collision handling.
- Exact two-decimal money validation and explicit unknown-cost profit behavior.
- Secure Keychain handling of remembered authentication and same-host-only Bearer injection.

## 23. Architecture risks and unresolved decisions

### Confirmed limitations

- No offline local business datastore/sync.
- Integer-only quantities.
- Backend-only product archive/restore.
- Hard deletion for empty categories.
- No return, receiving, cash-session, or printer modules.
- Stock movement list SQL misses an explicit tenant predicate.

### Risks requiring deployment verification

- Actual database role/grant/function body may differ from migration/model source.
- All endpoint IDOR protections and deployed migrations need real, isolated cross-shop tests.
- API/server availability/security, backup schedule, retention, and restore drill evidence are unavailable.

### Business decisions not derivable from code

- Whether pilot stock contains loose weighed/volume goods.
- Cost policy for receiving (last purchase, weighted average, batch cost).
- Return/refund and damaged-goods policy.
- Tendered cash/change process.
- Required printer model/paper widths and receipt compliance.
- Required offline duration, conflict policy, and backup retention.
- Whether multi-cashier/device capability is a future requirement or excluded release scope.

## 24. Store-readiness verdicts

### A. Observational store visit — READY

It is safe to visit a store to observe workflows, interview staff, scan packaging/unit/barcode practices, identify cash/refund/receiving workflows, and gather printer/offline requirements. Do not transact with the system using store data.

### B. Controlled supervised pilot — CONDITIONAL / NOT READY for stated offline requirement

It can support a tightly supervised **online-only** test-shop exercise with disposable data after proving Android connectivity, login, tenant isolation, product create/edit/archive behavior, online cash checkout, server stock deduction, idempotency retry, and backup/restore. It is not ready for a pilot that claims offline operation, loose-weight goods, returns, printing, or real financial daily closure.

### C. Daily business use — NOT READY

Daily dependence is not supported by evidence. Offline-first is absent; no durable recovery/sync, cash drawer close, returns/refunds, purchasing/receiving, printer, physical verification, or executed deployment test evidence exists.

## 25. Recommended next steps, priority order

1. Decide whether offline operation is truly non-negotiable for the first pilot; if yes, create an approved offline data/sync design before implementation.
2. Execute safe isolated integration tests and physical-device online smoke tests; document exact results.
3. Implement/verify the mobile archive/restore workflow and ensure normal list/POS queries explicitly request active products.
4. Decide loose-weight scope. Do not use for fractional goods without a full decimal-quantity ADR/migration/API/UI/ledger/reporting plan compatible with ADR-0004.
5. Define pilot return/refund, stock receiving, damage/expiry, cash-close, receipt/printer, and backup/restore requirements based on observed shop workflow.
6. Add tenant predicate to stock movement repository and perform comprehensive endpoint IDOR tests as a separately approved change/test plan.

## 26. API inventory (inspected)

| Route | Function |
|---|---|
| `GET/POST /products`, `GET/PUT/PATCH /products/{id}` | tenant catalogue, edit, archive/restore |
| `PUT /products/{id}/stock`, `GET /products/{id}/movements` | adjustment and ledger history |
| `GET/POST /categories`, `PUT/DELETE /categories/{id}` | tenant category CRUD/hard empty delete |
| `POST /checkout`, `GET /sales`, `GET /sales/{id}` | checkout and history/details |
| `GET /analysis` | tenant sales analytics |
| `GET/PUT /settings`, `GET/POST /settings/logo` | tenant shop settings/logo |
| auth routes | registration/login/logout/current-user, present but not fully endpoint-read in this audit |

## 27. Source references

- `frontend/mobile/src/services/storage.js:24-108` — Keychain auth persistence only.
- `frontend/mobile/src/services/api.js:7-16, 124-285` — online Axios services/no automatic retries/API inventory.
- `frontend/mobile/src/config/apiConfig.js:4-118` — development/device URL resolution and production explicit configuration.
- `backend/app/api/v1/endpoints/products.py:19-167` — tenant product CRUD/archive/stock/movements routes.
- `backend/app/services/product_service.py:59-184` — initial stock, catalogue update, archive/restore behavior.
- `backend/app/repositories/product_repo.py:15-90` — tenant product queries/search/default archival filter behavior.
- `backend/app/schemas/product.py:11-132` — SKU/barcode alias, integer stock, free-text unit.
- `backend/app/schemas/checkout.py:12-69` — integer quantity/cash/idempotency request requirements.
- `backend/app/api/v1/endpoints/checkout.py:15-77` and `services/checkout_service.py:94-304` — online checkout/sales paths.
- `backend/app/services/stock_mutation_service.py:20-95`; `repositories/stock_movement_repo.py:14-73` — stock function/ledger list behavior.
- `backend/app/services/analytics_service.py:23-177` — reporting calculations and tenant filters.
- `backend/app/api/v1/endpoints/settings.py:12-114` — current-shop settings/logo operations.
- `backend/tests/test_adr0004_security_definer.py` — security/concurrency/ledger tests present, not executed.

