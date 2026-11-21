/**
 * productGrouping.js
 * Groups products into unified family cards and standalone items.
 *
 * Ensures:
 * 1. Exactly 1 card per product family (parent product with attached variants array).
 * 2. Standalone products remain single top-level cards.
 * 3. Raw variants in flat lists are grouped under their parent and not rendered as orphan duplicate cards.
 */

/**
 * Groups an array of products into top-level display items (standalone products + family cards).
 *
 * @param {Array<Object>} products - Raw product list from API or offline cache
 * @returns {Array<Object>} Grouped product list
 */
export function groupProductFamilies(products = []) {
  if (!Array.isArray(products) || products.length === 0) {
    return [];
  }

  const parentMap = new Map();
  const orphanVariants = [];
  const standalones = [];

  // Pass 1: Index parents and standalones
  for (const item of products) {
    if (!item) continue;

    if (item.has_variants || (!item.parent_id && Array.isArray(item.variants) && item.variants.length > 0)) {
      // It is a parent family
      const existing = parentMap.get(item.id);
      if (!existing) {
        parentMap.set(item.id, {
          ...item,
          variants: Array.isArray(item.variants) ? [...item.variants] : [],
        });
      } else {
        // Merge variants if already partially collected
        const currentVariants = existing.variants || [];
        const incomingVariants = item.variants || [];
        const mergedMap = new Map();
        currentVariants.forEach((v) => mergedMap.set(v.id, v));
        incomingVariants.forEach((v) => mergedMap.set(v.id, v));
        existing.variants = Array.from(mergedMap.values());
      }
    } else if (item.parent_id) {
      // It is a variant of a parent
      // We will associate it in Pass 2
    } else {
      // Standalone product
      standalones.push(item);
    }
  }

  // Pass 2: Attach variants to their parent if present
  for (const item of products) {
    if (item && item.parent_id) {
      const parent = parentMap.get(item.parent_id);
      if (parent) {
        const alreadyHasVariant = parent.variants.some((v) => v.id === item.id);
        if (!alreadyHasVariant) {
          parent.variants.push(item);
        }
      } else {
        orphanVariants.push(item);
      }
    }
  }

  // Assemble final result preserving order of parents and standalones
  const result = [];
  const emittedIds = new Set();

  for (const item of products) {
    if (!item) continue;
    if (item.parent_id) continue; // Variants are nested under parents

    if (parentMap.has(item.id)) {
      if (!emittedIds.has(item.id)) {
        emittedIds.add(item.id);
        result.push(parentMap.get(item.id));
      }
    } else {
      if (!emittedIds.has(item.id)) {
        emittedIds.add(item.id);
        result.push(item);
      }
    }
  }

  // If there were orphan variants whose parents were not in the array, append them so they aren't lost
  for (const orphan of orphanVariants) {
    if (!emittedIds.has(orphan.id)) {
      emittedIds.add(orphan.id);
      result.push(orphan);
    }
  }

  return result;
}
