// src/components/ReceiveStockModal.jsx
import React, { useState, useRef, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Platform,
  ScrollView,
  KeyboardAvoidingView,
} from 'react-native';
import Toast from 'react-native-toast-message';
import { receivingService } from '../services/api';
import { mapApiError } from '../services/apiError';
import { offlineDb } from '../services/offlineDb';
import { useTheme } from '../theme/ThemeContext';

export const ReceiveStockModal = ({ visible, product, familyVariants, initialVariantId, onClose, onSuccess }) => {
  const { colors, isDark } = useTheme();
  const [selectedVariantId, setSelectedVariantId] = useState(null);
  const [quantity, setQuantity] = useState('');
  const [unitCost, setUnitCost] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);

  const costRef = useRef(null);
  const supplierRef = useRef(null);
  const invoiceRef = useRef(null);

  const candidateVariants = (Array.isArray(familyVariants) && familyVariants.length > 0)
    ? familyVariants
    : (Array.isArray(product?.variants) && product.variants.length > 0)
      ? product.variants
      : [];
  const hasVariants = candidateVariants.length > 0;
  const variants = candidateVariants;

  // Active target (either the selected variant, or the product itself)
  const activeTarget = hasVariants
    ? variants.find((v) => v.id === selectedVariantId) || variants[0]
    : product;

  useEffect(() => {
    if (visible && product) {
      if (hasVariants && variants.length > 0) {
        const defaultVar = (initialVariantId ? variants.find((v) => v.id === initialVariantId) : null) || variants[0];
        setSelectedVariantId(defaultVar?.id || variants[0].id);
        setUnitCost(defaultVar?.cost_price ? String(defaultVar.cost_price) : '0');
      } else {
        setSelectedVariantId(null);
        setUnitCost(product.cost_price ? String(product.cost_price) : '0');
      }
      setQuantity('');
      setSupplierName('');
      setInvoiceNumber('');
      setNotes('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, product, initialVariantId, hasVariants]);

  const handleSelectVariant = (variant) => {
    setSelectedVariantId(variant.id);
    if (variant.cost_price !== undefined && variant.cost_price !== null) {
      setUnitCost(String(variant.cost_price));
    }
  };

  const handleSubmit = async () => {
    if (!product || !activeTarget || !activeTarget.id) {
      Toast.show({ type: 'error', text1: 'Error', text2: 'No valid product or variant selected.' });
      return;
    }

    const qtyNum = Number(quantity);
    const costNum = Number(unitCost);

    if (isNaN(qtyNum) || qtyNum <= 0) {
      Toast.show({ type: 'error', text1: 'Validation Error', text2: 'Please enter a valid receiving quantity greater than 0.' });
      return;
    }
    if (isNaN(costNum) || costNum < 0) {
      Toast.show({ type: 'error', text1: 'Validation Error', text2: 'Please enter a valid unit cost price.' });
      return;
    }

    try {
      setLoading(true);
      await receivingService.receiveStock({
        product_id: Number(activeTarget.id),
        quantity: qtyNum.toFixed(3),
        unit_cost: costNum.toFixed(2),
        unit_cost_price: costNum.toFixed(2),
        supplier_name: supplierName.trim() || null,
        invoice_reference: invoiceNumber.trim() || null,
        invoice_number: invoiceNumber.trim() || null,
        notes: notes.trim() || null,
      });

      const targetLabel = activeTarget.variant_name || activeTarget.name || product.name;
      Toast.show({
        type: 'success',
        text1: 'Stock Received',
        text2: `Successfully received ${qtyNum} ${activeTarget.unit || product.unit || 'units'} of ${targetLabel}.`,
      });
      onSuccess?.();
      handleClose();
    } catch (err) {
      const msg = mapApiError(err).userMessage || 'Failed to receive stock';
      Toast.show({ type: 'error', text1: 'Receiving Error', text2: msg });
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    setQuantity('');
    setSupplierName('');
    setInvoiceNumber('');
    setNotes('');
    setSelectedVariantId(null);
    onClose();
  };

  if (!product) return null;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <View style={styles.overlay}>
          <View style={[styles.modalBox, { backgroundColor: colors.card || '#FFFFFF' }]}>
            <Text style={[styles.title, { color: colors.text || '#0F172A' }]}>
              Receive Stock
            </Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary || '#64748B' }]}>
              {product.name}{hasVariants && activeTarget?.variant_name ? ` • ${activeTarget.variant_name}` : ''} ({activeTarget?.unit || product.unit || 'Piece'}) • Current Stock: {activeTarget?.stock ?? product.stock ?? 0}
              {product.category_name ? ` • ${product.category_name}` : ''}
            </Text>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingBottom: 24 }}
              testID="receive-stock-form"
            >
              {/* Variant Selector (if product has variants) */}
              {hasVariants ? (
                <View style={styles.formGroup}>
                  <Text style={[styles.label, { color: colors.text || '#0F172A' }]}>
                    Select Variant *
                  </Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 8, paddingVertical: 4 }}
                  >
                    {variants.map((v) => {
                      const isSelected = (activeTarget?.id === v.id);
                      return (
                        <TouchableOpacity
                          key={v.id}
                          style={[
                            styles.variantChip,
                            {
                              backgroundColor: isSelected ? colors.primary || '#0284C7' : (colors.surfaceSubtle || '#F1F5F9'),
                              borderColor: isSelected ? colors.primary || '#0284C7' : (colors.border || '#CBD5E1'),
                            },
                          ]}
                          onPress={() => handleSelectVariant(v)}
                          activeOpacity={0.7}
                          testID={`receive-variant-chip-${v.id}`}
                        >
                          <Text
                            style={[
                              styles.variantChipText,
                              { color: isSelected ? '#FFFFFF' : (colors.text || '#0F172A'), fontWeight: isSelected ? '800' : '600' },
                            ]}
                          >
                            {v.variant_name || v.name} ({v.stock} in stock)
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                </View>
              ) : null}

              {/* Quantity Input */}
              <View style={styles.formGroup}>
                <Text style={[styles.label, { color: colors.text || '#0F172A' }]}>Quantity Received *</Text>
                <TextInput
                  style={[styles.input, { borderColor: colors.border || '#CBD5E1', color: colors.text }]}
                  placeholder="e.g. 10 or 2.500"
                  placeholderTextColor="#94A3B8"
                  keyboardType="decimal-pad"
                  value={quantity}
                  onChangeText={setQuantity}
                  returnKeyType="next"
                  onSubmitEditing={() => costRef.current?.focus()}
                  blurOnSubmit={false}
                  testID="receive-quantity-input"
                />
              </View>

              {/* Cost Price Input */}
              <View style={styles.formGroup}>
                <Text style={[styles.label, { color: colors.text || '#0F172A' }]}>Unit Cost Price (PKR) *</Text>
                <TextInput
                  ref={costRef}
                  style={[styles.input, { borderColor: colors.border || '#CBD5E1', color: colors.text }]}
                  placeholder="e.g. 250.00"
                  placeholderTextColor="#94A3B8"
                  keyboardType="decimal-pad"
                  value={unitCost}
                  onChangeText={setUnitCost}
                  returnKeyType="next"
                  onSubmitEditing={() => supplierRef.current?.focus()}
                  blurOnSubmit={false}
                  testID="receive-cost-input"
                />
              </View>

              {/* Supplier Name */}
              <View style={styles.formGroup}>
                <Text style={[styles.label, { color: colors.text || '#0F172A' }]}>Supplier Name (Optional)</Text>
                <TextInput
                  ref={supplierRef}
                  style={[styles.input, { borderColor: colors.border || '#CBD5E1', color: colors.text }]}
                  placeholder="e.g. Metro Cash & Carry"
                  placeholderTextColor="#94A3B8"
                  value={supplierName}
                  onChangeText={setSupplierName}
                  returnKeyType="next"
                  onSubmitEditing={() => invoiceRef.current?.focus()}
                  blurOnSubmit={false}
                />
              </View>

              {/* Invoice Number */}
              <View style={styles.formGroup}>
                <Text style={[styles.label, { color: colors.text || '#0F172A' }]}>Invoice / Delivery Challan # (Optional)</Text>
                <TextInput
                  ref={invoiceRef}
                  style={[styles.input, { borderColor: colors.border || '#CBD5E1', color: colors.text }]}
                  placeholder="e.g. INV-2026-99"
                  placeholderTextColor="#94A3B8"
                  value={invoiceNumber}
                  onChangeText={setInvoiceNumber}
                  returnKeyType="done"
                  onSubmitEditing={handleSubmit}
                />
              </View>

              {!offlineDb.getMetadata().isOnline && (
                <Text style={{ color: '#F59E0B', fontSize: 12, marginBottom: 10, textAlign: 'center', fontWeight: '600' }}>
                  Stock receiving requires server connectivity.
                </Text>
              )}

              <View style={styles.buttonRow}>
                <TouchableOpacity
                  style={[styles.btn, styles.cancelBtn]}
                  onPress={handleClose}
                  disabled={loading}
                >
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.btn, styles.submitBtn, !offlineDb.getMetadata().isOnline && { opacity: 0.5 }]}
                  onPress={handleSubmit}
                  disabled={loading || !offlineDb.getMetadata().isOnline}
                  testID="receive-stock-submit-btn"
                >
                  {loading ? (
                    <ActivityIndicator color="#FFFFFF" size="small" />
                  ) : (
                    <Text style={styles.submitBtnText}>Receive Stock</Text>
                  )}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalBox: {
    width: '90%',
    maxWidth: 440,
    maxHeight: '85%',
    borderRadius: 20,
    padding: 20,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 6,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 13,
    marginBottom: 16,
  },
  formGroup: {
    marginBottom: 12,
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  variantChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
  },
  variantChipText: {
    fontSize: 12,
  },
  buttonRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 16,
    gap: 12,
  },
  btn: {
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  cancelBtn: {
    backgroundColor: '#E2E8F0',
  },
  cancelBtnText: {
    color: '#334155',
    fontWeight: '700',
    fontSize: 14,
  },
  submitBtn: {
    backgroundColor: '#10A37F',
  },
  submitBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
});
