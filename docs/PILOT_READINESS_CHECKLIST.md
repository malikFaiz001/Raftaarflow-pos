# Raftaar Flow POS — Shopkeeper Pilot Readiness Checklist (Part C2)

**Document Date:** 2026-11-22  
**Target Pilot:** Shop 1 (Grocery / Mart Pilot)  
**Target Hardware:** Physical Android Tablet / POS Terminal (Android 10+)

---

## 1. Automated Test Verification Summary

The following test suites have been verified with 100% pass rate locally:

| Test Layer | Verified Test Count | Key Areas Covered |
| :--- | :--- | :--- |
| **Backend Integration & Unit** | **237 passed** (0 failed) | ADR-0004 Security Definer function, tenant isolation, category hierarchy (2 levels max), product variants, pack quantity, DB-backed login lockout, reverse proxy spoofing prevention, CLI password reset, idempotency, money precision. |
| **Frontend Mobile (Jest)** | **133 passed** (0 failed) | UI-states kit (skeletons, empty, error/retry, saving state, session expired sheet), offline catalog search, outbox sync worker, partial sync error handling, variant selection modal, confirm dialogs. |
| **Migration Rehearsals** | **2 drills passed** | 1. Fresh install from zero on `lumapos_scratch_fresh`.<br>2. Upgrade path from live backup on `lumapos_scratch_v4` with depth trigger validation. |

---

## 2. Mocked vs Real Components (Honest Separation)

To ensure safety and reliability during the pilot, the boundary between simulated test code and hardware must be acknowledged:

### What was Tested with Mocks:
1. **`react-native-keychain`:** Mocked in Jest with an in-memory dictionary.
2. **`@react-native-async-storage/async-storage`:** Mocked in Jest with in-memory map.
3. **HTTP Transport:** Mocked with MockAdapters / ASGITransport in automated JS tests.
4. **Thermal Printer:** Mocked / ESC-POS byte stream tested without a physical print head.
5. **Hardware Barcode Scanner:** Keypress events simulated; laser scanner not physically connected.

---

## 3. Mandatory Physical Device Preflight Checklist (Before Shop Pilot)

The following 10 tests **MUST** be performed by an engineer with physical hardware before handing the device to the shopkeeper:

### Category A: Connectivity & Installation
- [ ] **1. APK Installation & Launch:** Install release APK (`app-release.apk`) on target physical tablet running Android 10+. Verify zero startup crashes.
- [ ] **2. Network Configuration:** Connect tablet to store Wi-Fi or USB reverse tethering. Verify connection to backend API (`GET /health` returns HTTP 200).
- [ ] **3. Cleartext Traffic Denial:** Verify the app refuses to connect over unencrypted HTTP in release mode (HTTPS required unless on local private LAN IP).

### Category B: Peripherals & Hardware
- [ ] **4. Bluetooth / USB Thermal Printer (ESC/POS 58mm / 80mm):**
  - Pair thermal receipt printer.
  - Print a real sales receipt from the Register.
  - Verify Urdu item names (Unicode UTF-8 / image bitmap mode) and formatting.
  - Verify receipt cut command executes properly.
- [ ] **5. Cash Drawer Kick (RJ11):**
  - Trigger cash checkout. Verify cash drawer opens via printer kick signal pulse.
- [ ] **6. Barcode Scanner Hardware:**
  - Connect handheld USB HID or Bluetooth 2D barcode scanner.
  - Scan real packaged item (EAN-13 / UPC-A). Verify item is immediately added to cart without double-triggering.

### Category C: Network Resiliency & Disconnection Drills
- [ ] **7. Mid-Checkout Airplane Mode Drill:**
  - Add items to cart.
  - Enable Airplane Mode on tablet.
  - Press Checkout (Cash). Verify transaction queues into Outbox.
  - Disable Airplane Mode. Verify Sync Status Bar shows "Syncing" -> "All synced" (0 pending) and sale appears in Sales History.
- [ ] **8. Server 502 / Offline Protection:**
  - Verify Receive Stock and Supplier Return buttons display "Disabled while offline" notice when disconnected from server.

### Category D: Operational Security
- [ ] **9. Cashier Login & Lockout Test:**
  - Enter wrong password 5 times. Verify countdown lockout displays on screen.
  - Wait 120 seconds or run `python -m app.cli reset-password <username>`. Verify cashier can log in immediately.
- [ ] **10. Shift Cash Close Reconciliation:**
  - Complete at least 3 test sales.
  - Perform Daily Cash Close. Verify physical cash in drawer matches expected drawer balance.

---

## 4. P0 Go / No-Go Decision Matrix

| Gate | Requirement | Status |
| :--- | :--- | :--- |
| **G1** | All 237 backend tests pass against test DB | **PASS** |
| **G2** | All 133 frontend mobile tests pass | **PASS** |
| **G3** | Zero direct updates to `products.stock` allowed (ADR-0004 intact) | **PASS** |
| **G4** | Migration rehearsal succeeds on restored scratch database | **PASS** |
| **G5** | Release build strips `console.*` and blocks cleartext traffic | **PASS** |
| **G6** | Physical receipt printer produces readable legible ticket | **PENDING PHYSICAL TEST** |
| **G7** | Shopkeeper completes 1 mock checkout end-to-end | **PENDING PHYSICAL TEST** |
