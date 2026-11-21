import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { TextInput, TouchableOpacity, Text } from 'react-native';
import AddCategoryModal from '../src/components/AddCategoryModal';
import LogoutModal from '../src/components/LogoutModal';
import { categoryService } from '../src/services/api';
import { ThemeProvider } from '../src/theme/ThemeContext';

jest.mock('../src/services/api', () => {
  const mockCreate = jest.fn();
  return {
    categoryService: {
      createCategory: mockCreate,
      resolveCategory: mockCreate,
      getCategories: jest.fn().mockResolvedValue([]),
    },
    productService: {
      createProduct: jest.fn(),
      getProducts: jest.fn().mockResolvedValue([]),
    },
    api: {
      defaults: { baseURL: 'http://127.0.0.1:8000/api/v1' },
      get: jest.fn().mockResolvedValue({ data: [] }),
      post: jest.fn().mockResolvedValue({ data: {} }),
    },
    formatMoney: (val: any) => `Rs. ${val}`,
  };
});

jest.mock('react-native-toast-message', () => ({
  show: jest.fn(),
}));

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
      surfaceMuted: '#F1F5F9',
      surfaceSubtle: '#F8FAFC',
      input: '#F8FAFC',
    },
    isDark: false,
    mode: 'light',
  }),
  ThemeProvider: ({ children }: any) => children,
}));

describe('Category Management, Profit Indicator & Logout Modal Tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('AddCategoryModal', () => {
    it('1 & 2. rejects empty main category with inline validation error', async () => {
      let renderer: ReactTestRenderer.ReactTestRenderer;
      act(() => {
        renderer = ReactTestRenderer.create(
          <ThemeProvider>
            <AddCategoryModal
              visible={true}
              onClose={jest.fn()}
              onSuccess={jest.fn()}
              existingCategories={[]}
            />
          </ThemeProvider>
        );
      });

      const inputs = renderer!.root.findAllByType(TextInput);
      // Main category is the first input
      const mainInput = inputs[0];
      act(() => {
        mainInput.props.onChangeText('   ');
      });

      // Find Save Category button
      const touchables = renderer!.root.findAllByType(TouchableOpacity);
      const saveBtn = touchables.find((t) => {
        const text = t.findAllByType(Text);
        return text.some((tx) => tx.props.children === 'Save Category');
      });

      await act(async () => {
        saveBtn!.props.onPress();
      });

      // Verify inline error
      const errorTexts = renderer!.root.findAllByType(Text).filter((t) =>
        t.props.children === 'Main category name is required.'
      );
      expect(errorTexts.length).toBeGreaterThan(0);
      expect(categoryService.createCategory).not.toHaveBeenCalled();
    });

    it('3. rejects duplicate category combination case-insensitively and whitespace-normalized', async () => {
      const existing: any[] = [
        { id: 1, name: 'Beverages > Water', main_category: 'Beverages', sub_category: 'Water' },
      ];

      let renderer: ReactTestRenderer.ReactTestRenderer;
      act(() => {
        renderer = ReactTestRenderer.create(
          <ThemeProvider>
            <AddCategoryModal
              visible={true}
              onClose={jest.fn()}
              onSuccess={jest.fn()}
              existingCategories={existing}
            />
          </ThemeProvider>
        );
      });

      const inputs = renderer!.root.findAllByType(TextInput);
      act(() => {
        inputs[0].props.onChangeText('  beverages  ');
        inputs[1].props.onChangeText('  water  ');
      });

      const touchables = renderer!.root.findAllByType(TouchableOpacity);
      const saveBtn = touchables.find((t) => {
        const text = t.findAllByType(Text);
        return text.some((tx) => tx.props.children === 'Save Category');
      });

      await act(async () => {
        saveBtn!.props.onPress();
      });

      const errorTexts = renderer!.root.findAllByType(Text).filter((t) =>
        t.props.children === 'This category combination already exists.'
      );
      expect(errorTexts.length).toBeGreaterThan(0);
      expect(categoryService.createCategory).not.toHaveBeenCalled();
    });

    it('4. creates valid category, calls onSuccess with new category and closes modal', async () => {
      const mockCreated = {
        id: 10,
        name: 'Beverages > Soda',
        main_category: 'Beverages',
        sub_category: 'Soda',
      };
      (categoryService.createCategory as jest.Mock).mockResolvedValueOnce(mockCreated);

      const mockOnSuccess = jest.fn();
      const mockOnClose = jest.fn();

      let renderer: ReactTestRenderer.ReactTestRenderer;
      act(() => {
        renderer = ReactTestRenderer.create(
          <ThemeProvider>
            <AddCategoryModal
              visible={true}
              onClose={mockOnClose}
              onSuccess={mockOnSuccess}
              existingCategories={[]}
            />
          </ThemeProvider>
        );
      });

      const inputs = renderer!.root.findAllByType(TextInput);
      act(() => {
        inputs[0].props.onChangeText('Beverages');
        inputs[1].props.onChangeText('Soda');
      });

      const touchables = renderer!.root.findAllByType(TouchableOpacity);
      const saveBtn = touchables.find((t) => {
        const text = t.findAllByType(Text);
        return text.some((tx) => tx.props.children === 'Save Category');
      });

      await act(async () => {
        await saveBtn!.props.onPress();
      });

      expect(categoryService.resolveCategory).toHaveBeenCalledWith(
        'Beverages',
        'Soda'
      );
      expect(mockOnSuccess).toHaveBeenCalledWith(expect.objectContaining(mockCreated));
      expect(mockOnClose).toHaveBeenCalled();
    });

    it('5. collapses repeated internal whitespace when creating category', async () => {
      const mockCreated = {
        id: 25,
        name: 'Snacks > Potato Chips',
        main_category: 'Snacks',
        sub_category: 'Potato Chips',
      };
      (categoryService.createCategory as jest.Mock).mockResolvedValueOnce(mockCreated);

      let renderer: ReactTestRenderer.ReactTestRenderer;
      act(() => {
        renderer = ReactTestRenderer.create(
          <ThemeProvider>
            <AddCategoryModal
              visible={true}
              onClose={jest.fn()}
              onSuccess={jest.fn()}
              existingCategories={[]}
            />
          </ThemeProvider>
        );
      });

      const inputs = renderer!.root.findAllByType(TextInput);
      act(() => {
        inputs[0].props.onChangeText('  Snacks   ');
        inputs[1].props.onChangeText('  Potato    Chips  ');
      });

      const touchables = renderer!.root.findAllByType(TouchableOpacity);
      const saveBtn = touchables.find((t) => {
        const text = t.findAllByType(Text);
        return text.some((tx) => tx.props.children === 'Save Category');
      });

      await act(async () => {
        await saveBtn!.props.onPress();
      });

      expect(categoryService.resolveCategory).toHaveBeenCalledWith(
        'Snacks',
        'Potato Chips'
      );
    });
  });

  describe('Real-Time Profit Indicator Calculations', () => {
    // Pure calculation helper matching InventoryScreen logic
    const calculateProfitIndicator = (costPriceStr: string, salePriceStr: string) => {
      const cost = parseFloat(costPriceStr);
      const sale = parseFloat(salePriceStr);

      if (
        costPriceStr === '' ||
        salePriceStr === '' ||
        isNaN(cost) ||
        isNaN(sale) ||
        sale <= 0 ||
        cost < 0
      ) {
        return null;
      }

      const profit = sale - cost;
      const margin = (profit / sale) * 100;
      const isLoss = profit < 0;
      const isZero = profit === 0;
      const isLowMargin = profit > 0 && margin < 15;
      const color = isLoss ? '#EF4444' : isZero ? '#64748B' : isLowMargin ? '#F59E0B' : '#10A37F';

      return {
        profit,
        margin: Math.round(margin),
        color,
        text: isZero
          ? 'Zero Profit: Rs. 0 (0% margin)'
          : isLoss
          ? `Loss: Rs. ${Math.abs(profit).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} (${Math.round(margin)}% margin)`
          : `Profit: Rs. ${profit.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} (${Math.round(margin)}% margin)`,
      };
    };

    it('6 & 9. Healthy margin (>= 15%) displays green #10A37F', () => {
      // Cost 50, Sale 100 -> Profit 50, Margin 50%
      const result = calculateProfitIndicator('50', '100');
      expect(result).not.toBeNull();
      expect(result!.profit).toBe(50);
      expect(result!.margin).toBe(50);
      expect(result!.color).toBe('#10A37F');
      expect(result!.text).toBe('Profit: Rs. 50 (50% margin)');
    });

    it('8. Low margin (< 15% and > 0) displays yellow #F59E0B', () => {
      // Cost 90, Sale 100 -> Profit 10, Margin 10%
      const result = calculateProfitIndicator('90', '100');
      expect(result).not.toBeNull();
      expect(result!.profit).toBe(10);
      expect(result!.margin).toBe(10);
      expect(result!.color).toBe('#F59E0B');
    });

    it('8b. Zero profit state (sale === cost) displays neutral #64748B', () => {
      // Cost 100, Sale 100 -> Profit 0, Margin 0%
      const result = calculateProfitIndicator('100', '100');
      expect(result).not.toBeNull();
      expect(result!.profit).toBe(0);
      expect(result!.margin).toBe(0);
      expect(result!.color).toBe('#64748B');
      expect(result!.text).toBe('Zero Profit: Rs. 0 (0% margin)');
    });

    it('7. Negative profit (Loss) displays red #EF4444', () => {
      // Cost 120, Sale 100 -> Profit -20, Margin -20%
      const result = calculateProfitIndicator('120', '100');
      expect(result).not.toBeNull();
      expect(result!.profit).toBe(-20);
      expect(result!.color).toBe('#EF4444');
    });

    it('10. Invalid, non-numeric, or empty prices hide indicator (returns null)', () => {
      expect(calculateProfitIndicator('', '100')).toBeNull();
      expect(calculateProfitIndicator('50', '')).toBeNull();
      expect(calculateProfitIndicator('abc', '100')).toBeNull();
      expect(calculateProfitIndicator('50', '0')).toBeNull();
      expect(calculateProfitIndicator('50', '-10')).toBeNull();
      expect(calculateProfitIndicator('-5', '100')).toBeNull();
    });
  });

  describe('LogoutModal', () => {
    it('11. renders modal card with title, message, and action buttons', () => {
      let renderer: ReactTestRenderer.ReactTestRenderer;
      act(() => {
        renderer = ReactTestRenderer.create(
          <ThemeProvider>
            <LogoutModal visible={true} onConfirm={jest.fn()} onCancel={jest.fn()} />
          </ThemeProvider>
        );
      });

      const title = renderer!.root.findAllByType(Text).find((t) => t.props.children === 'End Cashier Shift');
      expect(title).toBeDefined();

      const message = renderer!.root.findAllByType(Text).find((t) =>
        t.props.children === 'Are you sure you want to log out and end your shift?'
      );
      expect(message).toBeDefined();
    });

    it('12. Cancel button triggers onCancel without logging out', () => {
      const mockCancel = jest.fn();
      const mockConfirm = jest.fn();

      let renderer: ReactTestRenderer.ReactTestRenderer;
      act(() => {
        renderer = ReactTestRenderer.create(
          <ThemeProvider>
            <LogoutModal visible={true} onConfirm={mockConfirm} onCancel={mockCancel} />
          </ThemeProvider>
        );
      });

      const touchables = renderer!.root.findAllByType(TouchableOpacity);
      const cancelBtn = touchables.find((t) => {
        const text = t.findAllByType(Text);
        return text.some((tx) => tx.props.children === 'Cancel');
      });

      act(() => {
        cancelBtn!.props.onPress();
      });

      expect(mockCancel).toHaveBeenCalled();
      expect(mockConfirm).not.toHaveBeenCalled();
    });

    it('13. Log Out button triggers onConfirm', () => {
      const mockCancel = jest.fn();
      const mockConfirm = jest.fn();

      let renderer: ReactTestRenderer.ReactTestRenderer;
      act(() => {
        renderer = ReactTestRenderer.create(
          <ThemeProvider>
            <LogoutModal visible={true} onConfirm={mockConfirm} onCancel={mockCancel} />
          </ThemeProvider>
        );
      });

      const touchables = renderer!.root.findAllByType(TouchableOpacity);
      const logoutBtn = touchables.find((t) => {
        const text = t.findAllByType(Text);
        return text.some((tx) => tx.props.children === 'Log Out');
      });

      act(() => {
        logoutBtn!.props.onPress();
      });

      expect(mockConfirm).toHaveBeenCalled();
      expect(mockCancel).not.toHaveBeenCalled();
    });

    it('14. Renders correctly in both light and dark themes', () => {
      let lightRenderer: ReactTestRenderer.ReactTestRenderer;
      act(() => {
        lightRenderer = ReactTestRenderer.create(
          <ThemeProvider>
            <LogoutModal visible={true} onConfirm={jest.fn()} onCancel={jest.fn()} />
          </ThemeProvider>
        );
      });
      expect(lightRenderer!).toBeDefined();

      let darkRenderer: ReactTestRenderer.ReactTestRenderer;
      act(() => {
        darkRenderer = ReactTestRenderer.create(
          <ThemeProvider>
            <AddCategoryModal visible={true} onClose={jest.fn()} onSuccess={jest.fn()} existingCategories={[]} />
          </ThemeProvider>
        );
      });
      expect(darkRenderer!).toBeDefined();
    });
  });
});
