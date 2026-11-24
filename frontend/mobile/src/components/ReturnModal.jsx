// src/components/ReturnModal.jsx
import React, { useState } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Switch,
  Platform,
  ScrollView,
  KeyboardAvoidingView,
} from 'react-native';
import Toast from 'react-native-toast-message';
import { returnService } from '../services/api';
import { offlineDb } from '../services/offlineDb';
import { generateUUID } from '../utils/uuid';
import { useTheme } from '../theme/ThemeContext';
import KeyboardAwareForm from './KeyboardAwareForm';

export const ReturnModal = ({ visible, sale, onClose, onSuccess }) => {
  const { colors } = useTheme();
  const [returnItems, setReturnItems] = useState({});
  const [reason, setReason] = useState('Customer return');
  const [loading, setLoading] = useState(false);

  // Initialize return state when opened
  const items = sale?.items || [];

  const handleQuantityChange = (itemId, text, maxQty) => {
    const val = parseFloat(text);
    if (isNaN(val) || val <= 0) {
      const updated = { ...returnItems };
      delete updated[itemId];
      setReturnItems(updated);
    } else if (val > maxQty) {
      Toast.show({ type: 'error', text1: 'Invalid Quantity', text2: `Cannot return more than originally purchased (${maxQty}).` });
    } else {
      setReturnItems({
        ...returnItems,
        [itemId]: {
          quantity: val,
          restock: returnItems[itemId]?.restock !== false,
        },
      });
    }
  };

  const handleToggleRestock = (itemId) => {
    const current = returnItems[itemId] || { quantity: 1, restock: true };
    setReturnItems({
      ...returnItems,
      [itemId]: {
        ...current,
        restock: !current.restock,
      },
    });
  };

  // Calculate estimated refund total
  const estimatedRefund = items.reduce((sum, it) => {
    const retInfo = returnItems[it.id];
    if (retInfo && retInfo.quantity > 0) {
      const lineRefund = retInfo.quantity * parseFloat(it.unit_sale_price_snapshot || 0);
      return sum + lineRefund;
    }
    return sum;
  }, 0);

  const handleSubmit = async () => {
    const selectedItemIds = Object.keys(returnItems).filter(
      (id) => returnItems[id]?.quantity > 0
    );

    if (selectedItemIds.length === 0) {
      Toast.show({ type: 'error', text1: 'No Items Selected', text2: 'Please enter a return quantity for at least one item.' });
      return;
    }

    const payload = {
      sale_id: sale.id,
      idempotency_key: generateUUID(),
      reason: reason.trim() || 'Customer return',
      items: selectedItemIds.map((id) => ({
        sale_item_id: parseInt(id, 10),
        quantity: parseFloat(returnItems[id].quantity).toFixed(3),
        restock: returnItems[id].restock !== false,
      })),
    };

    try {
      setLoading(true);
      const res = await returnService.createReturn(payload);
      Toast.show({
        type: 'success',
        text1: 'Return Processed',
        text2: `Refund of PKR ${parseFloat(res.refund_total).toFixed(2)} processed successfully.`,
      });
      onSuccess?.();
      handleClose();
    } catch (err) {
      const msg = err?.response?.data?.detail || err?.message || 'Failed to process return';
      Toast.show({ type: 'error', text1: 'Return Error', text2: msg });
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    setReturnItems({});
    setReason('Customer return');
    onClose();
  };

  if (!sale) return null;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <View style={styles.overlay}>
          <View style={[styles.modalBox, { backgroundColor: colors.card || '#FFFFFF' }]}>
            <Text style={[styles.title, { color: colors.text || '#0F172A' }]}>
              Process Return & Refund
            </Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary || '#64748B' }]}>
              Receipt #{sale.sale_number} • Total: PKR {parseFloat(sale.total_amount).toFixed(2)}
            </Text>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingBottom: 40 }}
              testID="return-form"
            >
            {items.map((item) => {
              const retInfo = returnItems[item.id];
              const maxQty = parseFloat(item.quantity);
              return (
                <View
                  key={item.id}
                  style={[styles.itemCard, { borderColor: colors.border || '#E2E8F0' }]}
                >
                  <View style={styles.itemHeader}>
                    <Text style={[styles.itemName, { color: colors.text || '#0F172A' }]}>
                      {item.item_name}
                    </Text>
                    <Text style={styles.itemPrice}>
                      PKR {parseFloat(item.unit_sale_price_snapshot).toFixed(2)}
                    </Text>
                  </View>
                  <Text style={styles.itemMeta}>
                    Purchased: {maxQty} | Total: PKR {parseFloat(item.line_total).toFixed(2)}
                  </Text>

                  <View style={styles.controlsRow}>
                    <View style={styles.qtyContainer}>
                      <Text style={styles.fieldLabel}>Return Qty:</Text>
                      <TextInput
                        style={[styles.qtyInput, { borderColor: colors.border || '#CBD5E1', color: colors.text }]}
                        placeholder="0"
                        placeholderTextColor="#94A3B8"
                        keyboardType="decimal-pad"
                        value={retInfo?.quantity ? String(retInfo.quantity) : ''}
                        onChangeText={(t) => handleQuantityChange(item.id, t, maxQty)}
                      />
                    </View>

                    <View style={styles.restockContainer}>
                      <Text style={styles.fieldLabel}>
                        {retInfo?.restock !== false ? 'Restock (Good)' : 'Damaged (No Restock)'}
                      </Text>
                      <Switch
                        value={retInfo?.restock !== false}
                        onValueChange={() => handleToggleRestock(item.id)}
                        trackColor={{ false: '#EF4444', true: '#10B981' }}
                      />
                    </View>
                  </View>
                </View>
              );
            })}

            <View style={styles.formGroup}>
              <Text style={[styles.label, { color: colors.text || '#0F172A' }]}>Return Reason</Text>
              <TextInput
                style={[styles.input, { borderColor: colors.border || '#CBD5E1', color: colors.text }]}
                placeholder="e.g. Defective, Wrong item, Changed mind"
                placeholderTextColor="#94A3B8"
                value={reason}
                onChangeText={setReason}
              />
            </View>

            <View style={styles.refundBanner}>
              <Text style={styles.refundLabel}>Estimated Refund Total:</Text>
              <Text style={styles.refundAmount}>PKR {estimatedRefund.toFixed(2)}</Text>
            </View>

            {!offlineDb.getMetadata().isOnline && (
              <Text style={{ color: '#F59E0B', fontSize: 12, marginBottom: 10, textAlign: 'center', fontWeight: '600' }}>
                Processing returns requires an active internet connection.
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
              >
                {loading ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Text style={styles.submitBtnText}>Confirm Refund</Text>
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
    elevation: 6,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 13,
    marginBottom: 12,
  },
  itemsList: {
    maxHeight: 380,
    marginBottom: 12,
  },
  itemCard: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    marginBottom: 8,
  },
  itemHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  itemName: {
    fontSize: 14,
    fontWeight: '600',
    flex: 1,
  },
  itemPrice: {
    fontSize: 14,
    fontWeight: '700',
    color: '#059669',
  },
  itemMeta: {
    fontSize: 12,
    color: '#64748B',
    marginBottom: 8,
  },
  controlsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  qtyContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  fieldLabel: {
    fontSize: 12,
    color: '#64748B',
  },
  qtyInput: {
    borderWidth: 1,
    borderRadius: 6,
    width: 60,
    paddingVertical: 4,
    paddingHorizontal: 8,
    textAlign: 'center',
    fontSize: 13,
  },
  restockContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  formGroup: {
    marginBottom: 12,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 4,
  },
  input: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 14,
  },
  refundBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    padding: 12,
    borderRadius: 8,
    marginBottom: 16,
  },
  refundLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#334155',
  },
  refundAmount: {
    fontSize: 16,
    fontWeight: '700',
    color: '#DC2626',
  },
  buttonRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 12,
  },
  btn: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
  },
  cancelBtn: {
    backgroundColor: '#E2E8F0',
  },
  cancelBtnText: {
    color: '#334155',
    fontWeight: '600',
  },
  submitBtn: {
    backgroundColor: '#DC2626',
  },
  submitBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
});
