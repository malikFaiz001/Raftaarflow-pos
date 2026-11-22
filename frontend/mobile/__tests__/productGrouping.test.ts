import { groupProductFamilies } from '../src/utils/productGrouping';

describe('groupProductFamilies', () => {
  it('returns empty array when given empty input or null', () => {
    expect(groupProductFamilies([])).toEqual([]);
    expect(groupProductFamilies(null as any)).toEqual([]);
    expect(groupProductFamilies(undefined as any)).toEqual([]);
  });

  it('keeps standalone products untouched', () => {
    const products = [
      { id: 1, name: 'Apple', sale_price: 100, has_variants: false, parent_id: null },
      { id: 2, name: 'Banana', sale_price: 60, has_variants: false, parent_id: null },
    ];
    const grouped = groupProductFamilies(products);
    expect(grouped).toHaveLength(2);
    expect(grouped[0].id).toBe(1);
    expect(grouped[1].id).toBe(2);
  });

  it('groups raw variant items under their parent family card', () => {
    const products = [
      { id: 10, name: 'Basmati Rice', has_variants: true, parent_id: null, variants: [] },
      { id: 101, name: 'Basmati Rice 1kg', parent_id: 10, sale_price: 300 },
      { id: 102, name: 'Basmati Rice 5kg', parent_id: 10, sale_price: 1400 },
      { id: 20, name: 'Cooking Oil', has_variants: false, parent_id: null },
    ];
    const grouped = groupProductFamilies(products);

    // Should only have 2 cards: Basmati Rice (family) and Cooking Oil (standalone)
    expect(grouped).toHaveLength(2);
    expect(grouped[0].id).toBe(10);
    expect(grouped[0].variants).toHaveLength(2);
    expect(grouped[0].variants[0].id).toBe(101);
    expect(grouped[0].variants[1].id).toBe(102);
    expect(grouped[1].id).toBe(20);
  });

  it('merges existing parent.variants with any flat variant items without duplication', () => {
    const products = [
      {
        id: 10,
        name: 'Whole Milk',
        has_variants: true,
        parent_id: null,
        variants: [{ id: 101, name: 'Whole Milk 500ml', parent_id: 10, sale_price: 120 }],
      },
      { id: 101, name: 'Whole Milk 500ml', parent_id: 10, sale_price: 120 },
      { id: 102, name: 'Whole Milk 1000ml', parent_id: 10, sale_price: 230 },
    ];
    const grouped = groupProductFamilies(products);
    expect(grouped).toHaveLength(1);
    expect(grouped[0].id).toBe(10);
    expect(grouped[0].variants).toHaveLength(2);
    expect(grouped[0].variants.map((v: any) => v.id)).toEqual([101, 102]);
  });

  it('preserves orphan variants whose parent is missing from the list', () => {
    const products = [
      { id: 999, name: 'Orphan Variant 1kg', parent_id: 50, sale_price: 500 },
      { id: 1, name: 'Normal Item', has_variants: false, parent_id: null },
    ];
    const grouped = groupProductFamilies(products);
    expect(grouped).toHaveLength(2);
    expect(grouped.some((p: any) => p.id === 999)).toBe(true);
    expect(grouped.some((p: any) => p.id === 1)).toBe(true);
  });
});
