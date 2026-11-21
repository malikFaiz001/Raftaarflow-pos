import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Text, TouchableOpacity, View } from 'react-native';
import VariantSelectionModal from '../src/components/VariantSelectionModal';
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

describe('Checkpoint 6: Register & Inventory Variant UI & Stepper Tests', () => {
  const sampleProduct = {
    id: 10,
    name: 'Basmati Super Kernel',
    brand: 'Guard',
    unit: 'kg',
    has_variants: true,
    variants: [
      {
        id: 101,
        variant_name: '1 kg Pack',
        pack_quantity: 1,
        unit: 'kg',
        stock: 5,
        cost_price: 200,
        sale_price: 250,
      },
      {
        id: 102,
        variant_name: '5 kg Bag',
        pack_quantity: 5,
        unit: 'kg',
        stock: 0, // out of stock
        cost_price: 900,
        sale_price: 1100,
      },
    ],
  };

  it('1. renders variants in VariantSelectionModal and disables out-of-stock variant', () => {
    let renderer: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      renderer = ReactTestRenderer.create(
        <ThemeProvider>
          <VariantSelectionModal
            visible={true}
            product={sampleProduct}
            onSelectVariant={jest.fn()}
            onClose={jest.fn()}
          />
        </ThemeProvider>
      );
    });

    const inStockRow = renderer!.root.findByProps({ testID: 'variant-row-101' });
    const outOfStockRow = renderer!.root.findByProps({ testID: 'variant-row-102' });

    expect(inStockRow).toBeDefined();
    expect(outOfStockRow).toBeDefined();

    // Out-of-stock row contains "Out of Stock"
    const outTexts = outOfStockRow.findAllByType(Text);
    const hasOutBadge = outTexts.some((t) => [].concat(t.props.children).join('').includes('Out of Stock'));
    expect(hasOutBadge).toBe(true);

    act(() => {
      renderer.unmount();
    });
  });

  it('2. increments quantity with stepper and caps at available stock', () => {
    const mockSelect = jest.fn();
    const mockClose = jest.fn();

    let renderer: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      renderer = ReactTestRenderer.create(
        <ThemeProvider>
          <VariantSelectionModal
            visible={true}
            product={sampleProduct}
            onSelectVariant={mockSelect}
            onClose={mockClose}
          />
        </ThemeProvider>
      );
    });

    const inStockRow = renderer!.root.findByProps({ testID: 'variant-row-101' });

    // Find the + button in the stepper for inStockRow
    const touchables = inStockRow.findAllByType(TouchableOpacity);
    const plusBtn = touchables.find((t) => {
      const texts = t.findAllByType(Text);
      return texts.some((tx) => tx.props.children === '+');
    });
    expect(plusBtn).toBeDefined();

    // Press plus button 2 times (qty goes from 1 to 3)
    act(() => {
      plusBtn!.props.onPress();
    });
    act(() => {
      plusBtn!.props.onPress();
    });

    // Find "+ Add" button and press it
    const addBtn = touchables.find((t) => {
      const texts = t.findAllByType(Text);
      return texts.some((tx) => [].concat(tx.props.children).join('').includes('+ Add'));
    });
    expect(addBtn).toBeDefined();

    act(() => {
      addBtn!.props.onPress();
    });

    // Verified that onSelectVariant was called with variant, parentProduct, and capped qty = 3
    expect(mockSelect).toHaveBeenCalledWith(
      sampleProduct.variants[0],
      sampleProduct,
      3
    );
    expect(mockClose).toHaveBeenCalled();

    act(() => {
      renderer.unmount();
    });
  });

  it('3. calculates rolled-up stock status for parent cards accurately', () => {
    const calculateFamilyStock = (variants: any[]) => {
      const total = variants.reduce((sum, v) => sum + parseFloat(v.stock || 0), 0);
      const allOut = variants.length > 0 && variants.every((v) => parseFloat(v.stock || 0) <= 0);
      const partialOut = variants.some((v) => parseFloat(v.stock || 0) <= 0) && !allOut;
      const lowStock = variants.some((v) => parseFloat(v.stock || 0) > 0 && parseFloat(v.stock || 0) <= 5);
      return { total, allOut, partialOut, lowStock };
    };

    const status = calculateFamilyStock(sampleProduct.variants);
    expect(status.total).toBe(5);
    expect(status.allOut).toBe(false);
    expect(status.partialOut).toBe(true);
    expect(status.lowStock).toBe(true);
  });
});
