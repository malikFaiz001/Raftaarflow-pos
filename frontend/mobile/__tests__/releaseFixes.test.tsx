import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { TextInput, TouchableOpacity, Text } from 'react-native';
import EditPricesModal from '../src/components/EditPricesModal';
import CustomItemModal from '../src/components/CustomItemModal';
import AnnouncementMarquee from '../src/components/AnnouncementMarquee';
import { generate58mmReceiptHtml, generate58mmReceiptText } from '../src/services/receiptService';
import { ThemeProvider } from '../src/theme/ThemeContext';

jest.mock('../src/services/api', () => ({
  formatMoney: (val: any) => `Rs. ${Number(val || 0).toLocaleString()}`,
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
      surface: '#FFFFFF',
      surfaceMuted: '#F1F5F9',
      surfaceSubtle: '#F8FAFC',
      input: '#F8FAFC',
    },
    isDark: false,
    mode: 'light',
  }),
  ThemeProvider: ({ children }: any) => children,
}));

describe('Release Fixes Verification Tests', () => {
  describe('Issue 1: EditPricesModal', () => {
    const mockCart = {
      '1': {
        item: { id: 1, name: 'Mineral Water 500ml', cost_price: 30, sale_price: 50 },
        qty: 2,
        finalPrice: 50,
        billDescription: '',
      },
    };

    it('renders cart item price input and saves updated price', () => {
      const onSaveMock = jest.fn();
      const onCloseMock = jest.fn();

      let renderer: ReactTestRenderer.ReactTestRenderer;
      act(() => {
        renderer = ReactTestRenderer.create(
          <ThemeProvider>
            <EditPricesModal
              visible={true}
              onClose={onCloseMock}
              cart={mockCart}
              onSave={onSaveMock}
            />
          </ThemeProvider>
        );
      });

      const inputs = renderer!.root.findAllByType(TextInput);
      expect(inputs.length).toBeGreaterThanOrEqual(1);

      // Change price input
      act(() => {
        inputs[0].props.onChangeText('55');
      });

      // Find Save Changes button
      const buttons = renderer!.root.findAllByType(TouchableOpacity);
      const saveBtn = buttons.find((b) => {
        const text = b.findAllByType(Text);
        return text.some((t) => typeof t.props.children === 'string' && t.props.children.includes('Save Cart Prices'));
      });

      expect(saveBtn).toBeDefined();
      act(() => {
        saveBtn!.props.onPress();
      });

      expect(onSaveMock).toHaveBeenCalledWith({
        '1': expect.objectContaining({
          finalPrice: 55,
        }),
      });
    });
  });

  describe('Issue 2: CustomItemModal', () => {
    it('validates fields and calls onAdd with correct custom item', () => {
      const onAddMock = jest.fn();
      const onCloseMock = jest.fn();

      let renderer: ReactTestRenderer.ReactTestRenderer;
      act(() => {
        renderer = ReactTestRenderer.create(
          <ThemeProvider>
            <CustomItemModal
              visible={true}
              onClose={onCloseMock}
              onAdd={onAddMock}
            />
          </ThemeProvider>
        );
      });

      const inputs = renderer!.root.findAllByType(TextInput);
      expect(inputs.length).toBe(2);

      const nameInput = inputs[0];
      const priceInput = inputs[1];

      act(() => {
        nameInput.props.onChangeText('Special Delivery Fee');
        priceInput.props.onChangeText('150');
      });

      const buttons = renderer!.root.findAllByType(TouchableOpacity);
      const addBtn = buttons.find((b) => {
        const text = b.findAllByType(Text);
        return text.some((t) => typeof t.props.children === 'string' && t.props.children.includes('Add to Cart'));
      });

      expect(addBtn).toBeDefined();
      act(() => {
        addBtn!.props.onPress();
      });

      expect(onAddMock).toHaveBeenCalledTimes(1);
      const addedItem = onAddMock.mock.calls[0][0];
      expect(addedItem.name).toBe('Special Delivery Fee');
      expect(addedItem.price).toBe(150);
    });
  });

  describe('Issue 3: AnnouncementMarquee', () => {
    it('uses accessibilityRole="header" and contains the 3 exact announcements', () => {
      let renderer: ReactTestRenderer.ReactTestRenderer;
      act(() => {
        renderer = ReactTestRenderer.create(
          <ThemeProvider>
            <AnnouncementMarquee />
          </ThemeProvider>
        );
      });

      const root = renderer!.root;
      const marqueeView = root.findByProps({ testID: 'announcement-marquee' });
      expect(marqueeView.props.accessibilityRole).toBe('header');

      const texts = root.findAllByType(Text).map((t) => t.props.children);
      expect(texts).toContain('Raftar Flow POS · Product by Bitneka Technologies');
      expect(texts).toContain('Customer Support & Inquiries: +923330200750');
      expect(texts).toContain('Fast Thermal Billing & Live Stock Sync');
    });
  });

  describe('Issue 4: Receipt 58mm HTML and Text Generation', () => {
    const sale = {
      sale_number: 'SALE-1001',
      created_at: '2026-11-23T12:00:00Z',
      items: [
        {
          item: { name: 'Item Alpha' },
          qty: 2,
          finalPrice: 100,
        },
      ],
      total_amount: 200,
      cash_received: 500,
      change_due: 300,
    };

    it('generates 58mm compliant HTML receipt with shop info and totals', () => {
      const html = generate58mmReceiptHtml(sale, {
        shop_name: 'Bitneka Mart',
        phone_number: '+923330200750',
      });

      expect(html).toContain('BITNEKA MART');
      expect(html).toContain('SALE-1001');
      expect(html).toContain('Item Alpha');
      expect(html).toContain('200.00');
      expect(html).toContain('58mm');
      expect(html).toContain('Product by Bitneka Technologies');
    });

    it('generates 58mm plain text fallback receipt', () => {
      const text = generate58mmReceiptText(sale, {
        shop_name: 'Bitneka Mart',
      });

      expect(text).toContain('BITNEKA MART');
      expect(text).toContain('SALE-1001');
      expect(text).toContain('Item Alpha');
      expect(text).toContain('TOTAL:');
      expect(text).toContain('200.00');
    });
  });
});
