# Raftaar Flow POS — Offline Storage Architecture & Sizing Design (Part C1)

## 1. Executive Summary & Purpose

This document analyzes the storage architecture, data sizing limits, and synchronization boundaries for Raftaar Flow POS mobile client running on Android tablet / mobile hardware.

It addresses:
1. Data volume sizing models (small grocery store vs hypermarket).
2. Android storage subsystems (Keychain vs AsyncStorage vs SQLite/OP-SQLite).
3. Conflict resolution and idempotency semantics.
4. **Honest assessment of current implementation** and our recommendation for the upcoming shopkeeper pilot.

---

## 2. Storage Sizing Models

### Per-Record Sizing Estimates (JSON)

| Entity | Attributes | Approx Size (Bytes) |
| :--- | :--- | :--- |
| **Product Record** | `id`, `name`, `sku`, `barcode`, `brand`, `category_id`, `parent_category_id`, `sale_price`, `cost_price`, `stock`, `unit`, `pack_quantity`, `description`, `is_active` | ~450 B |
| **Category Record** | `id`, `name`, `parent_id`, `is_active`, timestamps | ~120 B |
| **Cart Line Item** | `product_id`, `item_name`, `quantity`, `unit_sale_price`, `finalPrice`, `is_custom` | ~180 B |
| **Outbox Checkout Record** | UUIDv4 idempotency key, cashier ID, timestamp, items array (5-10 lines), payment method, amounts | ~1.8 KB |

### Store Scale Projections

| Store Scale | Catalog Size | Categories | Outbox Buffer (1 Day Offline) | Estimated Storage Footprint |
| :--- | :--- | :--- | :--- | :--- |
| **Small Karyana / Corner Store** | 500 products | 25 | 100 sales | **~450 KB** |
| **Medium Neighborhood Mart** | 2,500 products | 100 | 350 sales | **~1.8 MB** |
| **Large Superstore (Pilot Target)** | 5,000 products | 250 | 800 sales | **~3.9 MB** |
| **Hypermarket** | 25,000 products | 1,000 | 3,000 sales | **~18.5 MB** |

---

## 3. Storage Layer Evaluation (Android)

### 1. `react-native-keychain` (Hardware Keystore / EncryptedSharedPreferences)
- **Intended Use:** Authentication tokens (JWT access tokens, refresh tokens, active cashier ID).
- **Physical Limits:** Android KeyStore is limited to tiny payloads (<16 KB). Never use for catalog data, categories, or transaction queues.
- **Security:** Hardware-backed (TEE/StrongBox) on modern Android devices; tamper-resistant.

### 2. `@react-native-async-storage/async-storage` (SQLite-backed Key-Value)
- **Current Role:** Caching catalog snapshot, category tree, saved cart draft, outbox queue.
- **Physical Limits:** Default SQLite cursor window on Android is **2 MB** per entry; AsyncStorage has a 6MB soft limit unless overridden via `AsyncStorage_db_size_in_mb`. Storing huge single JSON strings risks `RowTooBigException` during cursor reading.
- **Suitability:** Perfectly adequate for 500 to 2,500 products (~1–2 MB total). Begins to degrade in JSON parse/stringify latency when catalog exceeds 5,000 items.

### 3. Dedicated SQLite / OP-SQLite / WatermelonDB (Long-Term Recommendation)
- For deployments exceeding 5,000 SKUs or hypermarket scale:
  - Migrate local catalog from JSON AsyncStorage to **OP-SQLite** (`@op-engineering/op-sqlite`) or **WatermelonDB**.
  - Provides indexed B-Tree lookups on `barcode` and `sku` in <2ms without loading entire catalogs into JS heap memory.

---

## 4. Conflict Resolution & Idempotency Semantics

### 1. Sales & Checkouts (Append-Only with Idempotency)
- **Conflict Rule:** Sales are strictly append-only.
- **Idempotency Mechanism:** Every checkout payload generates a client UUIDv4 (`idempotency_key`) before entering the outbox.
- **Replay Behavior:**
  - If network drops during request, the client re-submits the identical idempotency key.
  - The server verifies `idempotency_keys` table; if already completed, returns HTTP 200 with cached transaction payload without double-deducting stock or recording duplicate revenue.

### 2. Stock Levels (Server Authoritative via ADR-0004)
- **Conflict Rule:** The server ledger and `public.fn_mutate_product_stock` are 100% authoritative.
- **Client Cache:** Stock counts displayed in mobile catalog are "last known stock". The client NEVER computes new stock locally during replay; the server calculates final stock atomically using row-level locking (`FOR UPDATE`).

### 3. Inventory Receiving & Returns (Online-Enforced)
- **Decision:** As established in Checkpoint 6, Stock Receiving (`/stock/receive`) and Supplier Returns (`/stock/return`) are **disabled when offline**.
- **Rationale:** Receiving changes ledger valuation and invoice balances. Permitting offline receiving without real-time purchase cost validation causes severe inventory discrepancy risks.

---

## 5. Current Implementation Assessment & Pilot Recommendation

### What is Currently Working Well:
- **Local Catalog Search:** Instant offline barcode scanner & SKU lookup from in-memory index.
- **Persistent Draft Cart:** Preserved across crashes, app reloads, and cashier session re-authentications.
- **Outbox Queue:** Offline sales enqueued with UUIDv4, replayable in FIFO order.
- **Partial Failure Handling:** `failedCount` and `failedItems` surfaced with "Retry Failed" UI action.

### Pilot Recommendation: "Online-First with Transient Drop Protection"
For the upcoming shopkeeper pilot (Shop 1):
1. **Mode:** Run the POS in an **online-first** posture with high-speed Wi-Fi or 4G LTE.
2. **Offline Role:** Treat offline mode as a **safety net for transient disconnections** (e.g. 5–30 second network blips), rather than operating full days detached from the server.
3. **Inventory Operations:** Keep receiving and supplier returns strictly online.
4. **End-of-Shift Reconciliation:** Cashiers must verify that the sync indicator reads "All synced" (0 pending items) before running Daily Cash Close (`Z-Report`).
