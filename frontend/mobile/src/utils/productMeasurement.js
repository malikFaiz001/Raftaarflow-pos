/**
 * productMeasurement.js
 * Helpers for Selling Unit and Content Measurement formatting.
 *
 * Implements Quantity per Unit logic:
 * - Selling Unit: How the product is sold (Bottle, Pack, Bag, Carton, Box, Piece).
 * - Content Quantity: Numeric measurement of contents inside one selling unit (1, 500, 250).
 * - Content Measurement Unit: Standard physical unit (Litre, Millilitre, Kilogram, Gram, etc.).
 *
 * Formats:
 * - Olper's Milk: Bottle (1 L)
 * - Sugar: Bag (1 kg)
 * - Coca-Cola: Bottle (500 ml)
 */

export const CONTENT_MEASUREMENT_UNITS = [
  { label: 'Litre (L)', value: 'Litre', symbol: 'L' },
  { label: 'Millilitre (ml)', value: 'Millilitre', symbol: 'ml' },
  { label: 'Kilogram (kg)', value: 'Kilogram', symbol: 'kg' },
  { label: 'Gram (g)', value: 'Gram', symbol: 'g' },
  { label: 'Metre (m)', value: 'Metre', symbol: 'm' },
  { label: 'Centimetre (cm)', value: 'Centimetre', symbol: 'cm' },
  { label: 'Piece (pcs)', value: 'Piece', symbol: 'pcs' },
];

export function getContentUnitSymbol(unit) {
  if (!unit) return '';
  const u = String(unit).toLowerCase().trim();
  if (u === 'litre' || u === 'liter' || u === 'l' || u === 'ltr') return 'L';
  if (u === 'millilitre' || u === 'milliliter' || u === 'ml') return 'ml';
  if (u === 'kilogram' || u === 'kg') return 'kg';
  if (u === 'gram' || u === 'g' || u === 'gm') return 'g';
  if (u === 'metre' || u === 'meter' || u === 'm') return 'm';
  if (u === 'centimetre' || u === 'centimeter' || u === 'cm') return 'cm';
  if (u === 'piece' || u === 'pieces' || u === 'pcs' || u === 'pc') return 'pcs';
  return unit;
}

export function formatSellingUnitWithContent(sellingUnit, contentQuantity, contentUnit) {
  const baseUnit = sellingUnit || 'Piece';
  const qty = contentQuantity !== undefined && contentQuantity !== null && contentQuantity !== ''
    ? Number(contentQuantity)
    : null;
  if (qty && qty > 0 && contentUnit) {
    const sym = getContentUnitSymbol(contentUnit);
    const formattedQty = qty % 1 === 0 ? qty : qty.toString();
    return `${baseUnit} (${formattedQty} ${sym})`;
  }
  return baseUnit;
}

export function formatContentOnly(contentQuantity, contentUnit) {
  const qty = contentQuantity !== undefined && contentQuantity !== null && contentQuantity !== ''
    ? Number(contentQuantity)
    : null;
  if (qty && qty > 0 && contentUnit) {
    const sym = getContentUnitSymbol(contentUnit);
    const formattedQty = qty % 1 === 0 ? qty : qty.toString();
    return `${formattedQty} ${sym}`;
  }
  return '';
}
