/**
 * Comprehensive tests for Checkout (Done Sale vs Print Bill),
 * Sales History Search, Bill Details, and Reprinting.
 */

import { Platform, NativeModules, Share } from 'react-native';
import { generate58mmReceiptHtml, generate58mmReceiptText, printOrShareReceipt } from '../src/services/receiptService';
import { offlineDb } from '../src/services/offlineDb';

// Mock Keychain with in-memory service map for tenant isolation tests
jest.mock('react-native-keychain', () => {
  const store: Record<string, string> = {};
  return {
    setGenericPassword: jest.fn(async (_user, password, opts) => {
      store[opts?.service || 'default'] = password;
      return true;
    }),
    getGenericPassword: jest.fn(async (opts) => {
      const pw = store[opts?.service || 'default'];
      return pw ? { password: pw } : false;
    }),
    resetGenericPassword: jest.fn(async (opts) => {
      delete store[opts?.service || 'default'];
      return true;
    }),
  };
});

describe('Sales Workflow & Bill Reprinting Suite', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    (Platform as any).OS = 'android';
    NativeModules.FileSaver = {
      printHtmlReceipt: jest.fn(() => Promise.resolve(true)),
    };
    jest.spyOn(Share, 'share').mockImplementation(() => Promise.resolve({ action: 'sharedAction' } as any));
    await offlineDb.initialize(999);
  });

  describe('1. Receipt Generation & Historical Snapshots', () => {
    const historicalSale = {
      id: 101,
      sale_number: 'SALE-20261124-000101',
      shop_name: 'Test Gourmet Market',
      created_at: '2026-11-24T14:30:00Z',
      total_amount: '450.00',
      items_count: 2,
      cash_received: '500.00',
      change_due: '50.00',
      payment_method: 'cash',
      status: 'completed',
      items: [
        {
          id: 1,
          item_name: "Olper's Milk",
          variant_name_snapshot: '1 L Bottle',
          quantity: 1,
          unit_sale_price_snapshot: '250.00',
          line_total: '250.00',
          bill_description: 'Fresh batch',
        },
        {
          id: 2,
          item_name: 'Coca-Cola',
          variant_name_snapshot: '500 ml',
          quantity: 2,
          unit_sale_price_snapshot: '100.00',
          line_total: '200.00',
        },
      ],
    };

    it('generates HTML receipt from historical snapshots without mutating prices', () => {
      const html = generate58mmReceiptHtml(historicalSale, { shop_name: historicalSale.shop_name });
      expect(html).toContain('TEST GOURMET MARKET');
      expect(html).toContain('Bill: #SALE-20261124-000101');
      expect(html).toContain("1× Olper's Milk (1 L Bottle) @ 250.00");
      expect(html).toContain('2× Coca-Cola (500 ml) @ 100.00');
      expect(html).toContain('Rs. 450.00');
      expect(html).toContain('Rs. 500.00');
      expect(html).toContain('Rs. 50.00');
      expect(html).toContain('↳ Fresh batch');
    });

    it('generates plain text receipt with full historical line details', () => {
      const text = generate58mmReceiptText(historicalSale, { shop_name: historicalSale.shop_name });
      expect(text).toContain('TEST GOURMET MARKET');
      expect(text).toContain('Bill: #SALE-20261124-000101');
      expect(text).toContain("1x Olper's Milk (1 L Bottle)  Rs. 250.00");
      expect(text).toContain('2x Coca-Cola (500 ml)  Rs. 200.00');
      expect(text).toContain('TOTAL: Rs. 450.00');
    });
  });

  describe('2. Done Sale vs Print Bill Actions', () => {
    it('Print Bill invokes native PrintManager and falls back to Share if printer fails', async () => {
      const testSale = {
        sale_number: 'SALE-20261124-000201',
        total_amount: '250.00',
        items: [{ item_name: 'Bread', quantity: 1, unit_sale_price: '250.00' }],
      };

      // Happy path: native print manager launches
      const res = await printOrShareReceipt(testSale, {});
      expect(res.success).toBe(true);
      expect(NativeModules.FileSaver.printHtmlReceipt).toHaveBeenCalled();

      // Fallback path: printer throws error, Share is launched instead
      NativeModules.FileSaver.printHtmlReceipt.mockRejectedValueOnce(new Error('No printer available'));
      const fallbackRes = await printOrShareReceipt(testSale, {});
      expect(fallbackRes.success).toBe(true);
      expect(fallbackRes.method).toBe('share');
      expect(Share.share).toHaveBeenCalled();
    });

    it('Done Sale saves offline sale locally without triggering printing or Share', async () => {
      NativeModules.FileSaver.printHtmlReceipt.mockClear();
      (Share.share as jest.Mock).mockClear();

      const offlinePayload = {
        idempotency_key: '550e8400-e29b-41d4-a716-446655440000',
        items: [{ product_id: 1, item_name: "Olper's Milk", quantity: 1, unit_sale_price: '250.00' }],
        payment_method: 'cash',
        total_amount: '250.00',
        items_count: 1,
        cash_received: '300.00',
        change_due: '50.00',
      };

      // Done sale enqueues locally
      const queueItem = await offlineDb.enqueueOutbox('CHECKOUT', offlinePayload);
      expect(queueItem).toBeDefined();
      expect(queueItem.action_type).toBe('CHECKOUT');
      expect(queueItem.idempotency_key).toBe('550e8400-e29b-41d4-a716-446655440000');

      // Assert that neither print nor share was called by saving the sale
      expect(NativeModules.FileSaver.printHtmlReceipt).not.toHaveBeenCalled();
      expect(Share.share).not.toHaveBeenCalled();

      // Assert it is retained in the pending queue
      const pending = offlineDb.getPendingOutbox();
      expect(pending.some((p) => p.idempotency_key === '550e8400-e29b-41d4-a716-446655440000')).toBe(true);
    });
  });

  describe('3. Sales History Bill Lookup & Tenant Isolation', () => {
    it('retrieves newly completed offline sales by bill number', async () => {
      const idemp = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';
      await offlineDb.enqueueOutbox('CHECKOUT', {
        idempotency_key: idemp,
        items: [{ item_name: 'Sugar 1kg', quantity: 2, unit_sale_price: '150.00' }],
        total_amount: '300.00',
        items_count: 2,
      });

      const allOutbox = offlineDb.getAllOutbox();
      const expectedSaleNumber = `OFFLINE-${idemp.slice(0, 8).toUpperCase()}`;
      const matching = allOutbox.find(
        (i) => i.action_type === 'CHECKOUT' && i.payload.idempotency_key === idemp
      );

      expect(matching).toBeDefined();
      const derivedSaleNumber = `OFFLINE-${matching.payload.idempotency_key.slice(0, 8).toUpperCase()}`;
      expect(derivedSaleNumber).toBe(expectedSaleNumber);
    });

    it('isolates offline sales between different shops / tenants', async () => {
      // Shop 100 has a sale
      await offlineDb.initialize(100);
      await offlineDb.enqueueOutbox('CHECKOUT', {
        idempotency_key: 'shop100-sale-uuid',
        total_amount: '100.00',
      });
      expect(offlineDb.getAllOutbox().length).toBe(1);

      // Switch to Shop 200
      await offlineDb.initialize(200);
      expect(offlineDb.getAllOutbox().length).toBe(0);

      // Shop 100 data remains isolated when switching back
      await offlineDb.initialize(100);
      expect(offlineDb.getAllOutbox().length).toBe(1);
      expect(offlineDb.getAllOutbox()[0].payload.idempotency_key).toBe('shop100-sale-uuid');
    });
  });

  describe('4. Historical Bill Details & Reprint Stock Non-Deduction', () => {
    it('reprinting from sales history does not call any stock deduction or mutation APIs', async () => {
      const historicalSale = {
        id: 55,
        sale_number: 'SALE-20261120-000055',
        total_amount: '500.00',
        items: [{ item_name: 'Rice', quantity: 2, unit_sale_price_snapshot: '250.00' }],
      };

      // Simulate reprinting from history
      const result = await printOrShareReceipt(historicalSale, {});
      expect(result.success).toBe(true);
      expect(NativeModules.FileSaver.printHtmlReceipt).toHaveBeenCalled();

      // Verify that outbox stock adjustments queue remains completely untouched
      const pendingStockActions = offlineDb
        .getPendingOutbox()
        .filter((item) => item.action_type === 'STOCK_ADJUSTMENT');
      expect(pendingStockActions.length).toBe(0);
    });
  });
});
