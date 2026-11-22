/**
 * cartStore.js
 * Centralized cart state and integrity management for Raftaar Flow POS.
 *
 * Enforces:
 * 1. Variant integrity: Parent products (has_variants=true) cannot be added to cart.
 * 2. Cart line merge: Adding the same variant/product merges quantity into a single line.
 * 3. Stock limits: Items cannot exceed available stock.
 * 4. Catalog synchronization: Validates price/stock against latest catalog on re-open / before checkout.
 */

export const CartStore = {
  /**
   * Adds an item or increments its quantity in the cart.
   * Merges identical variants/products into a single line.
   * Rejects parent products (has_variants === true).
   *
   * @param {Object} currentCart - Current cart map { [id]: { item, qty, finalPrice, billDescription } }
   * @param {Object} product - Product/variant to add
   * @param {number} delta - Quantity to add (default: 1)
   * @returns {{ nextCart: Object, error: string|null }}
   */
  addItem(currentCart, product, delta = 1) {
    if (!product || !product.id) {
      return { nextCart: currentCart, error: 'Invalid product' };
    }

    if (product.has_variants) {
      return {
        nextCart: currentCart,
        error: 'Parent product cannot be sold directly; choose a pack size/variant',
      };
    }

    const basePrice = Number(product.sale_price || 0);
    const currentLine = currentCart[product.id] || {
      item: product,
      qty: 0,
      originalPrice: basePrice,
      finalPrice: basePrice,
      billDescription: product.description || '',
    };

    const nextQty = Math.max(0, currentLine.qty + delta);

    if (nextQty === 0) {
      const next = { ...currentCart };
      delete next[product.id];
      return { nextCart: next, error: null };
    }

    const availableStock = parseFloat(product.stock ?? 0);
    if (!product.is_custom && nextQty > availableStock) {
      return {
        nextCart: currentCart,
        error: `Only ${availableStock} available in stock.`,
      };
    }

    return {
      nextCart: {
        ...currentCart,
        [product.id]: {
          ...currentLine,
          item: product,
          qty: nextQty,
        },
      },
      error: null,
    };
  },

  /**
   * Updates an item's quantity in the cart.
   */
  updateQty(currentCart, productId, delta) {
    const currentLine = currentCart[productId];
    if (!currentLine) return { nextCart: currentCart, error: 'Item not in cart' };
    return this.addItem(currentCart, currentLine.item, delta);
  },

  /**
   * Removes an item completely from the cart.
   */
  removeItem(currentCart, productId) {
    const next = { ...currentCart };
    delete next[productId];
    return next;
  },

  /**
   * Validates each cart line against the latest catalog products.
   * Updates prices and adjusts quantities to match current stock.
   *
   * @param {Object} currentCart - Current cart map
   * @param {Array} catalogProducts - Latest catalog product list from backend/cache
   * @returns {{
   *   validatedCart: Object,
   *   hasChanges: boolean,
   *   warnings: Array<string>,
   *   removedItems: Array<Object>
   * }}
   */
  validateCartAgainstCatalog(currentCart, catalogProducts = []) {
    if (!currentCart || Object.keys(currentCart).length === 0) {
      return { validatedCart: {}, hasChanges: false, warnings: [], removedItems: [] };
    }

    const catalogMap = new Map();
    (catalogProducts || []).forEach((p) => {
      catalogMap.set(String(p.id), p);
      if (Array.isArray(p.variants)) {
        p.variants.forEach((v) => catalogMap.set(String(v.id), v));
      }
    });

    const validatedCart = {};
    let hasChanges = false;
    const warnings = [];
    const removedItems = [];

    for (const [id, line] of Object.entries(currentCart)) {
      if (!line || !line.item) continue;

      // Custom line items (quick items) bypass catalog check
      if (line.item.is_custom) {
        validatedCart[id] = line;
        continue;
      }

      const catalogProduct = catalogMap.get(String(line.item.id));

      // Product no longer exists or archived
      if (!catalogProduct || !catalogProduct.is_active) {
        hasChanges = true;
        removedItems.push(line);
        warnings.push(`"${line.item.name}" is no longer available and was removed.`);
        continue;
      }

      // Product changed to parent family
      if (catalogProduct.has_variants) {
        hasChanges = true;
        removedItems.push(line);
        warnings.push(`"${catalogProduct.name}" is a parent product and cannot be sold directly.`);
        continue;
      }

      const latestPrice = Number(catalogProduct.sale_price || 0);
      const availableStock = parseFloat(catalogProduct.stock ?? 0);
      let adjustedQty = line.qty;

      // Price changed in catalog: preserve intentional manual overrides!
      const lineOriginal = line.originalPrice !== undefined ? line.originalPrice : line.finalPrice;
      let finalPrice = line.finalPrice;
      let originalPrice = lineOriginal;

      if (latestPrice !== lineOriginal) {
        hasChanges = true;
        warnings.push(`Catalog price for "${catalogProduct.name}" changed from PKR ${lineOriginal} to PKR ${latestPrice}.`);
        // If cashier had NOT overridden price (finalPrice == lineOriginal), sync to latestPrice
        if (line.finalPrice === lineOriginal) {
          finalPrice = latestPrice;
        }
        // Update line's originalPrice reference to new catalog price
        originalPrice = latestPrice;
      }

      // Out of stock
      if (availableStock <= 0) {
        hasChanges = true;
        removedItems.push(line);
        warnings.push(`"${catalogProduct.name}" is out of stock and was removed.`);
        continue;
      }

      // Quantity exceeds stock
      if (adjustedQty > availableStock) {
        hasChanges = true;
        warnings.push(`Quantity for "${catalogProduct.name}" reduced to available stock (${availableStock}).`);
        adjustedQty = availableStock;
      }

      validatedCart[id] = {
        ...line,
        item: catalogProduct,
        qty: adjustedQty,
        originalPrice,
        finalPrice,
      };
    }

    return {
      validatedCart,
      hasChanges,
      warnings,
      removedItems,
    };
  },

  /**
   * Calculates total items, price, and profit for the given cart map.
   */
  calculateTotals(cartMap) {
    let totalItems = 0;
    let totalPrice = 0;
    let totalProfit = 0;

    Object.values(cartMap || {}).forEach(({ item, qty, finalPrice }) => {
      totalItems += qty;
      totalPrice += qty * finalPrice;
      const unitCost = Number(item?.cost_price || 0);
      totalProfit += Math.max(0, qty * (finalPrice - unitCost));
    });

    return {
      totalItems,
      totalPrice,
      totalProfit,
    };
  },
};

export default CartStore;
