import { generate58mmReceiptHtml, generate58mmReceiptText } from '../src/services/receiptService';

describe('Receipt Service Security & Sanitization', () => {
  it('escapes HTML special characters in product names and descriptions to prevent HTML injection', () => {
    const maliciousSale = {
      sale_number: 'SALE-101<script>alert(1)</script>',
      items: [
        {
          item_name: 'Coffee <img src="x" onerror="alert(1)">',
          variant_name_snapshot: '<b>Bold</b>',
          bill_description: '<a href="evil.com">Click</a>',
          qty: 1,
          finalPrice: 100,
          line_total: 100,
        },
      ],
      total_amount: 100,
      cash_received: 100,
      change_due: 0,
    };

    const maliciousShop = {
      shop_name: 'Malicious <script>alert("shop")</script>',
      shop_address: 'Address & <tag>',
      phone_number: '1234567890',
      tax_info: 'Tax "Info" <val>',
      logo_url: 'javascript:alert(1)',
    };

    const html = generate58mmReceiptHtml(maliciousSale, maliciousShop);

    // Verify unescaped tags are NOT present
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).not.toContain('<img src="x" onerror="alert(1)">');
    expect(html).not.toContain('<b>Bold</b>');
    expect(html).not.toContain('<a href="evil.com">');
    expect(html).not.toContain('<script>alert("shop")</script>');
    expect(html).not.toContain('javascript:alert(1)');

    // Verify escaped equivalents exist
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&lt;img');
    expect(html).toContain('&lt;b&gt;Bold&lt;/b&gt;');
  });

  it('does not contain hardcoded personal phone numbers when shop settings are empty', () => {
    const sale = {
      sale_number: 'SALE-102',
      items: [],
      total_amount: 0,
    };

    const html = generate58mmReceiptHtml(sale, {});
    const text = generate58mmReceiptText(sale, {});

    expect(html).not.toContain('333 0200750');
    expect(html).not.toContain('3330200750');
    expect(text).not.toContain('333 0200750');
    expect(text).not.toContain('3330200750');
  });
});
