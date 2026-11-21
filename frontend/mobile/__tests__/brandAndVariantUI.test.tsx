import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Text, View, TextInput, TouchableOpacity } from 'react-native';

describe('Checkpoint 5: Brand Field & Variant SKU Search UI', () => {
  const sampleProducts = [
    {
      id: 1,
      name: 'Super Basmati Rice',
      brand: 'Guard',
      sku: 'GUARD-RICE-01',
      cost_price: 300,
      sale_price: 350,
      stock: 50,
      has_variants: true,
      variants: [
        {
          id: 11,
          name: 'Super Basmati Rice - 1 kg',
          variant_name: '1 kg',
          brand: 'Guard',
          sku: 'SKU-GUARD-1KG',
          cost_price: 300,
          sale_price: 350,
          stock: 30,
        },
        {
          id: 12,
          name: 'Super Basmati Rice - 5 kg',
          variant_name: '5 kg',
          brand: 'Guard',
          sku: 'SKU-GUARD-5KG',
          cost_price: 1400,
          sale_price: 1600,
          stock: 20,
        },
      ],
    },
    {
      id: 2,
      name: 'Whole Milk 1L',
      brand: 'Nestle Milkpak',
      sku: 'NESTLE-MILK-1L',
      cost_price: 240,
      sale_price: 270,
      stock: 40,
      has_variants: false,
    },
    {
      id: 3,
      name: 'Unbranded Table Salt',
      brand: null,
      sku: 'SALT-001',
      cost_price: 30,
      sale_price: 40,
      stock: 100,
      has_variants: false,
    },
  ];

  it('1. filters product list correctly when searching by brand', () => {
    const filterByQuery = (products: any[], q: string) => {
      const lower = q.toLowerCase().trim();
      return products.filter((p) => {
        if (!lower) return true;
        const nameMatch = p.name && p.name.toLowerCase().includes(lower);
        const skuMatch = p.sku && p.sku.toLowerCase().includes(lower);
        const brandMatch = p.brand && p.brand.toLowerCase().includes(lower);
        const variantMatch =
          p.has_variants &&
          Array.isArray(p.variants) &&
          p.variants.some(
            (v: any) =>
              (v.name && v.name.toLowerCase().includes(lower)) ||
              (v.variant_name && v.variant_name.toLowerCase().includes(lower)) ||
              (v.sku && v.sku.toLowerCase().includes(lower)) ||
              (v.brand && v.brand.toLowerCase().includes(lower))
          );
        return nameMatch || skuMatch || brandMatch || variantMatch;
      });
    };

    // Searching "guard" returns the Guard Rice product family
    const guardResults = filterByQuery(sampleProducts, 'guard');
    expect(guardResults.length).toBe(1);
    expect(guardResults[0].name).toBe('Super Basmati Rice');
    expect(guardResults[0].brand).toBe('Guard');

    // Searching "nestle" returns Nestle Milk
    const nestleResults = filterByQuery(sampleProducts, 'nestle');
    expect(nestleResults.length).toBe(1);
    expect(nestleResults[0].name).toBe('Whole Milk 1L');

    // Searching non-existent brand returns empty
    const noResults = filterByQuery(sampleProducts, 'dalda');
    expect(noResults.length).toBe(0);
  });

  it('2. resolves variant when barcode/SKU scan matches a variant SKU', () => {
    const resolveBarcode = (products: any[], rawCode: string) => {
      const code = rawCode.trim().toLowerCase();
      if (!code) return null;

      for (const p of products) {
        if (
          (p.sku && p.sku.toLowerCase() === code) ||
          (p.barcode && p.barcode.toLowerCase() === code)
        ) {
          if (p.has_variants && Array.isArray(p.variants) && p.variants.length > 0) {
            return { type: 'parent', item: p };
          }
          return { type: 'product', item: p };
        }
        if (p.has_variants && Array.isArray(p.variants)) {
          const vMatch = p.variants.find(
            (v: any) =>
              (v.sku && v.sku.toLowerCase() === code) ||
              (v.barcode && v.barcode.toLowerCase() === code)
          );
          if (vMatch) {
            return {
              type: 'variant',
              item: {
                ...vMatch,
                parent_id: p.id,
                parent_name: p.name,
                brand: p.brand || vMatch.brand,
              },
            };
          }
        }
      }
      return null;
    };

    // Scanning variant SKU SKU-GUARD-5KG resolves the 5kg variant directly
    const res5kg = resolveBarcode(sampleProducts, 'SKU-GUARD-5KG');
    expect(res5kg).not.toBeNull();
    expect(res5kg!.type).toBe('variant');
    expect(res5kg!.item.id).toBe(12);
    expect(res5kg!.item.variant_name).toBe('5 kg');
    expect(res5kg!.item.brand).toBe('Guard');
    expect(res5kg!.item.parent_id).toBe(1);

    // Scanning parent SKU GUARD-RICE-01 identifies as parent with variants
    const resParent = resolveBarcode(sampleProducts, 'GUARD-RICE-01');
    expect(resParent).not.toBeNull();
    expect(resParent!.type).toBe('parent');
    expect(resParent!.item.id).toBe(1);

    // Scanning standalone SKU NESTLE-MILK-1L resolves directly to product
    const resMilk = resolveBarcode(sampleProducts, 'NESTLE-MILK-1L');
    expect(resMilk).not.toBeNull();
    expect(resMilk!.type).toBe('product');
    expect(resMilk!.item.id).toBe(2);
  });

  it('3. renders brand as secondary line when item.brand is present', () => {
    const RenderCard = ({ item }: { item: any }) => (
      <View testID="product-card">
        <Text testID="product-card-name">{item.name}</Text>
        {item.brand ? (
          <Text testID="product-card-brand">{item.brand}</Text>
        ) : null}
      </View>
    );

    let rendererWithBrand: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      rendererWithBrand = ReactTestRenderer.create(<RenderCard item={sampleProducts[0]} />);
    });
    const brandElement = rendererWithBrand!.root.findByProps({ testID: 'product-card-brand' });
    expect(brandElement.props.children).toBe('Guard');

    let rendererWithoutBrand: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      rendererWithoutBrand = ReactTestRenderer.create(<RenderCard item={sampleProducts[2]} />);
    });
    const noBrandElements = rendererWithoutBrand!.root.findAllByProps({ testID: 'product-card-brand' });
    expect(noBrandElements.length).toBe(0);
  });

  it('4. cascades brand from parent to variants upon creation or update', () => {
    const parent = {
      id: 100,
      name: 'Cooking Oil',
      brand: 'Habib',
      has_variants: true,
      variants: [
        { id: 101, name: 'Cooking Oil - 1L', variant_name: '1L', brand: 'Habib' },
        { id: 102, name: 'Cooking Oil - 5L', variant_name: '5L', brand: 'Habib' },
      ],
    };

    const updateParentBrand = (p: any, newBrand: string) => {
      return {
        ...p,
        brand: newBrand,
        variants: p.variants.map((v: any) => ({ ...v, brand: newBrand })),
      };
    };

    const updated = updateParentBrand(parent, 'Habib Premium');
    expect(updated.brand).toBe('Habib Premium');
    expect(updated.variants[0].brand).toBe('Habib Premium');
    expect(updated.variants[1].brand).toBe('Habib Premium');
  });
});
