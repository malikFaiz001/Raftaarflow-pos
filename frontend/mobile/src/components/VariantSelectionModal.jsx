// src/components/VariantSelectionModal.jsx
import React from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  FlatList,
  StyleSheet,
} from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { formatMoney } from '../services/api';
import { formatSellingUnitWithContent } from '../utils/productMeasurement';

export default function VariantSelectionModal({
  visible,
  product,
  cart = {},
  onSelectVariant,
  onUpdateVariantQty,
  onClose,
}) {
  const { colors, isDark } = useTheme();

  if (!product) return null;

  const variants = product.variants || [];

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View style={styles.backdrop}>
        <View style={[styles.card, { backgroundColor: colors.card || '#FFFFFF' }]}>
          {/* Modal Header */}
          <View style={styles.header}>
            <View style={{ flex: 1, paddingRight: 8 }}>
              <Text style={[styles.title, { color: colors.text || '#0F172A' }]} numberOfLines={1}>
                {product.name}
              </Text>
              <Text style={[styles.subtitle, { color: colors.textSecondary || '#64748B' }]} numberOfLines={1}>
                {product.brand ? `${product.brand} · ` : ''}Select pack size / variant
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={[styles.closeBtn, { backgroundColor: colors.surfaceSubtle || '#F1F5F9' }]}
              accessibilityRole="button"
              accessibilityLabel="Close variant modal"
            >
              <Text style={[styles.closeTxt, { color: colors.textSecondary || '#64748B' }]}>✕</Text>
            </TouchableOpacity>
          </View>

          {/* Variants List */}
          <FlatList
            data={variants}
            keyExtractor={(item) => String(item.id)}
            contentContainerStyle={styles.listContent}
            renderItem={({ item }) => {
              const maxStock = Math.floor(parseFloat(item.stock || 0));
              const isOutOfStock = maxStock <= 0;
              const inheritedUnit = item.unit || product.unit || 'Piece';
              const contentQty = item.content_quantity !== undefined && item.content_quantity !== null
                ? item.content_quantity
                : item.pack_quantity;
              const contentUnit = item.content_unit;
              const formattedSellingWithContent = formatSellingUnitWithContent(inheritedUnit, contentQty, contentUnit);
              const displayPack = item.variant_name || formattedSellingWithContent;
              const cartQty = cart?.[item.id]?.qty || 0;
              const isMaxStockReached = cartQty >= maxStock;

              return (
                <View
                  style={[
                    styles.variantItem,
                    {
                      borderColor: colors.border || '#E2E8F0',
                      backgroundColor: isOutOfStock
                        ? (isDark ? '#1E293B' : '#F8FAFC')
                        : (isDark ? '#0F172A' : '#FFFFFF'),
                      opacity: isOutOfStock ? 0.6 : 1,
                    },
                  ]}
                  testID={`variant-row-${item.id}`}
                >
                  {/* Left Column: Variant Info */}
                  <View style={styles.variantLeft}>
                    <Text style={[styles.variantName, { color: colors.text || '#0F172A' }]} numberOfLines={2}>
                      {item.variant_name || displayPack}
                    </Text>

                    <View style={styles.metaRow}>
                      <View style={[styles.sizePill, { backgroundColor: colors.surfaceSubtle || '#F1F5F9', borderColor: colors.border || '#E2E8F0' }]}>
                        <Text style={[styles.sizePillText, { color: colors.primary || '#0284C7' }]}>
                          {contentUnit ? formattedSellingWithContent : (contentQty ? `${contentQty} ${inheritedUnit}` : inheritedUnit)}
                        </Text>
                      </View>
                      <Text style={[styles.stockText, { color: isOutOfStock ? '#DC2626' : (colors.textSecondary || '#64748B') }]}>
                        Stock: {item.stock || 0}
                      </Text>
                    </View>

                    {item.description ? (
                      <Text style={[styles.variantDesc, { color: colors.textSecondary || '#64748B' }]} numberOfLines={2}>
                        {item.description}
                      </Text>
                    ) : null}
                  </View>

                  {/* Right Column: Price + Stepper or Add button */}
                  <View style={styles.variantRight}>
                    <Text style={[styles.variantPrice, { color: colors.primary || '#0284C7' }]}>
                      {formatMoney(item.sale_price)}
                    </Text>

                    {isOutOfStock ? (
                      <View style={styles.outOfStockBadge}>
                        <Text style={styles.outOfStockText}>Out of Stock</Text>
                      </View>
                    ) : cartQty > 0 ? (
                      /* Live Stepper when variant is already in cart */
                      <View style={[styles.stepperContainer, { borderColor: colors.border || '#E2E8F0', backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }]}>
                        <TouchableOpacity
                          onPress={() => {
                            if (onUpdateVariantQty) {
                              onUpdateVariantQty(item, product, -1);
                            } else if (onSelectVariant) {
                              onSelectVariant(item, product, cartQty - 1);
                            }
                          }}
                          style={styles.stepperBtn}
                          accessibilityLabel={`Decrease quantity for ${item.variant_name || 'variant'}`}
                          testID={`variant-minus-btn-${item.id}`}
                        >
                          <Text style={[styles.stepperBtnText, { color: colors.primary || '#0284C7' }]}>−</Text>
                        </TouchableOpacity>

                        <Text style={[styles.stepperQtyText, { color: colors.text || '#0F172A' }]}>
                          {cartQty}
                        </Text>

                        <TouchableOpacity
                          onPress={() => {
                            if (isMaxStockReached) return;
                            if (onUpdateVariantQty) {
                              onUpdateVariantQty(item, product, 1);
                            } else if (onSelectVariant) {
                              onSelectVariant(item, product, cartQty + 1);
                            }
                          }}
                          style={styles.stepperBtn}
                          disabled={isMaxStockReached}
                          accessibilityLabel={`Increase quantity for ${item.variant_name || 'variant'}`}
                          testID={`variant-plus-btn-${item.id}`}
                        >
                          <Text style={[styles.stepperBtnText, { color: isMaxStockReached ? (colors.textMuted || '#94A3B8') : (colors.primary || '#0284C7') }]}>+</Text>
                        </TouchableOpacity>
                      </View>
                    ) : (
                      /* + Add button when variant is not yet in cart */
                      <TouchableOpacity
                        style={[styles.addBtn, { backgroundColor: colors.primary || '#0284C7' }]}
                        onPress={() => {
                          if (onUpdateVariantQty) {
                            onUpdateVariantQty(item, product, 1);
                          } else if (onSelectVariant) {
                            onSelectVariant(item, product, 1);
                          }
                        }}
                        accessibilityLabel={`Add ${item.variant_name || 'variant'} to cart`}
                        testID={`variant-add-btn-${item.id}`}
                      >
                        <Text style={styles.addBtnText}>+ Add</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              );
            }}
            ListEmptyComponent={
              <View style={styles.empty}>
                <Text style={[styles.emptyText, { color: colors.textSecondary || '#64748B' }]}>
                  No variants available for this product.
                </Text>
              </View>
            }
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  card: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '82%',
    borderRadius: 20,
    padding: 18,
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0,0,0,0.06)',
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
  },
  subtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  closeTxt: {
    fontSize: 14,
    fontWeight: '700',
  },
  listContent: {
    gap: 10,
    paddingBottom: 8,
  },
  variantItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    gap: 10,
  },
  variantLeft: {
    flex: 1,
    paddingRight: 6,
  },
  variantName: {
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 18,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 5,
    flexWrap: 'wrap',
  },
  sizePill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  sizePillText: {
    fontSize: 11,
    fontWeight: '800',
  },
  stockText: {
    fontSize: 12,
    fontWeight: '600',
  },
  variantDesc: {
    fontSize: 11,
    fontStyle: 'italic',
    marginTop: 4,
  },
  variantRight: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    minWidth: 100,
    flexShrink: 0,
  },
  variantPrice: {
    fontSize: 15,
    fontWeight: '800',
    marginBottom: 6,
  },
  outOfStockBadge: {
    backgroundColor: '#FEE2E2',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  outOfStockText: {
    color: '#DC2626',
    fontSize: 11,
    fontWeight: '700',
  },
  stepperContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: 1,
    overflow: 'hidden',
    height: 34,
  },
  stepperBtn: {
    width: 32,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperBtnText: {
    fontSize: 16,
    fontWeight: '800',
  },
  stepperQtyText: {
    minWidth: 26,
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '800',
    paddingHorizontal: 4,
  },
  addBtn: {
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: 34,
  },
  addBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  empty: {
    padding: 24,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 14,
  },
});
