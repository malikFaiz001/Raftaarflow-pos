# RAFTAAR FLOW POS — PERSONAL ANDROID TESTING & VERIFICATION GUIDE

**Document:** Developer Personal Testing & Pre-Flight Verification Guide  
**Project:** Raftaar Flow POS (`lumapos`)  
**Target Environment:** Local Workstation Backend + Physical Android Device / Emulator  
**Authoritative Database:** PostgreSQL 18 `lumapos` on port `5433`  
**Currency:** PKR (Rs)  
**Last Pre-Flight Verification:** 20 November 2026 (Live Build & Server Verified)  

---

## STRICT TESTING RULES & SAFETY BOUNDARIES

> [!CAUTION]
> ### NON-NEGOTIABLE TESTING RULES
> 1. **Zero-Seeding Rule:** No test accounts, test inventory, test shops, or test categories are pre-seeded. The developer must personally register their own test shop and cashier account through the mobile registration screen.
> 2. **Online Workflows Prerequisite:** Online workflows are approved **ONLY after the developer manually registers their own test shop and cashier**.
> 3. **Offline Checkout Prohibited:** **Offline checkout must NOT be tested yet.** You may inspect offline status indicators (the `SyncStatusBar` banner showing offline/online transitions), but **do not submit queued transactions while offline**.
> 4. **Strict Shop Isolation:** **DO NOT use Shops 1, 2, or 3.** Their historical data is protected. All testing must occur exclusively inside the newly registered test shop.
> 5. **Fictitious Data Only:** Do not use real customer personal information, real tax identifiers, or real financial transactions during testing.
> 6. **Database Restore Prohibition:** **NEVER run `restore_db.ps1` against the live `lumapos` database.** Restore scripts are reserved strictly for disposable scratch databases (e.g. `lumapos_scratch_restore`).

---

## 1. PRE-FLIGHT VERIFICATION RESULTS

| Verification Area | Result | Evidence / Details |
| :--- | :--- | :--- |
| **Android APK Build** | **SUCCESS** | Built via `.\gradlew.bat assembleDebug` (Exit code: 0).<br>APK Path: `frontend/mobile/android/app/build/outputs/apk/debug/app-debug.apk`<br>File Size: **176,615,701 bytes** (~168.4 MB). Dependencies were pre-cached; 0 downloads required. |
| **Backend Startup** | **SUCCESS** | Process bound and listening on `0.0.0.0:8000`.<br>Database target: `postgresql+asyncpg://lumapos_app:***@127.0.0.1:5433/lumapos`. |
| **Health Liveness Probe** | **HTTP 200 OK** | Endpoint: `GET /api/v1/health`<br>Response: `{"status":"healthy"}` |
| **Database Readiness Probe**| **HTTP 200 OK** | Endpoint: `GET /api/v1/ready`<br>Response: `{"status":"ready","database":"connected"}` (Bounded `SELECT 1` query). |
| **Mobile API Config** | **VERIFIED** | Tiered resolution in `apiConfig.js`. `localConfig.js` is verified as Git-ignored (`.gitignore:81`). |
| **Physical Device State** | **PENDING** | `adb devices` reports no physical handset currently connected. Connect device via USB with USB Debugging enabled. |

---

## 2. BACKEND STARTUP INSTRUCTIONS

### Step 2.1: Verify PostgreSQL Database Service
Ensure the local PostgreSQL 18 service is running and listening on port `5433`:

```powershell
# Verify PostgreSQL port 5433 is active
Get-NetTCPConnection -LocalPort 5433 -State Listen -ErrorAction SilentlyContinue
```

### Step 2.2: Launch the FastAPI Backend Service
The backend requires dependencies installed in `backend/.venv` (specifically `argon2-cffi`, `fastapi`, `asyncpg`, etc.).

From the repository root (`e:\pos system by bitneks`), open a PowerShell window and run:

```powershell
# 1. Activate the dedicated virtual environment
.\backend\.venv\Scripts\Activate.ps1

# 2. Set required runtime environment flags
$env:PYTHONPATH = "backend"
$env:DEBUG = "true"

# 3. Launch Uvicorn with auto-reload bound to all network interfaces
python -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

> [!NOTE]
> If another backend instance is already running on port 8000, inspect it with:  
> `Get-NetTCPConnection -LocalPort 8000 | Select-Object LocalAddress, LocalPort, OwningProcess, State`  
> Do not launch conflicting processes.

### Step 2.3: Verify Backend Endpoints
- **Liveness:** `http://localhost:8000/api/v1/health`  
  *Response (HTTP 200):* `{"status":"healthy"}`
- **Database Readiness:** `http://localhost:8000/api/v1/ready`  
  *Response (HTTP 200):* `{"status":"ready","database":"connected"}`
- **Interactive Swagger Docs:** `http://localhost:8000/docs`

---

## 3. ANDROID CONNECTIVITY CONFIGURATION

The mobile app resolves the backend URL using `src/config/apiConfig.js` through a tiered priority resolution:

```mermaid
flowchart TD
    A["Launch Mobile App"] --> B{"process.env.API_BASE_URL set?"}
    B -- Yes --> C["Use Build Env URL"]
    B -- No --> D{"localConfig.js exists?"}
    D -- Yes --> E["Use localConfig.js API_BASE_URL"]
    D -- No --> F{"Platform.OS == 'android'?"}
    F -- Yes --> G["Default: http://10.0.2.2:8000 (Android Emulator)"]
    F -- No --> H["Default: http://127.0.0.1:8000 (iOS / Web)"]
```

### Option A: USB Tethering with ADB Reverse (Recommended for Physical Device)
When connecting an Android device via USB cable with USB Debugging enabled:

1. Connect the phone via USB.
2. Confirm the device is recognized:
   ```powershell
   adb devices
   ```
3. Forward port 8000 from the phone to your workstation:
   ```powershell
   adb reverse tcp:8000 tcp:8000
   ```
4. Verify port forwarding rule:
   ```powershell
   adb reverse --list
   # Displays: (reverse) tcp:8000 tcp:8000
   ```
5. Ensure `frontend/mobile/src/config/localConfig.js` specifies the loopback address (this file is ignored by Git):
   ```javascript
   // frontend/mobile/src/config/localConfig.js (git-ignored)
   module.exports = {
     API_BASE_URL: 'http://127.0.0.1:8000',
   };
   ```

### Option B: Local Wi-Fi / LAN Connection (Wireless Device Testing)
If testing wirelessly on the same Wi-Fi network:

1. Determine your computer's local IPv4 address:
   ```powershell
   (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.InterfaceAlias -like "*Wi-Fi*" -or $_.InterfaceAlias -like "*Ethernet*" }).IPAddress
   # Example: 192.168.100.45
   ```
2. Set `frontend/mobile/src/config/localConfig.js`:
   ```javascript
   // frontend/mobile/src/config/localConfig.js (git-ignored)
   module.exports = {
     API_BASE_URL: 'http://192.168.100.45:8000',
   };
   ```
3. Ensure Windows Firewall permits incoming TCP traffic on port `8000`:
   ```powershell
   New-NetFirewallRule -DisplayName "FastAPI Dev Server (Port 8000)" -Direction Inbound -LocalPort 8000 -Protocol TCP -Action Allow -ErrorAction SilentlyContinue
   ```

### Option C: Android Emulator
If using an Android emulator (AVD), no `localConfig.js` is required. The app automatically defaults to `http://10.0.2.2:8000`, which bridges directly to the host workstation.

---

## 4. MOBILE BUILD & INSTALLATION INSTRUCTIONS

### Step 4.1: Start Metro Bundler
Open a second PowerShell window and start the JavaScript bundler:

```powershell
cd "e:\pos system by bitneks\frontend\mobile"
npm start
```

### Step 4.2: Install and Run on Android
Open a third terminal window:

```powershell
cd "e:\pos system by bitneks\frontend\mobile"
npx react-native run-android
```

Or install the verified pre-built debug APK directly via ADB:

```powershell
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

---

## 5. DEVELOPER MANUAL TESTING CHECKLIST (17 WORKFLOWS)

> [!IMPORTANT]
> Complete Workflow 1 first to create your personal test shop and cashier.  
> **All subsequent online workflows (2–16) must use your new test shop.**  
> **Do not test offline checkout in Workflow 17.**

---

### Workflow 1: Shop Registration & Account Setup (PREREQUISITE)
- **Objective:** Create your personal test shop and cashier account through the mobile app.
- **Steps:**
  1. Launch the app and tap **"Register New Shop / Cashier"** on the login screen.
  2. Enter Cashier Name (e.g. `Personal Tester`).
  3. Enter Cashier Username (e.g. `personal_tester_01`, lowercase, no spaces).
  4. Enter Password (minimum 8 characters, e.g. `TestPass123!`) and confirm password.
  5. Enter Shop Name (e.g. `Personal Test Grocery`).
  6. Tap **"Create Account"**.
- **Expected Result:** Success toast appears; user is redirected to the Login screen with the username pre-populated.
- **Database Evidence to Inspect:**
  ```sql
  SELECT s.id as shop_id, s.name as shop_name, c.id as cashier_id, c.username, c.name, c.is_active
  FROM shops s JOIN cashiers c ON c.shop_id = s.id
  WHERE c.username = 'personal_tester_01';
  ```
- **Known Limitations:** None.
- **Developer Result:** `[ ] PASS  |  [ ] FAIL` — Notes: ________________________

---

### Workflow 2: Sign-In & Logout
- **Objective:** Authenticate with newly registered cashier credentials and verify token handling.
- **Steps:**
  1. On the Login screen, enter the registered username and password.
  2. Toggle **"Remember Me"** on.
  3. Tap **"Sign In"**.
  4. Verify the Register screen loads showing your store name in the header.
  5. Go to **More / Settings** tab -> Tap **"🚪 End Shift / Log Out"**.
  6. Confirm logout in modal.
- **Expected Result:** Login succeeds and issues a JWT token. Logout revokes token on server and clears local credentials.
- **Database Evidence to Inspect:**
  ```sql
  SELECT cashier_id, jti, revoked_at FROM revoked_tokens ORDER BY id DESC LIMIT 5;
  ```
- **Known Limitations:** Forgot Password link displays a static informational alert; no SMS/email reset workflow is implemented.
- **Developer Result:** `[ ] PASS  |  [ ] FAIL` — Notes: ________________________

---

### Workflow 3: Category Management
- **Objective:** Create and manage product categories within your test shop.
- **Steps:**
  1. Sign in with your cashier account.
  2. Navigate to **Categories** screen.
  3. Tap **"+ Add Category"** button.
  4. Create categories: `Spices`, `Beverages`, `Grains`.
  5. Try creating a duplicate category with the same name.
- **Expected Result:** Categories appear in list; duplicate name shows a validation conflict error.
- **Database Evidence to Inspect:**
  ```sql
  SELECT id, shop_id, name, is_active FROM categories WHERE shop_id = (SELECT shop_id FROM cashiers WHERE username = 'personal_tester_01');
  ```
- **Known Limitations:** Category deletion requires 0 products assigned; category archive toggle in mobile UI is pending.
- **Developer Result:** `[ ] PASS  |  [ ] FAIL` — Notes: ________________________

---

### Workflow 4: Product Creation & Barcode/SKU Handling
- **Objective:** Add standard grocery products with barcodes and SKUs.
- **Steps:**
  1. Go to **Inventory** screen -> Tap **"+ Add Product"**.
  2. Create Product 1: Name: `Basmati Rice 1kg`, SKU: `RICE-001`, Barcode: `8964000123456`, Cost: `280`, Price: `350`, Initial Stock: `20`, Unit: `kg`.
  3. Create Product 2: Name: `Mineral Water 500ml`, SKU: `WATER-500`, Barcode: `8964000789012`, Cost: `35`, Price: `50`, Initial Stock: `48`, Unit: `Piece`.
  4. Test typing barcode `8964000123456` in Register search bar.
- **Expected Result:** Products created successfully; searching by barcode in Register immediately highlights the item.
- **Database Evidence to Inspect:**
  ```sql
  SELECT id, shop_id, name, sku, stock, cost_price, sale_price, is_active FROM products WHERE shop_id = (SELECT shop_id FROM cashiers WHERE username = 'personal_tester_01');
  ```
- **Known Limitations:** Camera barcode scanning library is not present; barcode scanning operates via USB/Bluetooth HID handheld scanner or search box.
- **Developer Result:** `[ ] PASS  |  [ ] FAIL` — Notes: ________________________

---

### Workflow 5: Fractional Product Quantities (DEC-01..03)
- **Objective:** Verify loose/fractional quantities (e.g. 0.5 kg, 0.75 L, 1.250 kg) without truncation.
- **Steps:**
  1. Add Product: Name: `Loose Sugar`, SKU: `SUGAR-LOOSE`, Cost: `120.00`, Price: `150.00`, Initial Stock: `50.000`, Unit: `kg`.
  2. Go to **Register** -> Add `Loose Sugar` to cart.
  3. Enter custom fractional quantity: `0.750` kg.
  4. Verify line total calculates as: $0.750 \times 150.00 = \text{Rs } 112.50$.
- **Expected Result:** Decimal quantity is preserved exactly; line subtotal is accurate.
- **Database Evidence to Inspect:**
  ```sql
  SELECT name, stock, min_stock FROM products WHERE sku = 'SUGAR-LOOSE';
  ```
- **Known Limitations:** None. `NUMERIC(12, 3)` supports up to 3 decimal places.
- **Developer Result:** `[ ] PASS  |  [ ] FAIL` — Notes: ________________________

---

### Workflow 6: Stock Receiving & Weighted-Average Cost Update (REC-01..02)
- **Objective:** Receive inventory delivery from supplier and verify automated cost recalculation.
- **Steps:**
  1. In **Inventory** screen, tap the **"Receive Stock"** button on `Mineral Water 500ml` (current stock: 48 @ Rs 35).
  2. Enter Quantity: `52`, Unit Cost: `Rs 40.00`, Supplier: `National Beverages`, Invoice: `INV-2026-001`.
  3. Tap **"Confirm Receiving"**.
  4. Calculate expected weighted cost:
     $$\text{New Cost} = \frac{(48 \times 35) + (52 \times 40)}{48 + 52} = \frac{1680 + 2080}{100} = \frac{3760}{100} = \text{Rs } 37.60$$
- **Expected Result:** Stock increases to `100`; Product cost price updates automatically to `Rs 37.60`.
- **Database Evidence to Inspect:**
  ```sql
  SELECT p.name, p.stock, p.cost_price, r.quantity, r.unit_cost, r.supplier_name
  FROM products p JOIN receiving_records r ON r.product_id = p.id
  WHERE p.sku = 'WATER-500' ORDER BY r.id DESC LIMIT 1;
  ```
- **Known Limitations:** None. Atomically executed within single transaction.
- **Developer Result:** `[ ] PASS  |  [ ] FAIL` — Notes: ________________________

---

### Workflow 7: Stock Adjustments (ADJ-01..04)
- **Objective:** Perform count correction and damage/loss adjustment.
- **Steps:**
  1. In **Inventory**, tap **"Adjust Stock"** on `Basmati Rice 1kg`.
  2. Set Reason: `COUNT_CORRECTION`, New Stock: `18.500`, Note: `Physical shelf audit`.
  3. Confirm adjustment.
- **Expected Result:** Stock updates to `18.500`. Stock movement ledger logs a `-1.500 kg` delta.
- **Database Evidence to Inspect:**
  ```sql
  SELECT product_name_snapshot, movement_type, quantity_delta, previous_stock, new_stock, reason
  FROM stock_movements WHERE sku_snapshot = 'RICE-001' ORDER BY id DESC LIMIT 1;
  ```
- **Known Limitations:** Direct database UPDATE on `products.stock` is revoked by ADR-0004; all adjustments must pass through `fn_mutate_product_stock`.
- **Developer Result:** `[ ] PASS  |  [ ] FAIL` — Notes: ________________________

---

### Workflow 8: Cash Drawer Opening (CSH-01..03)
- **Objective:** Open the daily cash drawer session before processing sales.
- **Steps:**
  1. Navigate to **Cash Drawer** (or tap drawer banner on Register screen).
  2. Modal opens: **"Open Cash Drawer Session"**.
  3. Enter Opening Float: `Rs 5000.00`, Notes: `Morning opening float`.
  4. Tap **"Open Session"**.
- **Expected Result:** Active cash session created (status `open`). Banner displays `Open Session #CS-00000X`.
- **Database Evidence to Inspect:**
  ```sql
  SELECT session_number, status, opening_float, opened_at FROM cash_sessions ORDER BY id DESC LIMIT 1;
  ```
- **Known Limitations:** Only one open session permitted per shop at any time.
- **Developer Result:** `[ ] PASS  |  [ ] FAIL` — Notes: ________________________

---

### Workflow 9: Online Checkout & Sale Completion (POS-01..05)
- **Objective:** Build a multi-item cart and execute checkout.
- **Steps:**
  1. In **Register**, add:
     - 2 × `Basmati Rice 1kg` (@ Rs 350 = Rs 700)
     - 4 × `Mineral Water 500ml` (@ Rs 50 = Rs 200)
  2. Total Price: `Rs 900.00`.
  3. Tap **"Checkout"**.
  4. Enter Cash Received: `Rs 1000.00`.
  5. Verify Change Due displays `Rs 100.00`.
  6. Tap **"Print Bill" / Complete**.
- **Expected Result:** Sale completed. Receipt popup appears showing `Sale #SALE-202611XX-XXXXXX`. Cart clears.
- **Database Evidence to Inspect:**
  ```sql
  SELECT sale_number, total_amount, items_count, cash_received, change_due, status
  FROM sales ORDER BY id DESC LIMIT 1;
  ```
- **Known Limitations:** "Print Bill" completes checkout and displays on-screen receipt; physical ESC-POS Bluetooth thermal print driver is not yet integrated.
- **Developer Result:** `[ ] PASS  |  [ ] FAIL` — Notes: ________________________

---

### Workflow 10: Cash Drawer Pay-In / Pay-Out
- **Objective:** Log manual cash movements during the shift.
- **Steps:**
  1. Open Cash Drawer modal.
  2. Tap **"+ Pay Out (Expense)"**.
  3. Enter Amount: `Rs 350.00`, Reason: `Tea & refreshments`.
  4. Confirm payout.
- **Expected Result:** Cash movement recorded. Drawer expected balance decreases by Rs 350.
- **Database Evidence to Inspect:**
  ```sql
  SELECT movement_type, amount, reason FROM cash_movements ORDER BY id DESC LIMIT 1;
  ```
- **Known Limitations:** Movement amount must be > 0.
- **Developer Result:** `[ ] PASS  |  [ ] FAIL` — Notes: ________________________

---

### Workflow 11: Sales History & Receipt Search
- **Objective:** Query historical sales and search by receipt number.
- **Steps:**
  1. Navigate to **Sales History** tab.
  2. Locate the sale completed in Workflow 9.
  3. Test searching by the receipt number (e.g. `SALE-`).
  4. Tap the sale row to inspect line item details and payment breakdown.
- **Expected Result:** Matching receipt appears with accurate line item details and cash tender snapshot.
- **Database Evidence to Inspect:**
  ```sql
  SELECT s.sale_number, si.item_name, si.quantity, si.unit_sale_price_snapshot, si.line_total
  FROM sales s JOIN sale_items si ON si.sale_id = s.id ORDER BY s.id DESC;
  ```
- **Known Limitations:** None.
- **Developer Result:** `[ ] PASS  |  [ ] FAIL` — Notes: ________________________

---

### Workflow 12: Sales Returns & Refunds (RET-01..03)
- **Objective:** Process an itemized return with inventory restock.
- **Steps:**
  1. In **Sales History**, select the sale from Workflow 9 -> Tap **"Process Return"**.
  2. Select 1 × `Mineral Water 500ml` to return (Price: Rs 50.00).
  3. Ensure checkbox **"Restock to Inventory"** is checked.
  4. Reason: `Customer bought wrong size`.
  5. Tap **"Confirm Return"**.
- **Expected Result:** Return processed. Refund of `Rs 50.00` logged. Stock increases by `1` via `RETURN_RESTOCK`. Drawer logs `REFUND_CASH` movement.
- **Database Evidence to Inspect:**
  ```sql
  SELECT sr.return_number, sr.refund_total, sri.quantity, sri.restock
  FROM sale_returns sr JOIN sale_return_items sri ON sri.return_id = sr.id ORDER BY sr.id DESC LIMIT 1;
  ```
- **Known Limitations:** Refund price uses original sale item price snapshot; cannot refund more than remaining unreturned quantity.
- **Developer Result:** `[ ] PASS  |  [ ] FAIL` — Notes: ________________________

---

### Workflow 13: Cash Drawer Closing & Reconciliation (CSH-03)
- **Objective:** Close cash drawer session and reconcile expected vs physical cash.
- **Steps:**
  1. Open Cash Drawer modal.
  2. Tap **"Close Session & Count Cash"**.
  3. Review system calculated expected cash:
     $$\text{Expected} = \text{Float (5000)} + \text{Sale Cash (900)} - \text{Refund (50)} - \text{Pay Out (350)} = \text{Rs } 5500.00$$
  4. Enter physical count: `5500.00` (exact) or `5490.00` (-10 shortage).
  5. Tap **"Close Drawer"**.
- **Expected Result:** Session status changes to `closed`. Variance is calculated and stored.
- **Database Evidence to Inspect:**
  ```sql
  SELECT session_number, status, opening_float, expected_closing_cash, closing_counted_cash, closing_difference
  FROM cash_sessions ORDER BY id DESC LIMIT 1;
  ```
- **Known Limitations:** Once closed, a session cannot be reopened or have new movements recorded against it.
- **Developer Result:** `[ ] PASS  |  [ ] FAIL` — Notes: ________________________

---

### Workflow 14: Product Archiving & Restoring (PRD-01..02)
- **Objective:** Archive an inactive product and verify checkout blocking.
- **Steps:**
  1. In **Inventory**, swipe / tap **"Archive"** on `Loose Sugar`.
  2. Confirm archiving.
  3. Check Register: `Loose Sugar` disappears from active register.
  4. In Inventory, switch tab to **"Archived"** -> Verify `Loose Sugar` is listed.
  5. Tap **"Restore"** -> Product returns to active catalog.
- **Expected Result:** Archived products cannot be sold; restoration restores active status.
- **Database Evidence to Inspect:**
  ```sql
  SELECT name, sku, is_active FROM products WHERE sku = 'SUGAR-LOOSE';
  ```
- **Known Limitations:** Restoration is blocked with HTTP 409 if an active product with the same SKU already exists.
- **Developer Result:** `[ ] PASS  |  [ ] FAIL` — Notes: ________________________

---

### Workflow 15: Analytics & Reports
- **Objective:** Verify daily and weekly sales aggregations.
- **Steps:**
  1. Navigate to **Analysis / Reports** tab.
  2. Inspect metrics: Net Sales, Transactions Count, Average Bill, Gross Profit.
  3. Test period filters: Today, Yesterday, This Week, This Month.
- **Expected Result:** Aggregated figures accurately reflect net sales (gross sales minus refunds) for your shop.
- **Database Evidence to Inspect:**
  ```sql
  SELECT COUNT(id) as total_sales, SUM(total_amount) as gross_sales FROM sales WHERE shop_id = (SELECT shop_id FROM cashiers WHERE username = 'personal_tester_01');
  ```
- **Known Limitations:** Analytics are scoped strictly to the authenticated cashier's shop.
- **Developer Result:** `[ ] PASS  |  [ ] FAIL` — Notes: ________________________

---

### Workflow 16: App Restart & Cart Recovery
- **Objective:** Verify active cart survives app kill / crash.
- **Steps:**
  1. In Register, add 3 products to the cart.
  2. Do not checkout.
  3. Force-close / kill the mobile app from Android recent apps.
  4. Relaunch the app.
  5. Navigate to Register.
- **Expected Result:** Cart is restored automatically from local persistent storage (`SERVICE_CART`).
- **Known Limitations:** Cart uses local Keychain storage service.
- **Developer Result:** `[ ] PASS  |  [ ] FAIL` — Notes: ________________________

---

### Workflow 17: Network Interruption & Status Indicators (INSPECTION ONLY)
- **Objective:** Inspect visual offline status indicators **without submitting queued transactions**.
- **Important Boundary:** **Offline checkout must NOT be tested yet.** Do not tap checkout while offline.
- **Steps:**
  1. Disconnect Wi-Fi / disable ADB reverse.
  2. Observe the `SyncStatusBar` banner at the top of the screen:
     - Expected state: `⚠️ Offline (Waiting for Network)`.
  3. Reconnect Wi-Fi / re-enable `adb reverse tcp:8000 tcp:8000`.
  4. Observe the banner transition back to:
     - Expected state: `● Online (All data synchronized)`.
- **Expected Result:** Visual offline banner responds accurately to network availability transitions.
- **Developer Result:** `[ ] PASS  |  [ ] FAIL` — Notes: ________________________

---

## 6. DATABASE SAFETY & BACKUP VERIFICATION

### Automated Non-Destructive Backup
The backup script at `scripts/backup_db.ps1` is pre-configured with default parameters:
- `$DbHost = "127.0.0.1"`
- `$DbPort = 5433`
- `$DbName = "lumapos"`
- `$DbUser = "lumapos_admin"`
- `$BackupDir = "backups"`

To take a full non-destructive backup before your testing session, run:

```powershell
.\scripts\backup_db.ps1
```

This creates an atomic compressed backup (`.dump`) and a SHA-256 checksum file in `backups/`.

> [!WARNING]
> **DO NOT run `restore_db.ps1` against `lumapos`.**  
> `restore_db.ps1` drops and recreates the target database. It is intended solely for restoring into temporary scratch databases (e.g. `lumapos_scratch_restore`).

---

## 7. TROUBLESHOOTING GUIDE

| Issue / Error Symptom | Cause | Remediation Steps |
| :--- | :--- | :--- |
| **`Network Error` / `ECONNREFUSED` on Android** | Device cannot reach port 8000 on workstation | 1. If using USB, run `adb reverse tcp:8000 tcp:8000`.<br>2. If using Wi-Fi, verify workstation LAN IP in `localConfig.js`.<br>3. Check Windows Firewall rule allowing port 8000. |
| **`debug must be a boolean ... got 'WARN'`** | Windows user environment has a global `DEBUG=WARN` variable | In PowerShell, run `$env:DEBUG="true"` before starting Uvicorn. |
| **`ModuleNotFoundError: No module named 'argon2'`** | Backend started with global Python instead of `.venv` | Activate the virtual environment with `.\backend\.venv\Scripts\Activate.ps1`. |
| **ADB reports `no devices/emulators found`** | USB debugging not enabled on Android handset | Enable Developer Options -> USB Debugging on your phone. Reconnect cable and tap "Allow USB debugging". |
| **App shows blank white screen on startup** | Metro bundler not running or disconnected | Start Metro with `cd frontend/mobile; npm start`. On Android, press `RR` or shake device to reload. |
| **Product restore fails with 409 Conflict** | Another active product has the same SKU | Each shop enforces unique uppercase SKUs on active products. Archive or modify the competing SKU first. |
| **Checkout rejected with 409 Conflict** | Target product is archived or out of stock | Restore the product or adjust inventory before selling. |
