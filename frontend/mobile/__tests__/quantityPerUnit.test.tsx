import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import {
  CONTENT_MEASUREMENT_UNITS,
  getContentUnitSymbol,
  formatSellingUnitWithContent,
  formatContentOnly,
} from '../src/utils/productMeasurement';
import VariantSelectionModal from '../src/components/VariantSelectionModal';
import { offlineDb } from '../src/services/offlineDb';
import CartStore from '../src/store/cartStore';

// Mock dependencies
jest.mock('react-native-toast-message', () => ({
  show: jest.fn(),
  hide: jest.fn(),
}));

jest.mock('../src/theme/ThemeContext', () => ({
  useTheme: () => ({
    colors: {
      primary: '#10A37F',
      background: '#FFFFFF',
      surface: '#FFFFFF',
      surfaceSubtle: '#F8FAFC',
      surfaceMuted: '#F1F5F9',
      border: '#E2E8F0',
      text: '#0F172A',
      textSecondary: '#64748B',
      textMuted: '#94A3B8',
      danger: '#EF4444',
      card: '#FFFFFF',
    },
    isDark: false,
  }),
}));

describe('Quantity per Unit & Product Content Measurement Tests', () => {
  describe('1. Measurement Formatting Utility', () => {
    it('correctly maps measurement units to their standard symbols', () => {
      expect(CONTENT_MEASUREMENT_UNITS.length).toBe(7);
      expect(getContentUnitSymbol('Litre')).toBe('L');
      expect(getContentUnitSymbol('litre')).toBe('L');
      expect(getContentUnitSymbol('Liter')).toBe('L');
      expect(getContentUnitSymbol('L')).toBe('L');
      expect(getContentUnitSymbol('Millilitre')).toBe('ml');
      expect(getContentUnitSymbol('ml')).toBe('ml');
      expect(getContentUnitSymbol('Kilogram')).toBe('kg');
      expect(getContentUnitSymbol('kg')).toBe('kg');
      expect(getContentUnitSymbol('Gram')).toBe('g');
      expect(getContentUnitSymbol('g')).toBe('g');
      expect(getContentUnitSymbol('Metre')).toBe('m');
      expect(getContentUnitSymbol('m')).toBe('m');
      expect(getContentUnitSymbol('Centimetre')).toBe('cm');
      expect(getContentUnitSymbol('cm')).toBe('cm');
      expect(getContentUnitSymbol('Piece')).toBe('pcs');
      expect(getContentUnitSymbol('pcs')).toBe('pcs');
    });

    it('formats Selling Unit with Content Quantity and Unit accurately', () => {
      // Olper's Milk: Bottle (1 L)
      expect(formatSellingUnitWithContent('Bottle', 1, 'Litre')).toBe('Bottle (1 L)');
      expect(formatSellingUnitWithContent('Bottle', '1', 'L')).toBe('Bottle (1 L)');

      // Sugar: Bag (1 kg)
      expect(formatSellingUnitWithContent('Bag', 1, 'Kilogram')).toBe('Bag (1 kg)');

      // Coca-Cola: Bottle (500 ml)
      expect(formatSellingUnitWithContent('Bottle', 500, 'Millilitre')).toBe('Bottle (500 ml)');

      // Surf Excel: Pack (500 g)
      expect(formatSellingUnitWithContent('Pack', 500, 'Gram')).toBe('Pack (500 g)');

      // Decimal values e.g. 1.5 L
      expect(formatSellingUnitWithContent('Bottle', 1.5, 'Litre')).toBe('Bottle (1.5 L)');
    });

    it('preserves clean selling unit when no measurement is configured', () => {
      expect(formatSellingUnitWithContent('Bottle', null, null)).toBe('Bottle');
      expect(formatSellingUnitWithContent('Piece', undefined, undefined)).toBe('Piece');
      expect(formatSellingUnitWithContent('Carton', '', '')).toBe('Carton');
      expect(formatSellingUnitWithContent('Box', 0, 'Gram')).toBe('Box');
    });

    it('formats content-only strings correctly', () => {
      expect(formatContentOnly(1, 'Litre')).toBe('1 L');
      expect(formatContentOnly(500, 'ml')).toBe('500 ml');
      expect(formatContentOnly(null, null)).toBe('');
    });
  });

  describe('2. Variant Display in VariantSelectionModal', () => {
    const multiVariantProduct = {
      id: 50,
      name: 'Coca-Cola',
      brand: 'Coca-Cola',
      unit: 'Bottle',
      has_variants: true,
      variants: [
        {
          id: 501,
          variant_name: '250 ml',
          content_quantity: 250,
          content_unit: 'Millilitre',
          unit: 'Bottle',
          cost_price: 50,
          sale_price: 65,
          stock: 48,
        },
        {
          id: 502,
          variant_name: '500 ml',
          content_quantity: 500,
          content_unit: 'Millilitre',
          unit: 'Bottle',
          cost_price: 90,
          sale_price: 110,
          stock: 24,
        },
        {
          id: 503,
          variant_name: '1.5 L',
          content_quantity: 1.5,
          content_unit: 'Litre',
          unit: 'Bottle',
          cost_price: 160,
          sale_price: 190,
          stock: 12,
        },
      ],
    };

    it('renders each variant with its individual measurement badge without forcing shared values', () => {
      let renderer: any;
      act(() => {
        renderer = ReactTestRenderer.create(
          <VariantSelectionModal
            visible={true}
            product={multiVariantProduct}
            onSelectVariant={jest.fn()}
            onClose={jest.fn()}
          />
        );
      });

      const root = renderer.root;
      const v1Row = root.findByProps({ testID: 'variant-row-501' });
      const v2Row = root.findByProps({ testID: 'variant-row-502' });
      const v3Row = root.findByProps({ testID: 'variant-row-503' });

      expect(v1Row).toBeTruthy();
      expect(v2Row).toBeTruthy();
      expect(v3Row).toBeTruthy();

      // Check text in badges
      const allTexts = root.findAllByType('Text').map((t: any) => t.props.children);
      const textJoined = JSON.stringify(allTexts);

      expect(textJoined).toContain('Bottle (250 ml)');
      expect(textJoined).toContain('Bottle (500 ml)');
      expect(textJoined).toContain('Bottle (1.5 L)');
    });
  });

  describe('3. Offline Storage & Catalog Search by Content Unit', () => {
    it('caches and searches products with content measurement information', async () => {
      const mockCatalog = [
        {
          id: 1,
          name: "Olper's Milk",
          brand: "Olper's",
          unit: 'Bottle',
          content_quantity: 1,
          content_unit: 'Litre',
          pack_quantity: 1,
          sale_price: 250,
          stock: 30,
          is_active: true,
        },
        {
          id: 2,
          name: 'Sugar',
          unit: 'Bag',
          content_quantity: 1,
          content_unit: 'Kilogram',
          pack_quantity: 1,
          sale_price: 150,
          stock: 25,
          is_active: true,
        },
      ];

      await offlineDb.cacheCatalog(mockCatalog, []);

      // Search by brand
      const olpers = offlineDb.searchProducts("Olper's");
      expect(olpers.length).toBe(1);
      expect(olpers[0].name).toBe("Olper's Milk");
      expect(olpers[0].content_quantity).toBe(1);
      expect(olpers[0].content_unit).toBe('Litre');

      // Search by content unit 'Litre'
      const litreItems = offlineDb.searchProducts('Litre');
      expect(litreItems.length).toBe(1);
      expect(litreItems[0].name).toBe("Olper's Milk");

      // Search by content unit 'Kilogram'
      const kgItems = offlineDb.searchProducts('Kilogram');
      expect(kgItems.length).toBe(1);
      expect(kgItems[0].name).toBe('Sugar');
    });
  });

  describe('4. Inventory Stock Integrity: Selling Units Not Converted to Content', () => {
    it('ensures cart and checkout count selling units (bottles) without silently multiplying by litres', () => {
      const milkItem = {
        id: 10,
        name: "Olper's Milk",
        unit: 'Bottle',
        content_quantity: 1,
        content_unit: 'Litre',
        cost_price: 220,
        sale_price: 250,
        stock: 30, // 30 bottles in stock
      };

      // Adding 2 bottles of Olper's Milk to cart
      const cart = {};
      const { nextCart } = CartStore.addItem(cart, milkItem, 2);

      expect(nextCart[10].qty).toBe(2); // exactly 2 selling units (bottles)
      expect(nextCart[10].finalPrice).toBe(250); // price per bottle

      const totals = CartStore.calculateTotals(nextCart);
      expect(totals.totalItems).toBe(2); // 2 bottles
      expect(totals.totalPrice).toBe(500); // 2 * 250 = 500 PKR
      expect(totals.totalProfit).toBe(60); // 2 * (250 - 220) = 60 PKR
    });
  });
});
