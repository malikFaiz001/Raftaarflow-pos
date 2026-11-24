import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Text, TextInput, TouchableOpacity } from 'react-native';
import AnnouncementMarquee from '../src/components/AnnouncementMarquee';
import { CashDrawerModal } from '../src/components/CashDrawerModal';
import { ThemeProvider } from '../src/theme/ThemeContext';
import { cashSessionService } from '../src/services/api';

jest.mock('../src/theme/ThemeContext', () => ({
  useTheme: () => ({
    colors: {
      background: '#FFFFFF',
      surface: '#FFFFFF',
      card: '#FFFFFF',
      text: '#0F172A',
      border: '#E2E8F0',
      primary: '#10A37F',
      onPrimary: '#FFFFFF',
    },
    isDark: false,
  }),
  ThemeProvider: ({ children }: any) => children,
}));

jest.mock('../src/services/api', () => ({
  cashSessionService: {
    getCurrentSession: jest.fn(),
    openSession: jest.fn(),
    recordMovement: jest.fn(),
    closeSession: jest.fn(),
  },
  formatMoney: (val: any) => `Rs. ${Number(val || 0).toFixed(2)}`,
}));

describe('AnnouncementMarquee & Cash Drawer Live Math Tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('1. AnnouncementMarquee Component', () => {
    it('renders marquee with announcement items and separator dots', () => {
      let renderer: ReactTestRenderer.ReactTestRenderer;
      act(() => {
        renderer = ReactTestRenderer.create(
          <ThemeProvider>
            <AnnouncementMarquee />
          </ThemeProvider>
        );
      });

      const marquee = renderer!.root.findByProps({ testID: 'announcement-marquee' });
      expect(marquee).toBeDefined();
      expect(marquee.props.accessibilityRole).toBe('header');
      expect(marquee.props.accessibilityRole).not.toBe('banner');

      const allTexts = renderer!.root.findAllByType(Text);
      const combined = allTexts.map((t) => [].concat(t.props.children).join('')).join(' ');

      expect(combined).toContain('Raftar Flow POS · Product by Bitneka Technologies');
      expect(combined).toContain('Customer Support & Inquiries: +923330200750');
      expect(combined).toContain('Fast Thermal Billing & Live Stock Sync');
      expect(combined).toContain('•');

      act(() => {
        renderer.unmount();
      });
    });

    it('renders custom announcement items smoothly', () => {
      const customItems = [
        { icon: '📢', text: 'Special Ramadan Offer: 10% Flat Discount' },
        { icon: '🌙', text: 'Extended Night Shift Active' },
      ];

      let renderer: ReactTestRenderer.ReactTestRenderer;
      act(() => {
        renderer = ReactTestRenderer.create(
          <ThemeProvider>
            <AnnouncementMarquee items={customItems} />
          </ThemeProvider>
        );
      });

      const allTexts = renderer!.root.findAllByType(Text);
      const combined = allTexts.map((t) => [].concat(t.props.children).join('')).join(' ');

      expect(combined).toContain('Special Ramadan Offer');
      expect(combined).toContain('Extended Night Shift Active');

      act(() => {
        renderer.unmount();
      });
    });

    it('enforces React Native compliant accessibilityRole and prohibits invalid banner role', () => {
      let renderer: ReactTestRenderer.ReactTestRenderer;
      act(() => {
        renderer = ReactTestRenderer.create(
          <ThemeProvider>
            <AnnouncementMarquee />
          </ThemeProvider>
        );
      });

      const marquee = renderer!.root.findByProps({ testID: 'announcement-marquee' });
      const validRoles = [
        'none', 'button', 'togglebutton', 'link', 'search', 'image', 'keyboardkey',
        'text', 'adjustable', 'imagebutton', 'header', 'summary', 'alert', 'checkbox',
        'combobox', 'menu', 'menubar', 'menuitem', 'progressbar', 'radio', 'radiogroup',
        'scrollbar', 'spinbutton', 'switch', 'tab', 'tabbar', 'tablist', 'timer',
        'list', 'toolbar',
      ];
      expect(validRoles).toContain(marquee.props.accessibilityRole);
      expect(marquee.props.accessibilityRole).not.toBe('banner');

      act(() => {
        renderer.unmount();
      });
    });
  });

  describe('2. Cash Drawer Math & Live Calculations', () => {
    it('accurately computes Expected Drawer Cash from Opening Float = 50000.00 even if backend returns expected_cash: 0', async () => {
      const mockSession = {
        id: 1,
        shop_id: 1,
        cashier_id: 1,
        session_number: 'CS-0001-TEST',
        status: 'open',
        opening_float: '50000.00',
        cash_sales_total: '0.00',
        pay_in_total: '0.00',
        pay_out_total: '0.00',
        expected_cash: '0.00', // Stale or zero from backend
      };

      (cashSessionService.getCurrentSession as jest.Mock).mockResolvedValue(mockSession);

      let renderer: ReactTestRenderer.ReactTestRenderer;
      await act(async () => {
        renderer = ReactTestRenderer.create(
          <ThemeProvider>
            <CashDrawerModal visible={true} onClose={jest.fn()} />
          </ThemeProvider>
        );
      });

      // Find Expected Drawer Cash text
      const allTexts = renderer!.root.findAllByType(Text);
      const hasExpectedCash50k = allTexts.some((t) =>
        [].concat(t.props.children).join('').includes('PKR 50,000.00')
      );
      expect(hasExpectedCash50k).toBe(true);

      act(() => {
        renderer.unmount();
      });
    });

    it('accurately reflects live formula: Opening Float + Cash Sales + Pay In - Pay Out', async () => {
      const mockSessionWithMovements = {
        id: 1,
        shop_id: 1,
        cashier_id: 1,
        session_number: 'CS-0001-TEST',
        status: 'open',
        opening_float: '50000.00',
        cash_sales_total: '12500.00',
        pay_in_total: '2000.00',
        pay_out_total: '1500.00',
        // Formula: 50,000 + 12,500 + 2,000 - 1,500 = 63,000.00
      };

      (cashSessionService.getCurrentSession as jest.Mock).mockResolvedValue(mockSessionWithMovements);

      let renderer: ReactTestRenderer.ReactTestRenderer;
      await act(async () => {
        renderer = ReactTestRenderer.create(
          <ThemeProvider>
            <CashDrawerModal visible={true} onClose={jest.fn()} />
          </ThemeProvider>
        );
      });

      const allTexts = renderer!.root.findAllByType(Text);
      const has63k = allTexts.some((t) =>
        [].concat(t.props.children).join('').includes('PKR 63,000.00')
      );
      expect(has63k).toBe(true);

      act(() => {
        renderer.unmount();
      });
    });

    it('shows live variance in Close Drawer tab as cashier types counted cash', async () => {
      const mockSession = {
        id: 1,
        shop_id: 1,
        cashier_id: 1,
        session_number: 'CS-0001-TEST',
        status: 'open',
        opening_float: '50000.00',
        cash_sales_total: '0.00',
        pay_in_total: '0.00',
        pay_out_total: '0.00',
      };

      (cashSessionService.getCurrentSession as jest.Mock).mockResolvedValue(mockSession);

      let renderer: ReactTestRenderer.ReactTestRenderer;
      await act(async () => {
        renderer = ReactTestRenderer.create(
          <ThemeProvider>
            <CashDrawerModal visible={true} onClose={jest.fn()} />
          </ThemeProvider>
        );
      });

      // Switch to Close Drawer tab
      const touchables = renderer!.root.findAllByType(TouchableOpacity);
      const closeTab = touchables.find((t) => {
        const txts = t.findAllByType(Text);
        return txts.some((tx) => [].concat(tx.props.children).join('').includes('Close Drawer'));
      });
      expect(closeTab).toBeDefined();

      await act(async () => {
        closeTab!.props.onPress();
      });

      // Find closing count text input
      const textInputs = renderer!.root.findAllByType(TextInput);
      const countInput = textInputs.find((ti) => ti.props.placeholder?.includes('15450.00'));
      expect(countInput).toBeDefined();

      // Case A: Cashier enters 50000 (Balanced)
      act(() => {
        countInput!.props.onChangeText('50000');
      });

      let texts = renderer!.root.findAllByType(Text);
      let hasBalanced = texts.some((t) =>
        [].concat(t.props.children).join('').includes('Balanced ✓')
      );
      expect(hasBalanced).toBe(true);

      // Case B: Cashier enters 49500 (Shortage of 500)
      act(() => {
        countInput!.props.onChangeText('49500');
      });

      texts = renderer!.root.findAllByType(Text);
      let hasShort = texts.some((t) =>
        [].concat(t.props.children).join('').includes('Short')
      );
      expect(hasShort).toBe(true);

      // Case C: Cashier enters 50200 (Overage of 200)
      act(() => {
        countInput!.props.onChangeText('50200');
      });

      texts = renderer!.root.findAllByType(Text);
      let hasOver = texts.some((t) =>
        [].concat(t.props.children).join('').includes('Overage')
      );
      expect(hasOver).toBe(true);

      act(() => {
        renderer.unmount();
      });
    });
  });
});
