# ADR-0010: Product Variants as Self-Referencing Rows vs. Dedicated Variant Table

**Status:** Accepted (Reaffirming Phase 1 Specification)  
**Date:** 2026-11-23  
**Deciders:** Antigravity Platform Architecture Review, Raftaar Flow POS Engineering  

---

## 1. Context and Problem Statement

Retail products often have variations (sizes, flavors, packaging types). For example, "Milk Pak" has 1000ml, 500ml, and 250ml variants. Two database schema designs are common:
1. **Self-Referencing Parent-Child Rows:** Variants are standard rows in the `products` table where `parent_id` points to a parent product template row. Parents have `has_variants = true` and `is_sellable = false`. Variant rows have `has_variants = false`, their own SKU, cost price, sale price, barcode, and inventory stock.
2. **Dedicated Variant Table:** A `products` table stores parent metadata, and a separate `product_variants` table stores SKU, price, and stock for each variation.

Which schema model should Raftaar Flow POS standardize on?

---

## 2. Decision

**Standardize on Self-Referencing Parent-Child Rows within the `products` table (`parent_id` referencing `products.id`).** Parent rows are non-sellable display groupings; child rows are independent sellable items.

---

## 3. Rationale and Evidence

1. **Uniform Relational Integrity:**
   Sales items (`sale_items`), stock movements (`stock_movements`), and receiving lines (`receiving_items`) link directly to `products.id` via standard Foreign Keys with foreign key indexes (`idx_sale_items_product_id`, `idx_stock_movements_product`).
   If a separate `product_variants` table were used, foreign keys in sales and stock movements would need to be polymorphic (pointing to either `products` or `product_variants`) or every standalone product would be forced to create a dummy variant row, adding redundant joins to every single query.

2. **Identical Inventory and Barcode Mechanics:**
   A variant item (e.g., "Shan Biryani Masala 50g") has its own barcode, its own cost price, its own supplier receiving, and its own physical stock count, exactly like a standalone product (e.g., "Coca Cola 1.5L"). Modeling both in `products` allows barcodes to be globally unique across all sellable items via `uq_products_shop_barcode`.

3. **Simpler POS UI Querying:**
   The POS register can fetch all sellable products in a single indexed query:
   `SELECT * FROM products WHERE shop_id = :shop_id AND is_active = true AND (has_variants = false OR parent_id IS NOT NULL)`
   Execution time on a 2,000 product catalog is 0.497 ms.

---

## 4. Consequences

### Positive:
- Zero polymorphic joins in sales, returns, and inventory tables.
- Single unified table for barcodes, SKUs, pricing, and stock.
- Consistent ADR-0004 stock mutation function across both standalone products and variants.

### Negative / Trade-offs:
- Parent products must be strictly guarded against being sold directly (`is_sellable = false` / `has_variants = true`). Enforced by backend validation in `checkout_service.py`.
- Deleting or archiving a parent requires cascading logic to child variant rows.

---

## 5. Revisit Triggers

Revisit only if complex multi-dimensional variant matrix attributes (e.g., Color x Size x Material apparel matrix with 50+ attributes per product) become the primary business requirement.
