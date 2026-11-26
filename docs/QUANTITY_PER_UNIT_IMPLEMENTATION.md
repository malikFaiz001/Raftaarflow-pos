# Raftar Flow POS — Quantity per Unit and Product Content Measurement Implementation Report

## 1. Executive Summary

This document details the architectural design, database migration, API schemas, mobile UI implementation, offline synchronization, and verification for the **Quantity per Unit** and **Product Content Measurement** feature in Raftar Flow POS.

The feature enables store owners to accurately describe the physical content contained inside a single selling unit for both **simple products** (e.g., *Olper's Milk: 1 Bottle = 1 Litre*) and **products with variants** (e.g., *Coca-Cola: 250 ml Bottle, 500 ml Bottle, 1.5 L Bottle*).

Importantly, the selling unit (e.g., `Bottle`, `Pack`, `Bag`, `Carton`, `Box`, `Piece`) remains completely distinct from the content measurement unit (e.g., `Litre`, `Millilitre`, `Kilogram`, `Gram`, `Metre`, `Centimetre`, `Piece`). Stock ledger calculations, mutations, inventory thresholds, and cart/checkout totals strictly count selling units (e.g. 30 bottles) without silently converting to raw content measurements.

---

## 2. Files Changed & Created

### Backend
- **`backend/alembic/versions/g7a8b9c0d1e2_add_content_unit_to_products.py`** *(New)*
  - Migration adding nullable column `content_unit VARCHAR(50)` to the `products` table and granting UPDATE permission to the `lumapos_app` database role.
- **`backend/app/models/product.py`** *(Modified)*
  - Added `content_unit: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)`.
  - Added property getter/setter alias `content_quantity` mapped to `pack_quantity` to avoid schema duplication.
- **`backend/app/schemas/product.py`** *(Modified)*
  - Defined `SUPPORTED_CONTENT_UNITS` mapping standardized names to canonical abbreviations (`Litre`, `Millilitre`, `Kilogram`, `Gram`, `Metre`, `Centimetre`, `Piece`).
  - Added `content_quantity` (`condecimal(gt=0, max_digits=12, decimal_places=3)`) and `content_unit` with validators to `ProductCreate`, `ProductUpdate`, and `VariantCreate`.
  - Added `content_quantity` and `content_unit` to `ProductResponse` and `ProductVariantResponse` with automatic synchronization with `pack_quantity`.
- **`backend/app/services/product_service.py`** *(Modified)*
  - Updated `create_product`, variant child creation, `update_product`, and `add_variant` to persist `pack_quantity` and `content_unit`.
- **`backend/tests/test_quantity_per_unit.py`** *(New)*
  - Comprehensive pytest suite covering simple products, editing, multi-variant products, invalid unit rejection, legacy compatibility, and selling unit stock integrity.

### Mobile Frontend
- **`frontend/mobile/src/utils/productMeasurement.js`** *(New)*
  - Provides `CONTENT_MEASUREMENT_UNITS` catalog, `getContentUnitSymbol`, `formatSellingUnitWithContent`, and `formatContentOnly`.
- **`frontend/mobile/src/services/offlineDb.js`** *(Modified)*
  - Updated SQLite catalog schema and sync parser to store `content_quantity` and `content_unit`, index them for search, and include them in variant barcode/SKU resolution.
- **`frontend/mobile/src/components/VariantSelectionModal.jsx`** *(Modified)*
  - Renders variant chips/badges using `formatSellingUnitWithContent` (e.g., `Bottle (250 ml)`).
- **`frontend/mobile/src/screens/RegisterScreen.jsx`** *(Modified)*
  - Formats receipt line items and variant cart additions with unit measurements.
- **`frontend/mobile/src/screens/InventoryScreen.jsx`** *(Modified)*
  - Added dedicated **Quantity per Unit** section in Add Product modal with live equation banner (`1 Bottle = 1 Litre`).
  - Added content measurement inputs to variant tables and edit forms.
  - Formatted inventory list items and sub-variant rows to display content measurement tags (e.g., `Cost PKR 220.00 • Sale PKR 250.00 • 30 Bottle (1 L)`).
- **`frontend/mobile/__tests__/quantityPerUnit.test.tsx`** *(New)*
  - Test suite covering unit symbol mapping, legacy display, multi-variant formatting, offline SQLite indexing, and cart selling-unit stock ledger integrity.

---

## 3. Database Changes & Migration Details

### Inspection & Reuse of Existing Fields
Inspection revealed that the PostgreSQL `products` table already possessed a numeric column:
```sql
pack_quantity NUMERIC(12, 3) NULL CONSTRAINT ck_products_pack_quantity_positive CHECK (pack_quantity IS NULL OR pack_quantity > 0)
```
To avoid introducing redundant columns, `pack_quantity` is reused as the storage column for `content_quantity`. 

### Alembic Migration
A new migration was created:
- **Revision ID:** `g7a8b9c0d1e2`
- **Revises (down_revision):** `a7b8c9d0e1f2` (`cash_movements_idempotency`)
- **Action:** Adds `content_unit VARCHAR(50) NULL` and grants UPDATE privileges to `lumapos_app`.

```python
def upgrade() -> None:
    op.add_column('products', sa.Column('content_unit', sa.String(length=50), nullable=True))
    op.execute(
        "DO $$ BEGIN "
        "  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lumapos_app') THEN "
        "    GRANT UPDATE (content_unit) ON products TO lumapos_app; "
        "  END IF; "
        "END $$;"
    )
```

The migration is backward compatible and nullable, ensuring existing records remain valid with `NULL` measurement values.

---

## 4. API & Schema Changes

### Endpoints
- `POST /api/v1/products`
- `GET /api/v1/products/{product_id}`
- `PUT /api/v1/products/{product_id}`
- `POST /api/v1/products/{product_id}/variants`

### Supported Content Measurement Units
The backend accepts either the full unit name or standard abbreviation:
- `Litre` / `L` / `l`
- `Millilitre` / `ml` / `mL`
- `Kilogram` / `kg` / `Kg`
- `Gram` / `g` / `gm`
- `Metre` / `m`
- `Centimetre` / `cm`
- `Piece` / `pcs` / `pc`

### Request & Response Fields
- `content_quantity` (`Decimal(12, 3)`, `gt=0`, optional/nullable)
- `content_unit` (`String(50)`, optional/nullable)
- Both fields are serialized in `ProductResponse` and `ProductVariantResponse` alongside the backward-compatible `pack_quantity`.

---

## 5. UI Behavior & Interaction Design

### Add Product Modal
1. **Quantity per Unit Section:**
   - Displayed immediately under the core pricing and selling unit fields.
   - Subtitle / guidance: `"How much content does one selling unit contain?"`.
   - **Dynamic Live Preview Banner:** When both quantity and content unit are selected (e.g. `1` and `Litre`), a styled card displays:
     ```
     1 Bottle = 1 Litre
     ```
     *(If the user has not selected a selling unit yet, it defaults to showing `1 unit = 1 Litre`)*.
2. **Inputs:**
   - **Content Quantity:** Numeric input with placeholder `e.g. 1, 500, 250`.
   - **Content Measurement Unit:** Horizontal selectable chips: `L (Litre)`, `ml (Millilitre)`, `kg (Kilogram)`, `g (Gram)`, `m (Metre)`, `cm (Centimetre)`, `pcs (Piece)`.

### Variant Table & New Variant Modal
- Each variant entry row includes its own `Qty/Unit` and `Unit` selector so variants do not share the same measurement unless configured.

### Product List Display
- Simple products render their stock and content cleanly:
  `Cost PKR 220.00 • Sale PKR 250.00 • 30 Bottle (1 L)`
- Products with variants list the variant name alongside its content:
  `250 ml (Bottle (250 ml)) • PKR 100.00 • 15 in stock`

---

## 6. Simple Products vs Variants Behavior

### Simple Product: Olper's Milk
- **Brand:** Olper's
- **Selling Unit:** `Bottle`
- **Content Quantity:** `1`
- **Content Measurement Unit:** `Litre`
- **Purchase Price:** `PKR 220`
- **Sale Price:** `PKR 250`
- **Initial Stock:** `30`
- **Result:** Saved directly as a single product without variants. Formats cleanly across inventory and receipts as `Bottle (1 L)`.

### Variant Product: Coca-Cola
- **Selling Unit:** `Bottle`
- **Variant 1:** Name `250 ml`, Content Quantity `250`, Content Unit `ml` -> `Bottle (250 ml)`
- **Variant 2:** Name `500 ml`, Content Quantity `500`, Content Unit `ml` -> `Bottle (500 ml)`
- **Variant 3:** Name `1.5 L`, Content Quantity `1.5`, Content Unit `L` -> `Bottle (1.5 L)`
- **Result:** Each variant stores its distinct content measurements independently.

---

## 7. Offline Synchronization Behavior

- **SQLite Storage:** In `frontend/mobile/src/services/offlineDb.js`, the local products table was upgraded to include `content_quantity REAL` and `content_unit TEXT`.
- **Search & Filter:** Content measurements are indexed and included in offline full-text search and variant barcode lookups.
- **Selling Unit Counting:** When checking out in offline mode or online mode, the cart and inventory adjustments increment/decrement whole selling units (`cartItem.qty` = number of bottles, NOT litres).

---

## 8. Verification & Test Results

### Backend Automated Tests
Executed:
```bash
pytest backend/tests/test_products.py backend/tests/test_checkpoint3_variant_integrity.py backend/tests/test_variants_retention_csv.py backend/tests/test_quantity_per_unit.py
```
**Result:** **31 passed, 0 failed** in 3.63s.

Test coverage in `test_quantity_per_unit.py`:
1. `test_simple_product_quantity_per_unit_creation`: Verifies Olper's Milk simple product creation (`1 Bottle = 1 Litre`).
2. `test_simple_product_quantity_per_unit_update`: Verifies editing quantity per unit.
3. `test_product_with_variants_independent_quantity_per_unit`: Verifies Coca-Cola variants with independent content quantities (250 ml, 500 ml, 1.5 L).
4. `test_content_unit_validation`: Verifies invalid content units are rejected with HTTP 422.
5. `test_legacy_product_without_content_unit`: Verifies backward compatibility for legacy products (`content_unit` is null).
6. `test_stock_ledger_counts_selling_units_not_content`: Verifies stock adjustments and ledger records count selling units (30 bottles -> 29 bottles after sale of 1 bottle), never content litres.

### Mobile Frontend Automated Tests
Executed:
```bash
npx tsc --noEmit
npx eslint . --quiet
npx jest --maxWorkers=2
```
**Results:**
- TypeScript: **0 errors**
- ESLint: **0 errors**
- Jest Suites: **26 / 26 passed** (180 / 180 tests passed)

Test coverage in `quantityPerUnit.test.tsx`:
1. Maps measurement units to short display symbols (`L`, `ml`, `kg`, `g`, `m`, `cm`, `pcs`).
2. Formats selling unit with content measurement (`Bottle (1 L)`, `Pack (500 g)`).
3. Gracefully formats products without measurement as selling unit only (`Bottle`).
4. Formats variant badges accurately in `VariantSelectionModal`.
5. Caches and searches `content_quantity` and `content_unit` in offline catalog.
6. Ensures CartStore adds and decrements integer selling units regardless of content measurement.

---

## 9. Current Limitations & Future Recommendations

1. **Fractional Pack Conversions:** The current system deliberately keeps selling units and content measurements separated. It does not automatically calculate bulk pack unpackaging (e.g. converting 1 Carton of 12 Bottles into 12 individual Bottle inventory items). If pack breakdown / recipe costing is desired in the future, a dedicated Composite Product / Bill of Materials (BOM) module should build upon these fields.
2. **Production Deployment Note:** The Alembic migration `g7a8b9c0d1e2_add_content_unit_to_products.py` is ready and verified locally; it must be applied to staging/production databases (`alembic upgrade head`) during the scheduled release window.
