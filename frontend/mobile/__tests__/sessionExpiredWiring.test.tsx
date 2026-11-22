import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Text, TouchableOpacity } from 'react-native';
import SessionExpiredSheet from '../src/components/states/SessionExpiredSheet';
import CategoriesScreen from '../src/screens/CategoriesScreen';
import InventoryScreen from '../src/screens/InventoryScreen';
import SalesHistoryScreen from '../src/screens/SalesHistoryScreen';
import AnalysisScreen from '../src/screens/AnalysisScreen';

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: jest.fn((cb) => {
    // don't execute or execute safely
  }),
  useNavigation: () => ({
    navigate: jest.fn(),
    addListener: jest.fn(() => () => {}),
  }),
}));

jest.mock('../src/services/api', () => ({
  authService: {
    login: jest.fn().mockResolvedValue({ access_token: 'new_token', cashier: { name: 'Ali' } }),
    getMe: jest.fn().mockResolvedValue({ id: 1, name: 'Ali', role: 'admin' }),
  },
  categoryService: {
    getCategories: jest.fn().mockResolvedValue([]),
    createCategory: jest.fn().mockResolvedValue({ id: 1 }),
    updateCategory: jest.fn().mockResolvedValue({ id: 1 }),
    archiveCategory: jest.fn().mockResolvedValue({}),
    restoreCategory: jest.fn().mockResolvedValue({}),
  },
  productService: {
    getProducts: jest.fn().mockResolvedValue([]),
    archiveProduct: jest.fn().mockResolvedValue({}),
    restoreProduct: jest.fn().mockResolvedValue({}),
    adjustStock: jest.fn().mockResolvedValue({}),
  },
  salesService: {
    getSales: jest.fn().mockResolvedValue([]),
  },
  analyticsService: {
    getSummary: jest.fn().mockResolvedValue({ total_sales: 0 }),
    getDailyTrend: jest.fn().mockResolvedValue([]),
  },
  formatMoney: (v: any) => `PKR ${parseFloat(v || 0).toFixed(2)}`,
  mapApiError: (err: any) => ({ userMessage: err?.message || 'Error occurred' }),
}));

jest.mock('../src/theme/ThemeContext', () => ({
  useTheme: () => ({
    colors: {
      primary: '#10A37F',
      onPrimary: '#FFFFFF',
      surface: '#FFFFFF',
      surfaceSubtle: '#F8FAFC',
      text: '#0F172A',
      textSecondary: '#64748B',
      textMuted: '#94A3B8',
      card: '#FFFFFF',
      border: '#E2E8F0',
      error: '#EF4444',
      onError: '#FFFFFF',
    },
    isDark: false,
  }),
}));

jest.mock('react-native-keychain', () => ({
  setGenericPassword: jest.fn().mockResolvedValue(true),
  getGenericPassword: jest.fn().mockResolvedValue(false),
  resetGenericPassword: jest.fn().mockResolvedValue(true),
}));

describe('SessionExpiredSheet Wiring Verification (A5)', () => {
  it('renders SessionExpiredSheet correctly when visible', () => {
    let tree: any;
    act(() => {
      tree = ReactTestRenderer.create(
        <SessionExpiredSheet
          visible={true}
          onReauthenticated={jest.fn()}
          onDismiss={jest.fn()}
        />
      );
    });

    const root = tree.root;
    expect(root.findAllByType(SessionExpiredSheet).length).toBe(1);
    const texts = root.findAllByType(Text).map((t: any) => t.props.children);
    expect(texts.some((txt: any) => String(txt).includes('Session Expired'))).toBe(true);
  });

  it('verifies CategoriesScreen integrates SessionExpiredSheet', () => {
    let tree: any;
    act(() => {
      tree = ReactTestRenderer.create(<CategoriesScreen navigation={{ navigate: jest.fn() }} />);
    });
    const root = tree.root;
    expect(root.findAllByType(SessionExpiredSheet).length).toBe(1);
  });

  it('verifies InventoryScreen integrates SessionExpiredSheet', () => {
    let tree: any;
    act(() => {
      tree = ReactTestRenderer.create(<InventoryScreen navigation={{ navigate: jest.fn(), addListener: jest.fn(() => () => {}) }} />);
    });
    const root = tree.root;
    expect(root.findAllByType(SessionExpiredSheet).length).toBe(1);
  });

  it('verifies SalesHistoryScreen integrates SessionExpiredSheet', () => {
    let tree: any;
    act(() => {
      tree = ReactTestRenderer.create(<SalesHistoryScreen navigation={{ navigate: jest.fn(), addListener: jest.fn(() => () => {}) }} />);
    });
    const root = tree.root;
    expect(root.findAllByType(SessionExpiredSheet).length).toBe(1);
  });

  it('verifies AnalysisScreen integrates SessionExpiredSheet', () => {
    let tree: any;
    act(() => {
      tree = ReactTestRenderer.create(<AnalysisScreen navigation={{ navigate: jest.fn() }} />);
    });
    const root = tree.root;
    expect(root.findAllByType(SessionExpiredSheet).length).toBe(1);
  });
});
