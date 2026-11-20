// src/services/offlineDb.js
/**
 * Raftaar Flow POS - Local Persistent Storage & Offline Database (OFF-01..05)
 *
 * Implements durable local persistence on Android device for:
 * 1. Product catalog snapshot & category cache for offline lookups / barcode scans
 * 2. Active cart persistence across app restarts / crashes
 * 3. Outbox synchronization queue with UUIDv4 idempotency keys
 * 4. Sync metadata and connectivity state tracking
 */

import * as Keychain from 'react-native-keychain';
import { generateUUIDv4 as generateUUID } from '../utils/uuid';

const SERVICE_CATALOG = 'com.raftaarflow.pos.offline.catalog';
const SERVICE_CART = 'com.raftaarflow.pos.offline.cart';
const SERVICE_OUTBOX = 'com.raftaarflow.pos.offline.outbox';
const SERVICE_METADATA = 'com.raftaarflow.pos.offline.meta';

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
      // Split payload if needed or store as username/password
      await Keychain.setGenericPassword('raftaar_pos_data', payloadString, {
        service: serviceName,
      });
    }
  } catch (err) {
    // Non-fatal warning; in-memory copy ensures continuous app function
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
   * Initialize local offline datastore on application launch
   */
  async initialize() {
    try {
      const [savedCatalog, savedCart, savedOutbox, savedMeta] = await Promise.all([
        loadFromStorage(SERVICE_CATALOG, { products: [], categories: [] }),
        loadFromStorage(SERVICE_CART, []),
        loadFromStorage(SERVICE_OUTBOX, []),
        loadFromStorage(SERVICE_METADATA, null),
      ]);

      if (savedCatalog && Array.isArray(savedCatalog.products)) {
        memoryStore.products = savedCatalog.products;
        memoryStore.categories = savedCatalog.categories || [];
      }
      if (Array.isArray(savedCart)) {
        memoryStore.cart = savedCart;
      }
      if (Array.isArray(savedOutbox)) {
        memoryStore.outbox = savedOutbox;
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
    await persistToStorage(SERVICE_CATALOG, { products, categories });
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
    return (
      memoryStore.products.find(
        (p) =>
          (p.sku && p.sku.toLowerCase() === clean) ||
          (p.barcode && p.barcode.toLowerCase() === clean)
      ) || null
    );
  },

  searchProducts(query = '', activeOnly = true) {
    const list = this.getCachedProducts(activeOnly);
    if (!query || !query.trim()) return list;
    const q = query.trim().toLowerCase();
    return list.filter(
      (p) =>
        (p.name && p.name.toLowerCase().includes(q)) ||
        (p.sku && p.sku.toLowerCase().includes(q)) ||
        (p.barcode && p.barcode.toLowerCase().includes(q))
    );
  },

  // -------------------------------------------------------------
  // Cart Persistence across crashes/reboots (POS-01)
  // -------------------------------------------------------------

  async saveCart(cartItems = []) {
    memoryStore.cart = cartItems;
    await persistToStorage(SERVICE_CART, cartItems);
  },

  getSavedCart() {
    return [...memoryStore.cart];
  },

  async clearCart() {
    memoryStore.cart = [];
    await persistToStorage(SERVICE_CART, []);
  },

  // -------------------------------------------------------------
  // Outbox Synchronization Queue (OFF-03, OFF-04, OFF-05)
  // -------------------------------------------------------------

  /**
   * Enqueue an offline mutation with client-generated UUIDv4 idempotency key.
   * Types: 'CHECKOUT', 'STOCK_ADJUSTMENT', 'STOCK_RECEIVING', 'RETURN'
   */
  async enqueueOutbox(actionType, payload) {
    const queueItem = {
      queue_id: generateUUID(),
      idempotency_key: payload.idempotency_key || generateUUID(),
      action_type: actionType,
      payload: {
        ...payload,
        idempotency_key: payload.idempotency_key || generateUUID(),
      },
      enqueued_at: new Date().toISOString(),
      retry_count: 0,
      status: 'pending', // 'pending' | 'processing' | 'synced' | 'failed'
      error_message: null,
    };

    memoryStore.outbox.push(queueItem);
    await persistToStorage(SERVICE_OUTBOX, memoryStore.outbox);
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
    await persistToStorage(SERVICE_OUTBOX, memoryStore.outbox);
  },

  async markItemFailed(queueId, errorMessage) {
    const item = memoryStore.outbox.find((i) => i.queue_id === queueId);
    if (item) {
      item.status = 'failed';
      item.error_message = errorMessage;
      item.retry_count = (item.retry_count || 0) + 1;
      await persistToStorage(SERVICE_OUTBOX, memoryStore.outbox);
    }
  },

  async resetFailedItemsToPending() {
    memoryStore.outbox.forEach((item) => {
      if (item.status === 'failed') {
        item.status = 'pending';
        item.error_message = null;
      }
    });
    await persistToStorage(SERVICE_OUTBOX, memoryStore.outbox);
  },

  // -------------------------------------------------------------
  // Metadata & Network Status
  // -------------------------------------------------------------

  getMetadata() {
    return {
      ...memoryStore.metadata,
      pendingCount: this.getPendingOutbox().length,
    };
  },

  async updateMetadata(updates = {}) {
    memoryStore.metadata = { ...memoryStore.metadata, ...updates };
    await persistToStorage(SERVICE_METADATA, memoryStore.metadata);
  },
};
