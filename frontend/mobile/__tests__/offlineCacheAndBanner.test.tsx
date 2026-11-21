import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Text } from 'react-native';
import { offlineDb, CATALOG_SCHEMA_VERSION } from '../src/services/offlineDb';
import AnnouncementBar from '../src/components/AnnouncementBar';
import { ThemeProvider } from '../src/theme/ThemeContext';
jest.mock('../src/theme/ThemeContext', () => ({
  useTheme: () => ({
    colors: {
      primary: '#10A37F',
      onPrimary: '#FFFFFF',
      text: '#0F172A',
      textSecondary: '#64748B',
      textMuted: '#94A3B8',
      card: '#FFFFFF',
      border: '#E2E8F0',
      surfaceSubtle: '#F8FAFC',
      surfaceMuted: '#F1F5F9',
    },
    isDark: false,
  }),
  ThemeProvider: ({ children }: any) => children,
}));

jest.mock('react-native-keychain', () => {
  const store: Record<string, string> = {};
  return {
    setGenericPassword: jest.fn(async (_username: string, password: string, options?: any) => {
      const service = options?.service || 'default';
      store[service] = password;
      return true;
    }),
    getGenericPassword: jest.fn(async (options?: any) => {
      const service = options?.service || 'default';
      if (store[service]) {
        return { password: store[service] };
      }
      return false;
    }),
    resetGenericPassword: jest.fn(async (options?: any) => {
      const service = options?.service || 'default';
      delete store[service];
      return true;
    }),
  };
});

describe('Checkpoint 7: Offline Cache Versioning, Idempotency & Banner Tests', () => {
  beforeEach(async () => {
    offlineDb.clearSession();
  });

  it('1. verifies CATALOG_SCHEMA_VERSION is 2 and caches with schema version', async () => {
    expect(CATALOG_SCHEMA_VERSION).toBe(2);

    const testProducts = [
      {
        id: 1,
        name: 'Test Basmati Rice',
        brand: 'Guard',
        sku: 'SKU-001',
        stock: 10,
        has_variants: true,
        variants: [
          { id: 101, variant_name: '1kg', sku: 'SKU-001-1KG', stock: 5, brand: 'Guard' },
        ],
      },
    ];

    await offlineDb.cacheCatalog(testProducts, [{ id: 1, name: 'Grains' }]);
    const cached = offlineDb.getCachedProducts();
    expect(cached.length).toBe(1);
    expect(cached[0].brand).toBe('Guard');
  });

  it('2. safely migrates legacy v1 unversioned catalog during initialize without crashing', async () => {
    const Keychain = require('react-native-keychain');
    const legacyPayload = JSON.stringify({
      // No version or version 1
      products: [
        { id: 2, name: 'Old Product Without Brand Or Variants' },
      ],
      categories: ['OldCat'],
    });

    Keychain.getGenericPassword.mockImplementationOnce(async (opts: any) => {
      if (opts?.service?.includes('catalog')) {
        return { password: legacyPayload };
      }
      return false;
    });

    const initResult = await offlineDb.initialize(99);
    expect(initResult).toBe(true);

    const products = offlineDb.getCachedProducts(false);
    expect(products.length).toBe(1);
    expect(products[0].name).toBe('Old Product Without Brand Or Variants');
    expect(products[0].brand).toBeNull();
    expect(products[0].has_variants).toBe(false);
    expect(Array.isArray(products[0].variants)).toBe(true);
  });

  it('3. searches offline cached catalog by brand and variant fields', async () => {
    const catalog = [
      {
        id: 10,
        name: 'Whole Milk',
        brand: 'Nestle',
        sku: 'NEST-01',
        is_active: true,
      },
      {
        id: 20,
        name: 'Super Rice',
        brand: 'Guard',
        sku: 'GUARD-01',
        has_variants: true,
        is_active: true,
        variants: [
          { id: 201, variant_name: '5 kg Family Pack', sku: 'GUARD-5KG', brand: 'Guard' },
        ],
      },
    ];

    await offlineDb.cacheCatalog(catalog, []);

    // Search by brand "nestle"
    const nestleSearch = offlineDb.searchProducts('nestle');
    expect(nestleSearch.length).toBe(1);
    expect(nestleSearch[0].id).toBe(10);

    // Search by variant name "Family Pack"
    const variantSearch = offlineDb.searchProducts('Family Pack');
    expect(variantSearch.length).toBe(1);
    expect(variantSearch[0].id).toBe(20);

    // Search by variant SKU "GUARD-5KG"
    const skuSearch = offlineDb.searchProducts('GUARD-5KG');
    expect(skuSearch.length).toBe(1);
    expect(skuSearch[0].id).toBe(20);
  });

  it('4. strictly evaluates identical idempotency key on queueItem and queueItem.payload in enqueueOutbox', async () => {
    const action = 'CHECKOUT';
    const payload = {
      total: 500,
      cashier_id: 1,
      items: [{ product_id: 10, quantity: 2 }],
    };

    const queued = await offlineDb.enqueueOutbox(action, payload);
    expect(queued).toBeDefined();
    expect(queued.idempotency_key).toBeDefined();
    expect(typeof queued.idempotency_key).toBe('string');
    expect(queued.idempotency_key.length).toBeGreaterThan(10);

    // CRITICAL: queueItem and payload must use the EXACT SAME key
    expect(queued.idempotency_key).toBe(queued.payload.idempotency_key);
  });

  it('5. renders "Raftaar Flow POS · PKR" in AnnouncementBar', () => {
    let renderer: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      renderer = ReactTestRenderer.create(
        <ThemeProvider>
          <AnnouncementBar />
        </ThemeProvider>
      );
    });

    const texts = renderer!.root.findAllByType(Text);
    const hasCorrectText = texts.some((t) => [].concat(t.props.children).join('').includes('Raftaar Flow POS · PKR'));
    expect(hasCorrectText).toBe(true);
  });
});
