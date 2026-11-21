// src/components/VariantSelectionModal.jsx
import React, { useState, useEffect } from 'react';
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

export default function VariantSelectionModal({
  visible,
  product,
  onSelectVariant,
  onClose,
}) {
  const { colors, isDark } = useTheme();
  const [selectedQtys, setSelectedQtys] = useState({});

  useEffect(() => {
    if (visible) {
      setSelectedQtys({});
    }
  }, [visible, product]);

  if (!product) return null;

  const variants = product.variants || [];

  const handleQtyChange = (variantId, delta, maxStock) => {
    setSelectedQtys((prev) => {
      const current = prev[variantId] || 1;
      const next = current + delta;
      if (next < 1) return prev;
      if (maxStock !== undefined && next > maxStock) return prev;
      return { ...prev, [variantId]: next };
    });
  };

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
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: colors.text || '#0F172A' }]}>
                {product.name}
              </Text>
              <Text style={[styles.subtitle, { color: colors.textSecondary || '#64748B' }]}>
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

          <FlatList
            data={variants}
            keyExtractor={(item) => String(item.id)}
            contentContainerStyle={styles.listContent}
            renderItem={({ item }) => {
              const maxStock = Math.floor(parseFloat(item.stock || 0));
              const isOutOfStock = maxStock <= 0;
              const inheritedUnit = item.unit || product.unit || 'Piece';
              const displayPack = item.pack_quantity
                ? `${item.pack_quantity} ${inheritedUnit}`
                : (item.variant_name || inheritedUnit);
              const qty = selectedQtys[item.id] || 1;
              const isMaxStockReached = qty >= maxStock;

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
                  <View style={styles.variantLeft}>
                    <Text style={[styles.variantName, { color: colors.text || '#0F172A' }]}>
                      {item.variant_name || displayPack}
                    </Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
                      <View style={{ backgroundColor: colors.surfaceSubtle || '#F1F5F9', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, borderWidth: 1, borderColor: colors.border || '#E2E8F0' }}>
                        <Text style={{ fontSize: 11, fontWeight: '800', color: colors.primary || '#0284C7' }}>
                          {item.pack_quantity ? `${item.pack_quantity} ${inheritedUnit}` : inheritedUnit}
                        </Text>
                      </View>
                      <Text style={[styles.variantUnit, { color: isOutOfStock ? '#DC2626' : (colors.textSecondary || '#64748B') }]}>
                        Stock: {item.stock || 0}
                      </Text>
                    </View>
                    {item.description ? (
                      <Text style={[styles.variantDesc, { color: colors.textSecondary || '#64748B', marginTop: 3 }]}>
                        {item.description}
                      </Text>
                    ) : null}
                  </View>

                  <View style={styles.variantRight}>
                    <Text style={[styles.variantPrice, { color: colors.primary || '#0284C7' }]}>
                      {formatMoney(item.sale_price)}
                    </Text>
                    {isOutOfStock ? (
                      <View style={styles.outOfStockBadge}>
                        <Text style={styles.outOfStockText}>Out of Stock</Text>
                      </View>
                    ) : (
                      <View style={styles.actionRow}>
                        {/* Stepper (- / +) */}
                        <View style={[styles.stepperContainer, { borderColor: colors.border || '#E2E8F0', backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }]}>
                          <TouchableOpacity
                            onPress={() => handleQtyChange(item.id, -1, maxStock)}
                            style={styles.stepperBtn}
                            disabled={qty <= 1}
                            accessibilityLabel={`Decrease quantity for ${item.variant_name}`}
                          >
                            <Text style={[styles.stepperBtnText, { color: qty <= 1 ? (colors.textMuted || '#94A3B8') : (colors.primary || '#0284C7') }]}>−</Text>
                          </TouchableOpacity>
                          <Text style={[styles.stepperQtyText, { color: colors.text || '#0F172A' }]}>{qty}</Text>
                          <TouchableOpacity
                            onPress={() => handleQtyChange(item.id, 1, maxStock)}
                            style={styles.stepperBtn}
                            disabled={isMaxStockReached}
                            accessibilityLabel={`Increase quantity for ${item.variant_name}`}
                          >
                            <Text style={[styles.stepperBtnText, { color: isMaxStockReached ? (colors.textMuted || '#94A3B8') : (colors.primary || '#0284C7') }]}>+</Text>
                          </TouchableOpacity>
                        </View>
                        {/* Add Button */}
                        <TouchableOpacity
                          style={[styles.addBtn, { backgroundColor: colors.primary || '#0284C7' }]}
                          onPress={() => {
                            onSelectVariant(item, product, qty);
                            onClose();
                          }}
                          accessibilityLabel={`Add ${qty} of ${item.variant_name} to cart`}
                        >
                          <Text style={styles.addBtnText}>+ Add</Text>
                        </TouchableOpacity>
                      </View>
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
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '80%',
    borderRadius: 20,
    padding: 20,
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
    marginBottom: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0,0,0,0.06)',
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 13,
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
  },
  variantItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  variantLeft: {
    flex: 1,
    marginRight: 8,
  },
  variantName: {
    fontSize: 14,
    fontWeight: '700',
  },
  variantUnit: {
    fontSize: 12,
    marginTop: 3,
  },
  variantDesc: {
    fontSize: 11,
    fontStyle: 'italic',
    marginTop: 2,
    opacity: 0.85,
  },
  variantRight: {
    alignItems: 'flex-end',
  },
  variantPrice: {
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 6,
  },
  outOfStockBadge: {
    backgroundColor: '#FEE2E2',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  outOfStockText: {
    color: '#DC2626',
    fontSize: 11,
    fontWeight: '700',
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepperContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: 1,
    overflow: 'hidden',
  },
  stepperBtn: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperBtnText: {
    fontSize: 16,
    fontWeight: '700',
  },
  stepperQtyText: {
    paddingHorizontal: 6,
    fontSize: 13,
    fontWeight: '700',
  },
  addBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  addBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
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
