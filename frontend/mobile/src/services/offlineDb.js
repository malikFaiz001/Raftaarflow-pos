// src/services/offlineDb.js
/**
 * Raftaar Flow POS - Local Persistent Storage & Offline Database (OFF-01..05)
 *
 * Implements durable local persistence on Android device for:
 * 1. Product catalog snapshot & category cache for offline lookups / barcode scans
 * 2. Active cart persistence across app restarts / crashes
 * 3. Outbox synchronization queue with UUIDv4 idempotency keys
 * 4. Sync metadata and connectivity state tracking
 *
 * Scoped strictly per-tenant/shop to prevent cross-shop data leaks.
 */

import * as Keychain from 'react-native-keychain';
import { generateUUIDv4 as generateUUID } from '../utils/uuid';

export const CATALOG_SCHEMA_VERSION = 2;

let currentShopId = null;

const getCatalogService = (shopId = currentShopId) =>
  shopId ? `com.raftaarflow.pos.offline.catalog.shop_${shopId}` : 'com.raftaarflow.pos.offline.catalog';

const getCartService = (shopId = currentShopId) =>
  shopId ? `com.raftaarflow.pos.offline.cart.shop_${shopId}` : 'com.raftaarflow.pos.offline.cart';

const getOutboxService = (shopId = currentShopId) =>
  shopId ? `com.raftaarflow.pos.offline.outbox.shop_${shopId}` : 'com.raftaarflow.pos.offline.outbox';

const getMetadataService = (shopId = currentShopId) =>
  shopId ? `com.raftaarflow.pos.offline.meta.shop_${shopId}` : 'com.raftaarflow.pos.offline.meta';

// Fast in-memory cache synchronized with durable storage
const memoryStore = {
  products: [],
  categories: [],
  cart: [],
  outbox: [],
  metadata: {
    lastSyncTimestamp: null,
    isOnline: true,
    syncInProgress: false,
    lastError: null,
  },
};

/**
 * Helper to safely write a JSON payload to durable storage via Keychain services
 */
const persistToStorage = async (serviceName, data) => {
  try {
    if (Keychain && typeof Keychain.setGenericPassword === 'function') {
      const payloadString = JSON.stringify(data);
      await Keychain.setGenericPassword('raftaar_pos_data', payloadString, {
        service: serviceName,
      });
    }
  } catch (err) {
    if (__DEV__) {
      console.warn(`[offlineDb] persistToStorage (${serviceName}) error:`, err?.message || err);
    }
  }
};

/**
 * Helper to load JSON payload from durable storage
 */
const loadFromStorage = async (serviceName, fallback = null) => {
  try {
    if (Keychain && typeof Keychain.getGenericPassword === 'function') {
      const creds = await Keychain.getGenericPassword({ service: serviceName });
      if (creds && creds.password) {
        return JSON.parse(creds.password);
      }
    }
  } catch (err) {
    if (__DEV__) {
      console.warn(`[offlineDb] loadFromStorage (${serviceName}) error:`, err?.message || err);
    }
  }
  return fallback;
};

export const offlineDb = {
  /**
   * Set active shop ID and initialize storage for this shop
   */
  async setActiveShop(shopId) {
    if (currentShopId === shopId && memoryStore.products.length > 0) {
      return;
    }
    currentShopId = shopId;
    await this.initialize(shopId);
  },

  /**
   * Clear in-memory session on cashier sign out to ensure zero cross-tenant catalog leakage
   */
  clearSession() {
    currentShopId = null;
    memoryStore.products = [];
    memoryStore.categories = [];
    memoryStore.cart = [];
    memoryStore.outbox = [];
    memoryStore.metadata = {
      lastSyncTimestamp: null,
      isOnline: true,
      syncInProgress: false,
      lastError: null,
    };
  },

  /**
   * Initialize local offline datastore for the active shop
   */
  async initialize(shopId = currentShopId) {
    try {
      currentShopId = shopId;
      const [savedCatalog, savedCart, savedOutbox, savedMeta] = await Promise.all([
        loadFromStorage(getCatalogService(shopId), { products: [], categories: [] }),
        loadFromStorage(getCartService(shopId), []),
        loadFromStorage(getOutboxService(shopId), []),
        loadFromStorage(getMetadataService(shopId), null),
      ]);

      if (savedCatalog && Array.isArray(savedCatalog.products)) {
        const cacheVersion = savedCatalog.version || 1;
        if (cacheVersion < CATALOG_SCHEMA_VERSION) {
          // Gracefully migrate legacy v1/v2 cache to current schema without crashing
          memoryStore.products = savedCatalog.products.map((p) => ({
            ...p,
            brand: p.brand ?? null,
            content_quantity: p.content_quantity ?? p.pack_quantity ?? null,
            content_unit: p.content_unit ?? null,
            has_variants: p.has_variants ?? false,
            variants: Array.isArray(p.variants)
              ? p.variants.map((v) => ({
                  ...v,
                  content_quantity: v.content_quantity ?? v.pack_quantity ?? null,
                  content_unit: v.content_unit ?? null,
                }))
              : [],
          }));
        } else {
          memoryStore.products = savedCatalog.products;
        }
        memoryStore.categories = savedCatalog.categories || [];
      } else {
        memoryStore.products = [];
        memoryStore.categories = [];
      }

      if (Array.isArray(savedCart)) {
        memoryStore.cart = savedCart;
      } else {
        memoryStore.cart = [];
      }

      if (Array.isArray(savedOutbox)) {
        memoryStore.outbox = savedOutbox;
      } else {
        memoryStore.outbox = [];
      }

      if (savedMeta) {
        memoryStore.metadata = { ...memoryStore.metadata, ...savedMeta };
      }
      return true;
    } catch (err) {
      console.error('[offlineDb] Initialization error:', err);
      return false;
    }
  },

  // -------------------------------------------------------------
  // Catalog Management (OFF-01, OFF-02, INV-01..05)
  // -------------------------------------------------------------

  async cacheCatalog(products = [], categories = []) {
    memoryStore.products = products;
    memoryStore.categories = categories;
    await persistToStorage(getCatalogService(), {
      version: CATALOG_SCHEMA_VERSION,
      updated_at: new Date().toISOString(),
      products,
      categories,
    });
  },

  getCachedProducts(activeOnly = true) {
    if (activeOnly) {
      return memoryStore.products.filter((p) => p.is_active !== false);
    }
    return [...memoryStore.products];
  },

  getCachedCategories() {
    return [...memoryStore.categories];
  },

  findProductByBarcodeOrSku(code) {
    if (!code) return null;
    const clean = String(code).trim().toLowerCase();
    for (const p of memoryStore.products) {
      if (
        (p.sku && p.sku.toLowerCase() === clean) ||
        (p.barcode && p.barcode.toLowerCase() === clean)
      ) {
        return p;
      }
      if (p.has_variants && Array.isArray(p.variants)) {
        const vMatch = p.variants.find(
          (v) =>
            (v.sku && v.sku.toLowerCase() === clean) ||
            (v.barcode && v.barcode.toLowerCase() === clean)
        );
        if (vMatch) {
          return {
            ...vMatch,
            name: vMatch.name || `${p.name} - ${vMatch.variant_name || ''}`,
            parent_name: p.name,
            brand: p.brand || vMatch.brand,
            category_id: p.category_id,
            parent_id: p.id,
            content_quantity: vMatch.content_quantity ?? vMatch.pack_quantity ?? null,
            content_unit: vMatch.content_unit ?? null,
          };
        }
      }
    }
    return null;
  },

  searchProducts(query = '', activeOnly = true) {
    const list = this.getCachedProducts(activeOnly);
    if (!query || !query.trim()) return list;
    const q = query.trim().toLowerCase();
    return list.filter(
      (p) =>
        (p.name && p.name.toLowerCase().includes(q)) ||
        (p.sku && p.sku.toLowerCase().includes(q)) ||
        (p.barcode && p.barcode.toLowerCase().includes(q)) ||
        (p.brand && p.brand.toLowerCase().includes(q)) ||
        (p.content_unit && p.content_unit.toLowerCase().includes(q)) ||
        (p.has_variants &&
          Array.isArray(p.variants) &&
          p.variants.some(
            (v) =>
              (v.name && v.name.toLowerCase().includes(q)) ||
              (v.variant_name && v.variant_name.toLowerCase().includes(q)) ||
              (v.sku && v.sku.toLowerCase().includes(q)) ||
              (v.brand && v.brand.toLowerCase().includes(q)) ||
              (v.content_unit && v.content_unit.toLowerCase().includes(q))
          ))
    );
  },

  // -------------------------------------------------------------
  // Cart Persistence across crashes/reboots (POS-01)
  // -------------------------------------------------------------

  async saveCart(cartItems = []) {
    memoryStore.cart = cartItems;
    await persistToStorage(getCartService(), cartItems);
  },

  getSavedCart() {
    return [...memoryStore.cart];
  },

  async clearCart() {
    memoryStore.cart = [];
    await persistToStorage(getCartService(), []);
  },

  // -------------------------------------------------------------
  // Outbox Synchronization Queue (OFF-03, OFF-04, OFF-05)
  // -------------------------------------------------------------

  /**
   * Enqueue an offline mutation with client-generated UUIDv4 idempotency key.
   * Types: 'CHECKOUT', 'STOCK_ADJUSTMENT', 'STOCK_RECEIVING', 'RETURN'
   */
  async enqueueOutbox(actionType, payload = {}) {
    const idempotencyKey = payload?.idempotency_key || generateUUID();
    const queueItem = {
      queue_id: generateUUID(),
      idempotency_key: idempotencyKey,
      action_type: actionType,
      payload: {
        ...(payload || {}),
        idempotency_key: idempotencyKey,
      },
      enqueued_at: new Date().toISOString(),
      retry_count: 0,
      status: 'pending', // 'pending' | 'processing' | 'synced' | 'failed'
      error_message: null,
    };

    memoryStore.outbox.push(queueItem);
    await persistToStorage(getOutboxService(), memoryStore.outbox);
    return queueItem;
  },

  getPendingOutbox() {
    return memoryStore.outbox.filter((item) => item.status === 'pending');
  },

  getAllOutbox() {
    return [...memoryStore.outbox];
  },

  async markItemSynced(queueId) {
    memoryStore.outbox = memoryStore.outbox.filter((item) => item.queue_id !== queueId);
    await persistToStorage(getOutboxService(), memoryStore.outbox);
  },

  async markItemFailed(queueId, errorMessage) {
    const item = memoryStore.outbox.find((i) => i.queue_id === queueId);
    if (item) {
      item.status = 'failed';
      item.error_message = errorMessage;
      item.retry_count = (item.retry_count || 0) + 1;
      await persistToStorage(getOutboxService(), memoryStore.outbox);
    }
  },

  async resetFailedItemsToPending() {
    memoryStore.outbox.forEach((item) => {
      if (item.status === 'failed') {
        item.status = 'pending';
        item.error_message = null;
      }
    });
    await persistToStorage(getOutboxService(), memoryStore.outbox);
  },

  // -------------------------------------------------------------
  // Metadata & Network Status
  // -------------------------------------------------------------

  getMetadata() {
    const failed = memoryStore.outbox.filter((i) => i.status === 'failed');
    return {
      ...memoryStore.metadata,
      pendingCount: this.getPendingOutbox().length,
      failedCount: failed.length,
      failedItems: failed,
    };
  },

  async updateMetadata(updates = {}) {
    memoryStore.metadata = { ...memoryStore.metadata, ...updates };
    await persistToStorage(getMetadataService(), memoryStore.metadata);
  },
};
