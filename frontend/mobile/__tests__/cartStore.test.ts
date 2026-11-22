import { CartStore } from '../src/store/cartStore';

describe('CartStore Unit Tests', () => {
  const sampleVariant1 = {
    id: 101,
    name: 'Basmati Rice — 5kg Bag',
    sale_price: '1200.00',
    cost_price: '1000.00',
    stock: 20,
    has_variants: false,
    parent_id: 100,
  };

  const sampleVariant2 = {
    id: 102,
    name: 'Basmati Rice — 10kg Bag',
    sale_price: '2300.00',
    cost_price: '1900.00',
    stock: 10,
    has_variants: false,
    parent_id: 100,
  };

  const parentProduct = {
    id: 100,
    name: 'Basmati Rice',
    sale_price: '0.00',
    cost_price: '0.00',
    stock: 0,
    has_variants: true,
    parent_id: null,
  };

  test('Parent product cannot be sold directly and is rejected from cart', () => {
    const initialCart = {};
    const { nextCart, error } = CartStore.addItem(initialCart, parentProduct, 1);
    expect(error).toContain('Parent product cannot be sold directly');
    expect(Object.keys(nextCart)).toHaveLength(0);
  });

  test('Adding same variant twice merges into a single line with incremented quantity', () => {
    let cart = {};

    // First add: qty 1
    const res1 = CartStore.addItem(cart, sampleVariant1, 1);
    expect(res1.error).toBeNull();
    cart = res1.nextCart;
    expect(Object.keys(cart)).toHaveLength(1);
    expect(cart[101].qty).toBe(1);

    // Second add of same variant: qty 1 -> merges into qty 2
    const res2 = CartStore.addItem(cart, sampleVariant1, 1);
    expect(res2.error).toBeNull();
    cart = res2.nextCart;
    expect(Object.keys(cart)).toHaveLength(1);
    expect(cart[101].qty).toBe(2);

    // Add different variant: creates second line
    const res3 = CartStore.addItem(cart, sampleVariant2, 1);
    expect(res3.error).toBeNull();
    cart = res3.nextCart;
    expect(Object.keys(cart)).toHaveLength(2);
    expect(cart[101].qty).toBe(2);
    expect(cart[102].qty).toBe(1);
  });

  test('Quantity is capped at available stock', () => {
    let cart = {};
    const limitedStockItem = { ...sampleVariant1, stock: 2 };
    const res1 = CartStore.addItem(cart, limitedStockItem, 2);
    expect(res1.error).toBeNull();
    cart = res1.nextCart;
    expect(cart[101].qty).toBe(2);

    // Exceeding stock fails
    const res2 = CartStore.addItem(cart, limitedStockItem, 1);
    expect(res2.error).toContain('Only 2 available in stock');
    expect(res2.nextCart[101].qty).toBe(2);
  });

  test('Decrementing item to zero removes line', () => {
    let cart = {};
    cart = CartStore.addItem(cart, sampleVariant1, 1).nextCart;
    expect(cart[101]).toBeDefined();

    cart = CartStore.addItem(cart, sampleVariant1, -1).nextCart;
    expect(cart[101]).toBeUndefined();
    expect(Object.keys(cart)).toHaveLength(0);
  });

  test('Cart validation on re-open updates prices and adjusts quantities to match latest catalog', () => {
    // Stored cart from previous session
    const staleCart = {
      101: {
        item: { ...sampleVariant1, sale_price: '1100.00' },
        qty: 15,
        finalPrice: 1100.0,
      },
      102: {
        item: { ...sampleVariant2 },
        qty: 5,
        finalPrice: 2300.0,
      },
    };

    // Latest catalog from server
    const latestCatalog = [
      {
        ...sampleVariant1,
        sale_price: '1350.00', // price increased
        stock: 8,              // stock decreased from 20 to 8 (less than cart qty 15)
        is_active: true,
      },
      {
        ...sampleVariant2,
        is_active: false,      // variant archived!
      },
    ];

    const { validatedCart, hasChanges, warnings, removedItems } =
      CartStore.validateCartAgainstCatalog(staleCart, latestCatalog);

    expect(hasChanges).toBe(true);
    // Variant 1 price updated to 1350 and qty reduced to stock 8
    expect(validatedCart[101]).toBeDefined();
    expect(validatedCart[101].finalPrice).toBe(1350.0);
    expect(validatedCart[101].qty).toBe(8);

    // Variant 2 removed because archived
    expect(validatedCart[102]).toBeUndefined();
    expect(removedItems).toHaveLength(1);
    expect(removedItems[0].item.id).toBe(102);
    expect(warnings.length).toBeGreaterThan(0);
  });

  test('Totals calculation aggregates items, revenue, and gross profit correctly', () => {
    const testCart = {
      101: {
        item: sampleVariant1, // cost 1000, price 1200 -> profit 200/ea
        qty: 3,
        finalPrice: 1200.0,
      },
      102: {
        item: sampleVariant2, // cost 1900, price 2300 -> profit 400/ea
        qty: 2,
        finalPrice: 2300.0,
      },
    };

    const totals = CartStore.calculateTotals(testCart);
    expect(totals.totalItems).toBe(5);
    expect(totals.totalPrice).toBe(3 * 1200 + 2 * 2300); // 3600 + 4600 = 8200
    expect(totals.totalProfit).toBe(3 * 200 + 2 * 400);   // 600 + 800 = 1400
  });

  test('Preserves manual cashier price overrides during catalog synchronization', () => {
    // Cashier added an item (original sale_price: 1200) and gave customer a discount (finalPrice: 1100)
    const cartWithOverride = {
      101: {
        item: sampleVariant1,
        qty: 2,
        originalPrice: 1200.0,
        finalPrice: 1100.0, // overridden price
      },
    };

    // Catalog has updated sale price to 1300
    const latestCatalog = [
      {
        ...sampleVariant1,
        sale_price: '1300.00',
        stock: 20,
        is_active: true,
      },
    ];

    const { validatedCart, hasChanges, warnings } =
      CartStore.validateCartAgainstCatalog(cartWithOverride, latestCatalog);

    expect(hasChanges).toBe(true);
    // Manual discount to 1100.0 MUST be preserved!
    expect(validatedCart[101].finalPrice).toBe(1100.0);
    // originalPrice updated to 1300 so future validations know the catalog state
    expect(validatedCart[101].originalPrice).toBe(1300.0);
    expect(warnings[0]).toContain('Catalog price for');
  });
});
