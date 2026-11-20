// src/components/ReceiveStockModal.jsx
import React, { useState } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { receivingService } from '../services/api';
import { useTheme } from '../theme/ThemeContext';

export const ReceiveStockModal = ({ visible, product, onClose, onSuccess }) => {
  const { colors } = useTheme();
  const [quantity, setQuantity] = useState('');
  const [unitCost, setUnitCost] = useState(product?.cost_price ? String(product.cost_price) : '');
  const [supplierName, setSupplierName] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async () => {
    const qtyNum = parseFloat(quantity);
    const costNum = parseFloat(unitCost);

    if (isNaN(qtyNum) || qtyNum <= 0) {
      Alert.alert('Validation Error', 'Please enter a valid receiving quantity greater than 0.');
      return;
    }
    if (isNaN(costNum) || costNum < 0) {
      Alert.alert('Validation Error', 'Please enter a valid unit cost price.');
      return;
    }

    try {
      setLoading(true);
      await receivingService.receiveStock({
        product_id: product.id,
        quantity: qtyNum.toFixed(3),
        unit_cost_price: costNum.toFixed(2),
        supplier_name: supplierName.trim() || null,
        invoice_number: invoiceNumber.trim() || null,
        notes: notes.trim() || null,
      });

      Alert.alert('Stock Received', `Successfully received ${qtyNum} ${product.unit || 'units'} of ${product.name}.`);
      onSuccess?.();
      handleClose();
    } catch (err) {
      const msg = err?.response?.data?.detail || err?.message || 'Failed to receive stock';
      Alert.alert('Receiving Error', msg);
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    setQuantity('');
    setSupplierName('');
    setInvoiceNumber('');
    setNotes('');
    onClose();
  };

  if (!product) return null;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleClose}>
      <View style={styles.overlay}>
        <View style={[styles.modalBox, { backgroundColor: colors.card || '#FFFFFF' }]}>
          <Text style={[styles.title, { color: colors.text || '#0F172A' }]}>
            Receive Stock
          </Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary || '#64748B' }]}>
            {product.name} ({product.unit || 'Piece'}) • Current Stock: {product.stock}
          </Text>

          <View style={styles.formGroup}>
            <Text style={[styles.label, { color: colors.text || '#0F172A' }]}>Quantity Received *</Text>
            <TextInput
              style={[styles.input, { borderColor: colors.border || '#CBD5E1', color: colors.text }]}
              placeholder="e.g. 10 or 2.500"
              placeholderTextColor="#94A3B8"
              keyboardType="decimal-pad"
              value={quantity}
              onChangeText={setQuantity}
            />
          </View>

          <View style={styles.formGroup}>
            <Text style={[styles.label, { color: colors.text || '#0F172A' }]}>Unit Cost Price (PKR) *</Text>
            <TextInput
              style={[styles.input, { borderColor: colors.border || '#CBD5E1', color: colors.text }]}
              placeholder="e.g. 250.00"
              placeholderTextColor="#94A3B8"
              keyboardType="decimal-pad"
              value={unitCost}
              onChangeText={setUnitCost}
            />
          </View>

          <View style={styles.formGroup}>
            <Text style={[styles.label, { color: colors.text || '#0F172A' }]}>Supplier Name</Text>
            <TextInput
              style={[styles.input, { borderColor: colors.border || '#CBD5E1', color: colors.text }]}
              placeholder="e.g. Metro Cash & Carry"
              placeholderTextColor="#94A3B8"
              value={supplierName}
              onChangeText={setSupplierName}
            />
          </View>

          <View style={styles.formGroup}>
            <Text style={[styles.label, { color: colors.text || '#0F172A' }]}>Invoice / Delivery Challan #</Text>
            <TextInput
              style={[styles.input, { borderColor: colors.border || '#CBD5E1', color: colors.text }]}
              placeholder="e.g. INV-2026-99"
              placeholderTextColor="#94A3B8"
              value={invoiceNumber}
              onChangeText={setInvoiceNumber}
            />
          </View>

          <View style={styles.buttonRow}>
            <TouchableOpacity
              style={[styles.btn, styles.cancelBtn]}
              onPress={handleClose}
              disabled={loading}
            >
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.btn, styles.submitBtn]}
              onPress={handleSubmit}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <Text style={styles.submitBtnText}>Receive Stock</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalBox: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 16,
    padding: 24,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 6,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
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
    fontWeight: '600',
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 14,
  },
  buttonRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 16,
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
    fontSize: 14,
  },
  submitBtn: {
    backgroundColor: '#10B981',
  },
  submitBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
});
