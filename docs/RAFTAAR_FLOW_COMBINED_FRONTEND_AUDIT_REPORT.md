# Raftaar Flow Combined Frontend Audit Report

**Audit date:** 17 November 2026 (Asia/Karachi)  
**Mode:** Read-only inspection and reporting.  
**Verdict:** **FAIL**

## Executive summary

The combined source contains the intended M4/M5 integration and Raftaar Flow theme foundation, and static review confirms that the main auth, checkout, and sales endpoint shapes align with the backend source. It is not ready for end-to-end acceptance: TypeScript validation fails on the current theme/App integration; stock movement history is implemented but not rendered or invoked; and dark mode is limited to navigation/app chrome while all screen bodies remain hardcoded light. Runtime, native build, and backend/database tests were not performed in this audit.

## Baseline

- Branch / HEAD: `main` / `116239723660f799e87c07bd9fb5bbc5a59dc77b`.
- The tree was already dirty: tracked changes include M4/M5 files (`InventoryScreen.jsx`, `RegisterScreen.jsx`, `ProfileScreen.jsx`, `api.js`), M5 package/Jest/App changes, and rebranding files. Untracked backend implementation, M5 authentication/sales/storage files, theme files, reports, temporary scripts, and `sandbox/` are present.
- Canonical candidate requirements SHA-256: `CF37CAFDFEA000BF08DF635DAEEC7C69C4414615C9B79B894DFBB6A33123FF74` for `docs/LUMAPOS_BACKEND_REQUIREMENTS_v2.2.4_CANDIDATE.md`.
- Attribution cannot be proved from Git state. The M5 report describes auth/storage/sales additions; the rebranding report describes theme and metadata changes; tracked M4 files contain concurrent uncommitted edits.
- Existing M4/M5/rebranding reports were inspected. Their claims were not accepted without source inspection.

## M5 authentication assessment

**PASS (static contract):** `LoginScreen.jsx` calls `authService.login(username, password)`. `api.js` posts `{ username, password }` to `/api/v1/auth/login`; backend `CashierLoginRequest` endpoint matches. Password is not persisted. `storage.js` uses `react-native-keychain` service `com.raftaarflow.pos.auth`, stores only token/cashier JSON, restores token, verifies `/auth/me`, and clears it during logout or failed startup validation. `AuthContext` supplies a flat cashier identity only; no role hierarchy is implemented.

**MEDIUM — concurrent 401 handling is not guarded.** `api.js` invokes the asynchronous global `onUnauthorizedHandler()` for every protected 401 without an in-flight guard; several failing requests can clear credentials/set state concurrently. Expected: one serialized session invalidation. Actual: duplicate handlers are possible. Impact: avoidable state churn and repeated navigation re-renders. Remediate by deduplicating logout/session-clear work.

**LOW — token is offered to public login.** The request interceptor injects a stored bearer token for every request unless a header already exists; `/auth/login` is not excluded. Expected: public login does not carry an old token. Actual: a stale token may accompany a new login. No password/token logging was found. Exclude public auth paths.

## Checkout and idempotency assessment

**PASS (static contract):** `RegisterScreen.jsx` loads products/categories, filters by name/SKU/category, maintains cart quantities, supports custom items, confirms cash-only checkout, and preserves cart/key on request failure. It sends `/checkout` fields that match `CheckoutRequest` and `CartItemRequest`: UUIDv4 key, item snapshots, `cash`, decimal-compatible values, optional total/count assertions. Backend determines final response and stock mutation.

**PASS (static idempotency lifecycle):** a UUIDv4 key is created per screen/session; quantity/custom-item/price edits generate a new key; failed submission keeps the same key; success clears cart and generates a new key. Duplicate tapping is guarded by `isSubmitting`.

**NOT VERIFIED (runtime):** UUID randomness uses `Math.random`, not cryptographic randomness; its UUID format satisfies backend validation, but collision behavior and simultaneous duplicate-request replay were not exercised against the accepted database/backend revision.

## Sales history assessment

**PASS (static contract):** `SalesHistoryScreen.jsx` uses `GET /sales?limit&offset` and `GET /sales/{id}`, supports pull-to-refresh, pagination, loading/error/empty states, and renders backend sale/detail response fields. Backend endpoints are authenticated and documented newest-first. The detail modal uses returned historical item snapshot fields, not product catalog data, and exposes no mutation control.

**NOT VERIFIED:** ordering, pagination edge cases, and received response values were not runtime tested.

## M4 regression assessment

**PASS (static):** authenticated API interceptor covers protected products, categories, settings, stock, checkout and sales endpoints; low-stock query and stock adjustment endpoint/method match backend. Profile sends expected settings/timezone fields.

**HIGH — movement history is disconnected.** `InventoryScreen.jsx` defines state and functions (`loadMovements`, `openMovementsModal`, etc.) in a compressed line near line 101, but no JSX invokes `openMovementsModal` and no movement modal is rendered. Expected: a user can open and view history. Actual: endpoint service exists but UI is unreachable. Impact: required M4 stock audit trail is unavailable to cashiers. Restore a rendered entry point/modal and test it.

## Backend compatibility

Static source inspection confirms `/api/v1` prefix plus endpoint/method compatibility for login, logout, me, products, stock adjustment/movements, categories, settings, checkout, list sales, and sale detail. Pagination names `limit`/`offset` match. All listed operational endpoints require the cashier dependency except login.

**HIGH — mobile API base URL is not deployment-safe by evidence.** `api.js` defaults to `http://127.0.0.1:8000` unless `process.env.API_BASE_URL` is populated. On a physical device that resolves to the device itself; React Native environment injection is not configured in the inspected native/configuration source. Expected: a configured reachable backend URL. Actual: default likely cannot reach the developer host. Provide platform build-time configuration and verify on Android/iOS; this audit did not change it.

## Rebranding and theme assessment

**PASS:** visible app labels/launch text use Raftaar Flow; Android label and iOS `CFBundleDisplayName` are updated. Theme tokens define light/dark/system colors, use Keychain persistence, observe system appearance, update navigation/status bar, and provide a Profile appearance selector. Internal `lumapos` identifiers remain, appropriately preserving technical IDs.

**HIGH — theme is not screen-complete.** `LoginScreen`, Register, Inventory, Sales History, Analysis, Categories, Profile, `CustomItemModal`, and `EditPricesModal` retain fixed light hex style blocks and do not consume `useTheme()`. Expected: dark styling for cards, inputs, modals, text, and all screens. Actual: only navigation/loading/selector update. Do not accept dark mode as complete.

**MEDIUM — first-paint preference is not gated.** `ThemeProvider` exposes `ready`, but `App.tsx` does not wait for it before rendering. Saved dark preference can flash light/system before Keychain read completes. Gate rendering on theme readiness.

**NOT VERIFIED:** official logo source file is absent from workspace; launcher and image splash assets were not replaced. This is an asset dependency, not grounds to invent a logo.

## Automated verification

| Command | Result | Evidence |
| --- | --- | --- |
| `npm run lint` | PASS with warnings | Exit 0; 90 warnings (inline styles, unused variables, UUID bitwise rules). |
| `npx tsc --noEmit` | FAIL | `App.tsx` reports `colors` inferred as `never` and React Navigation `Theme` lacks required `fonts`; 17 errors. |
| `npm test -- --runInBand` | FAIL | Jest cannot parse `src/context/AuthContext.jsx`: `SyntaxError: Cannot use import statement outside a module`; 0 tests ran. |
| Native Android/iOS build | NOT RUN | SDK/Xcode availability not established; no claim made. |
| Backend tests | NOT RUN | Audit did not target/verify the disposable test database. |

## Findings and remediation order

1. **BLOCKER:** Correct the TypeScript-invalid theme/App integration and require clean `tsc`/bundle checks.
2. **HIGH:** Render/wire stock movement history and validate with a protected endpoint.
3. **HIGH:** Configure/verify device-reachable API base URL.
4. **HIGH:** Migrate every screen/modal from hardcoded light colors to semantic theme tokens; test Light/Dark/System.
5. **MEDIUM:** Fix Jest transform/configuration so tests actually execute, then add auth/checkout/theme tests.
6. **MEDIUM:** Serialize 401 invalidation and prevent bearer injection on public login.
7. **MEDIUM:** Gate initial UI until persisted theme preference resolves.
8. **LOW:** Obtain official logo source assets and create native variants without altering technical identifiers.

## Runtime and acceptance status

No runtime login, checkout, sale, session restoration, stock adjustment, movement history, theme persistence, or API call was executed. No native build was executed. These are material verification gaps in addition to the source findings.

## Files inspected

Git metadata/status; package manifest/lock; App/navigation; auth context; secure storage; API services; UUID utility; Register, Inventory, Profile, Login, Sales History, theme provider/selector; Android/iOS metadata; backend auth/checkout/product routes and checkout schemas; prior M4/M5/rebranding reports; canonical requirements candidate.

## Files changed

Only this audit report was created. No source, configuration, dependency, backend, database, environment, migration, Git index, commit, or branch state was changed by this audit.
