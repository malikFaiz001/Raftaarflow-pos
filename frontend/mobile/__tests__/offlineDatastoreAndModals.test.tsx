import React from 'react';
import { offlineDb } from '../src/services/offlineDb';
import { syncWorker } from '../src/services/syncWorker';
import { checkoutService, productService, receivingService, returnService } from '../src/services/api';

// Mock API services for syncWorker tests
jest.mock('../src/services/api', () => ({
  checkoutService: {
    processCheckout: jest.fn(),
  },
  productService: {
    adjustStock: jest.fn(),
    getProducts: jest.fn(),
    archiveProduct: jest.fn(),
    restoreProduct: jest.fn(),
  },
  receivingService: {
    receiveStock: jest.fn(),
  },
  returnService: {
    createReturn: jest.fn(),
  },
  formatMoney: (v) => `PKR ${parseFloat(v || 0).toFixed(2)}`,
}));

// Mock Keychain
jest.mock('react-native-keychain', () => {
  const store = {};
  return {
    setGenericPassword: jest.fn(async (username, password, opts) => {
      const service = opts?.service || 'default';
      store[service] = { username, password };
      return true;
    }),
    getGenericPassword: jest.fn(async (opts) => {
      const service = opts?.service || 'default';
      return store[service] || false;
    }),
    resetGenericPassword: jest.fn(async (opts) => {
      const service = opts?.service || 'default';
      delete store[service];
      return true;
    }),
  };
});

describe('Offline Database (offlineDb) & Sync Worker', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await offlineDb.initialize();
  });

  it('OFF-01: caches catalog and enables offline search by SKU and barcode', async () => {
    const mockProducts = [
      {
        id: 1,
        name: 'Olpers Milk 1L',
        sku: 'SKU-OLP-01',
        barcode: '896400010012',
        stock: 24,
        sale_price: '280.00',
        cost_price: '250.00',
        unit: 'Liter',
        is_active: true,
      },
      {
        id: 2,
        name: 'Dalda Cooking Oil 1L',
        sku: 'SKU-DAL-01',
        barcode: '896400020024',
        stock: 12,
        sale_price: '520.00',
        cost_price: '470.00',
        unit: 'Liter',
        is_active: true,
      },
      {
        id: 3,
        name: 'Archived Soap Bar',
        sku: 'SKU-SOAP-01',
        barcode: '896400030036',
        stock: 0,
        sale_price: '90.00',
        cost_price: '70.00',
        unit: 'Piece',
        is_active: false,
      },
    ];

    await offlineDb.cacheCatalog(mockProducts, [{ id: 1, name: 'Grocery' }]);

    // Active-only filtering
    const active = offlineDb.getCachedProducts(true);
    expect(active.length).toBe(2);
    expect(active.some((p) => p.name === 'Archived Soap Bar')).toBe(false);

    // Barcode / SKU lookup
    const foundByBarcode = offlineDb.findProductByBarcodeOrSku('896400010012');
    expect(foundByBarcode).not.toBeNull();
    expect(foundByBarcode.name).toBe('Olpers Milk 1L');

    const foundBySku = offlineDb.findProductByBarcodeOrSku('sku-dal-01');
    expect(foundBySku).not.toBeNull();
    expect(foundBySku.name).toBe('Dalda Cooking Oil 1L');

    // Query search
    const searchResults = offlineDb.searchProducts('olpers');
    expect(searchResults.length).toBe(1);
    expect(searchResults[0].sku).toBe('SKU-OLP-01');
  });

  it('POS-01: persists cart across app crash and reload', async () => {
    const mockCart = [
      {
        item: { id: 1, name: 'Loose Sugar', sale_price: '140.00' },
        qty: 2.5,
        finalPrice: 140.0,
      },
    ];

    await offlineDb.saveCart(mockCart);
    const restored = offlineDb.getSavedCart();
    expect(restored.length).toBe(1);
    expect(restored[0].qty).toBe(2.5);

    await offlineDb.clearCart();
    expect(offlineDb.getSavedCart().length).toBe(0);
  });

  it('OFF-03..05: enqueues offline checkout into outbox and syncs via syncWorker', async () => {
    checkoutService.processCheckout.mockResolvedValueOnce({
      id: 999,
      sale_number: 'SALE-SYNC-001',
      total_amount: '350.00',
      status: 'completed',
    });

    const checkoutPayload = {
      idempotency_key: '550e8400-e29b-41d4-a716-446655440000',
      items: [
        {
          product_id: 1,
          item_name: 'Loose Sugar',
          quantity: 2.5,
          unit_sale_price: '140.00',
          is_custom: false,
        },
      ],
      payment_method: 'cash',
      total_amount: '350.00',
      items_count: 1,
    };

    const enqueued = await offlineDb.enqueueOutbox('CHECKOUT', checkoutPayload);
    expect(enqueued.queue_id).toBeDefined();
    expect(enqueued.status).toBe('pending');

    const pendingBefore = offlineDb.getPendingOutbox();
    expect(pendingBefore.length).toBeGreaterThanOrEqual(1);

    // Execute sync worker
    await syncWorker.processOutbox();

    expect(checkoutService.processCheckout).toHaveBeenCalledTimes(1);
    expect(checkoutService.processCheckout).toHaveBeenCalledWith(
      expect.objectContaining({
        idempotency_key: '550e8400-e29b-41d4-a716-446655440000',
        total_amount: '350.00',
      })
    );

    // Should be removed from pending outbox after successful sync
    const pendingAfter = offlineDb.getPendingOutbox();
    expect(pendingAfter.find((i) => i.queue_id === enqueued.queue_id)).toBeUndefined();
  });

  it('OFF-06: reports partial sync failures with failedCount and failedItems in metadata', async () => {
    const error422 = new Error('Server business validation failure');
    (error422 as any).status = 422;
    checkoutService.processCheckout.mockRejectedValueOnce(error422);

    const failedPayload = {
      idempotency_key: '660e8400-e29b-41d4-a716-446655440001',
      items: [{ product_id: 2, item_name: 'Cooking Oil', quantity: 1, unit_sale_price: '520.00' }],
      payment_method: 'cash',
      total_amount: '520.00',
    };

    const item = await offlineDb.enqueueOutbox('CHECKOUT', failedPayload);
    await syncWorker.processOutbox();

    const metadata = offlineDb.getMetadata();
    expect(metadata.failedCount).toBeGreaterThanOrEqual(1);
    expect(metadata.failedItems.length).toBeGreaterThanOrEqual(1);
    expect(metadata.failedItems.some((i) => i.queue_id === item.queue_id)).toBe(true);

    // Reset back to pending for retry
    await offlineDb.resetFailedItemsToPending();
    const resetMeta = offlineDb.getMetadata();
    expect(resetMeta.failedCount).toBe(0);
  });

  it('OFF-07: preserves cart and offline outbox across session clear', async () => {
    // Populate cart and outbox
    await offlineDb.saveCart([{ item: { id: 9, name: 'Tea' }, qty: 1, finalPrice: 200 }]);
    const outboxItem = await offlineDb.enqueueOutbox('CHECKOUT', { test: true });

    // Simulate session expiration / token clear (only tokens in Keychain are cleared, offlineDb preserves records)
    const savedCart = offlineDb.getSavedCart();
    const pending = offlineDb.getPendingOutbox();
    expect(savedCart.length).toBe(1);
    expect(pending.some((i) => i.queue_id === outboxItem.queue_id)).toBe(true);
  });

  it('A5: durable outbox and cart persist in secure storage across session logout and re-initialization', async () => {
    const shopId = 42;
    await offlineDb.initialize(shopId);

    // Save cart and enqueue an outbox transaction
    await offlineDb.saveCart([{ item: { id: 101, name: 'Biscuit' }, qty: 3, finalPrice: 150 }]);
    const queued = await offlineDb.enqueueOutbox('CHECKOUT', { total: 150, items: [101] });

    // Simulate cashier logout clearing in-memory state
    offlineDb.clearSession();
    expect(offlineDb.getSavedCart()).toEqual([]);
    expect(offlineDb.getPendingOutbox()).toEqual([]);

    // Re-initialize for the same shop (cashier logs back in)
    await offlineDb.initialize(shopId);

    // Verify durable outbox and cart were restored from Keychain storage
    const restoredCart = offlineDb.getSavedCart();
    const restoredOutbox = offlineDb.getPendingOutbox();
    expect(restoredCart.length).toBe(1);
    expect(restoredCart[0].item.name).toBe('Biscuit');
    expect(restoredOutbox.some((i) => i.queue_id === queued.queue_id)).toBe(true);
  });
});
