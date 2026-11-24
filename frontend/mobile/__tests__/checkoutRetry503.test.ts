/**
 * Tests for mobile 503 Retry-After backoff and outbox queue resilience.
 */

import { syncWorker } from '../src/services/syncWorker';
import { offlineDb } from '../src/services/offlineDb';
import { checkoutService } from '../src/services/api';

jest.mock('../src/services/offlineDb', () => {
  let metadata = { isOnline: true, lastError: null, retryAfterSeconds: 0 };
  let queue = [];
  return {
    offlineDb: {
      getPendingOutbox: jest.fn(() => queue),
      getPendingQueue: jest.fn(() => queue),
      getMetadata: jest.fn(() => metadata),
      updateMetadata: jest.fn((updates) => {
        metadata = { ...metadata, ...updates };
        return Promise.resolve(metadata);
      }),
      markItemSynced: jest.fn(() => Promise.resolve()),
      markItemFailed: jest.fn(() => Promise.resolve()),
      _setQueue: (items) => {
        queue = items;
      },
      _getMetadata: () => metadata,
    },
  };
});

jest.mock('../src/services/api', () => ({
  checkoutService: {
    processCheckout: jest.fn(),
  },
  productService: {
    adjustStock: jest.fn(),
  },
  receivingService: {
    createBatch: jest.fn(),
  },
  returnService: {
    processReturn: jest.fn(),
  },
}));

describe('checkoutRetry503 and syncWorker resilience', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('pauses sync pass without marking item failed when server returns HTTP 503 with Retry-After', async () => {
    const mockItem = {
      queue_id: 'outbox-item-503',
      action_type: 'CHECKOUT',
      payload: { idempotency_key: 'idemp-503', items: [] },
    };
    (offlineDb as any)._setQueue([mockItem]);

    const error503: any = new Error('Service Unavailable');
    error503.status = 503;
    error503.response = {
      status: 503,
      headers: { 'retry-after': '8' },
      data: { detail: 'Database connection pool busy' },
    };

    (checkoutService.processCheckout as jest.Mock).mockRejectedValueOnce(error503);

    await syncWorker.processOutbox();

    // Verify item was NOT marked failed
    expect(offlineDb.markItemFailed).not.toHaveBeenCalled();
    expect(offlineDb.markItemSynced).not.toHaveBeenCalled();

    // Verify metadata was updated with retry-after information
    expect(offlineDb.updateMetadata).toHaveBeenCalledWith(
      expect.objectContaining({
        retryAfterSeconds: 8,
        lastError: expect.stringContaining('Retrying in 8s'),
      })
    );
  });
});
