# Raftaar Flow POS — Shopkeeper Pilot Readiness Checklist (Part C2)

**Document Date:** 2026-11-22  
**Target Pilot:** Shop 1 (Grocery / Mart Pilot)  
**Target Hardware:** Physical Android Tablet / POS Terminal (Android 10+)

---

## 1. Automated Test Verification Summary

The following test suites have been verified with 100% pass rate locally:

| Test Layer | Verified Test Count | Key Areas Covered |
| :--- | :--- | :--- |
| **Backend Integration & Unit** | **240 passed** (0 failed) | ADR-0004 Security Definer function, tenant isolation, category hierarchy (2 levels max), product variants, pack quantity, DB-backed login lockout, reverse proxy spoofing prevention, CLI password reset & token revocation, idempotency, money precision, logo_url URI scheme validation, collision-safe session/return numbers. |
| **Frontend Mobile (Jest)** | **134 passed** (0 failed) | UI-states kit (skeletons, empty, error/retry, saving state, session expired sheet), offline catalog search, outbox sync worker, partial sync error handling, variant selection modal, confirm dialogs, accessibility labels & minimum touch targets, outbox data persistence across session logout. |
| **Migration Rehearsals** | **2 drills passed** | 1. Fresh install from zero on `lumapos_scratch_fresh`.<br>2. Upgrade path from live backup on `lumapos_scratch_v4` with depth trigger validation. |

---

## 2. Mocked vs Real Components (Honest Separation)

To ensure safety and reliability during the pilot, the boundary between simulated test code, implemented software, and physical hardware must be acknowledged:

### What was Tested with Mocks:
1. **`react-native-keychain`:** Mocked in Jest with an in-memory dictionary. In real runtime, `react-native-keychain` stores encrypted credentials and JSON strings per service key (`offline_catalog`, `offline_cart`, `offline_outbox`), backed by an in-memory memoryStore.
2. **HTTP Transport:** Mocked with MockAdapters / ASGITransport in automated JS tests.
3. **Hardware Barcode Scanner:** Keypress / HID keyboard events simulated; laser scanner not physically connected.

### What is NOT Implemented (Hardware Peripheral Reality):
1. **Thermal Receipt Printer (ESC/POS):** NOT IMPLEMENTED. There is NO thermal printer driver, NO ESC/POS command stream generator, and NO Bluetooth printing library in the mobile codebase. Receipts are rendered exclusively **on-screen** via an interactive digital receipt modal.
2. **Cash Drawer Kick (RJ11):** NOT IMPLEMENTED. Drawer opening is currently manual.
3. **AsyncStorage Subsystem:** NOT USED. `@react-native-async-storage/async-storage` is NOT installed in `package.json`. All local persistent storage operates via `react-native-keychain` service keys.

---

## 3. Mandatory Physical Device Preflight Checklist (Before Shop Pilot)

The following tests **MUST** be performed by an engineer with physical hardware before handing the device to the shopkeeper:

### Category A: Connectivity & Installation
- [ ] **1. APK Installation & Launch:** Install release APK (`app-release.apk`) on target physical tablet running Android 10+. Verify zero startup crashes.
- [ ] **2. Network Configuration:** Connect tablet to store Wi-Fi or USB reverse tethering. Verify connection to backend API (`GET /health` returns HTTP 200).
- [ ] **3. Cleartext Traffic Denial:** Verified in Android manifests: release builds set `android:usesCleartextTraffic="false"` (strictly prohibiting non-HTTPS unencrypted traffic), while debug builds set `android:usesCleartextTraffic="true"` for local development.

### Category B: Peripherals & On-Screen Experience
- [ ] **4. Digital On-Screen Receipt Verification:**
  - Complete a test sale on the Register.
  - Verify receipt modal displays clean itemized breakdown, taxes, total in PKR, and change calculation.
- [ ] **5. Physical Thermal Printer (Future Integration):**
  - Status: **NOT IMPLEMENTED**. To be added in a subsequent hardware phase if the merchant requires paper receipts.
- [ ] **6. Barcode Scanner Hardware:**
  - Connect handheld USB HID or Bluetooth 2D barcode scanner (acting as keyboard input device).
  - Scan real packaged item (EAN-13 / UPC-A). Verify item is immediately added to cart without double-triggering.

### Category C: Network Resiliency & Disconnection Drills
- [ ] **7. Mid-Checkout Airplane Mode Drill:**
  - Add items to cart.
  - Enable Airplane Mode on tablet.
  - Press Checkout (Cash). Verify transaction queues into durable local Outbox (tested in `offlineDatastoreAndModals.test.tsx`).
  - Disable Airplane Mode. Verify Sync Status Bar shows "Syncing" -> "All synced" (0 pending) and sale appears in Sales History.
- [ ] **8. Server 502 / Offline Protection:**
  - Verify Receive Stock and Supplier Return buttons display "Disabled while offline" notice when disconnected from server.

### Category D: Operational Security
- [ ] **9. Cashier Login & Lockout Test:**
  - Enter wrong password 5 times. Verify countdown lockout displays on screen.
  - Wait 120 seconds or run `python -m app.cli reset-password <username>`. Verify cashier can log in immediately and all prior active tokens are revoked.
- [ ] **10. Shift Cash Close Reconciliation:**
  - Complete at least 3 test sales.
  - Perform Daily Cash Close. Verify physical cash in drawer matches expected drawer balance.

---

## 4. P0 Go / No-Go Decision Matrix

| Gate | Requirement | Status |
| :--- | :--- | :--- |
| **G1** | All 240 backend tests pass against disposable test DB | **PASS** |
| **G2** | All 134 frontend mobile tests pass | **PASS** |
| **G3** | Zero direct updates to `products.stock` allowed (ADR-0004 intact) | **PASS** |
| **G4** | Migration rehearsal succeeds on restored scratch database | **PASS** |
| **G5** | Release build strips `console.*` and blocks cleartext traffic | **PASS** |
| **G6** | On-screen digital receipt modal renders formatted PKR totals and change | **PASS** |
| **G7** | Physical ESC/POS thermal printing & RJ11 cash kick | **NOT IMPLEMENTED** (Future Phase) |
| **G8** | Shopkeeper completes 1 mock checkout end-to-end | **PENDING PHYSICAL TEST** |
