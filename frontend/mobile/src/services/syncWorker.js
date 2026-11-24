// src/services/syncWorker.js
/**
 * Raftaar Flow POS - Outbox Synchronization Worker (OFF-03, OFF-04, OFF-05)
 *
 * Implements FIFO transaction replay from local persistent outbox to the server:
 * - Processes pending outbox items sequentially.
 * - Respects idempotent UUIDv4 keys so network drops/retries are safe.
 * - Handles 409 conflicts vs successful replays.
 * - Notifies UI listeners on queue state changes.
 */

import { offlineDb } from './offlineDb';
import {
  checkoutService,
  productService,
  receivingService,
  returnService,
} from './api';

const listeners = new Set();
let isSyncing = false;

/**
 * Calculates exponential backoff with jitter:
 * delay = min(maxMs, baseMs * 2^retryCount) ± 20%
 */
export const calculateBackoffDelayMs = (retryCount = 0, baseMs = 1000, maxMs = 30000) => {
  const delay = Math.min(maxMs, baseMs * Math.pow(2, Math.max(0, retryCount)));
  const jitter = delay * 0.2 * (Math.random() - 0.5);
  return Math.max(baseMs, Math.round(delay + jitter));
};

export const syncWorker = {
  /**
   * Register a listener callback to receive sync state updates:
   * (state) => { isOnline, syncInProgress, pendingCount, lastSyncTimestamp, lastError }
   */
  subscribe(listener) {
    listeners.add(listener);
    // Initial emit
    listener(offlineDb.getMetadata());
    return () => listeners.delete(listener);
  },

  notifyListeners() {
    const meta = offlineDb.getMetadata();
    listeners.forEach((fn) => {
      try {
        fn(meta);
      } catch (err) {
        console.warn('[syncWorker] Listener notification error:', err);
      }
    });
  },

  /**
   * Process all pending outbox queue items in FIFO order
   */
  async processOutbox() {
    if (isSyncing) return;
    isSyncing = true;
    await offlineDb.updateMetadata({ syncInProgress: true, lastError: null });
    this.notifyListeners();

    try {
      const pendingItems = offlineDb.getPendingOutbox();

      for (const item of pendingItems) {
        try {
          await this.syncItem(item);
          await offlineDb.markItemSynced(item.queue_id);
          this.notifyListeners();
        } catch (err) {
          const status = err?.status || err?.response?.status;
          const detail =
            err?.message ||
            err?.response?.data?.detail ||
            'Network or server sync error';

          // If network error (offline), abort remaining queue gracefully
          if (!status || status === 0 || err.code === 'ECONNABORTED' || err.message === 'Network Error') {
            await offlineDb.updateMetadata({
              isOnline: false,
              lastError: 'Offline: Waiting for network connectivity',
            });
            break;
          }

          // If 503 Service Unavailable or 429 Too Many Requests, respect Retry-After header and back off
          if (status === 503 || status === 429) {
            const retryAfter = parseInt(err?.response?.headers?.['retry-after'] || '5', 10);
            await offlineDb.updateMetadata({
              isOnline: true,
              lastError: `Server busy (HTTP ${status}). Retrying in ${retryAfter}s`,
              retryAfterSeconds: retryAfter,
            });
            break; // Pause outbox queue; do not mark as failed
          }

          // If 409 Conflict, check if it was already processed (replay)
          if (status === 409) {
            console.warn(`[syncWorker] Item ${item.queue_id} conflict:`, detail);
            await offlineDb.markItemFailed(item.queue_id, `Conflict: ${detail}`);
          } else {
            console.error(`[syncWorker] Item ${item.queue_id} failed:`, detail);
            await offlineDb.markItemFailed(item.queue_id, detail);
          }
        }
      }

      await offlineDb.updateMetadata({
        lastSyncTimestamp: new Date().toISOString(),
        isOnline: true,
      });
    } catch (globalErr) {
      console.error('[syncWorker] Unexpected error during sync run:', globalErr);
      await offlineDb.updateMetadata({
        lastError: globalErr?.message || 'Sync failed',
      });
    } finally {
      isSyncing = false;
      await offlineDb.updateMetadata({ syncInProgress: false });
      this.notifyListeners();
    }
  },

  /**
   * Dispatch single outbox item to appropriate service API
   */
  async syncItem(item) {
    const { action_type, payload } = item;

    switch (action_type) {
      case 'CHECKOUT':
        return await checkoutService.processCheckout(payload);

      case 'STOCK_ADJUSTMENT':
        return await productService.adjustStock(
          payload.product_id,
          payload.stock,
          payload.reason
        );

      case 'STOCK_RECEIVING':
        return await receivingService.receiveStock(payload);

      case 'RETURN':
        return await returnService.createReturn(payload);

      default:
        throw new Error(`Unknown outbox action_type: ${action_type}`);
    }
  },

  /**
   * Trigger immediate sync attempt
   */
  async syncNow() {
    return await this.processOutbox();
  },
};
