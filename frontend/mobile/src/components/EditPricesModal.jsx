// src/components/EditPricesModal.jsx
import React, { useState, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { formatMoney } from '../services/api';
import { useTheme } from '../theme/ThemeContext';

export default function EditPricesModal({ visible, cart, onClose, onSave }) {
  const { colors } = useTheme();
  const [localCart, setLocalCart] = useState({});

  useEffect(() => {
    if (visible) setLocalCart(JSON.parse(JSON.stringify(cart)));
  }, [visible, cart]);

  const handlePriceChange = (id, text) => {
    setLocalCart((prev) => ({
      ...prev,
      [id]: { ...prev[id], finalPrice: parseFloat(text) || 0 },
    }));
  };

  const handleDescriptionChange = (id, text) => {
    const words = text.trim().split(/\s+/).filter(Boolean);
    if (words.length > 50) {
      return;
    }
    setLocalCart((prev) => ({
      ...prev,
      [id]: { ...prev[id], billDescription: text },
    }));
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: colors.overlay }}
      >
        <View style={[styles.modalContent, { backgroundColor: colors.surface, maxHeight: '85%' }]}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.text }]}>Edit cart prices</Text>
            <TouchableOpacity
              onPress={onClose}
              style={[styles.closeBtn, { backgroundColor: colors.surfaceMuted }]}
            >
              <Text style={{ fontSize: 16, color: colors.textSecondary }}>✕</Text>
            </TouchableOpacity>
          </View>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            Set the final agreed sale price for this customer.
          </Text>

          <ScrollView
            style={{ flexShrink: 1, marginBottom: 16 }}
            contentContainerStyle={{ paddingBottom: 24 }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {Object.entries(localCart).map(([id, data]) => {
              const profit = data.finalPrice - Number(data.item.cost_price || 0);
              return (
                <View
                  key={id}
                  style={[
                    styles.card,
                    {
                      backgroundColor: colors.surfaceMuted,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <View style={styles.cardTop}>
                    <View style={{ flex: 1, marginRight: 8 }}>
                      <Text style={[styles.itemName, { color: colors.text }]}>{data.item.name}</Text>
                      <Text style={[styles.itemSub, { color: colors.textSecondary }]}>
                        Default {formatMoney(data.item.sale_price)} • Qty {data.qty}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.profitBadge,
                        { backgroundColor: colors.accentMuted },
                      ]}
                    >
                      <Text style={[styles.profitText, { color: colors.accent }]}>
                        Profit {formatMoney(profit)}
                      </Text>
                    </View>
                  </View>
                  <View
                    style={[
                      styles.priceRow,
                      {
                        backgroundColor: colors.input,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <Text style={[styles.currency, { color: colors.textSecondary }]}>Rs.</Text>
                    <TextInput
                      style={[styles.priceInput, { color: colors.text }]}
                      keyboardType="numeric"
                      value={String(data.finalPrice)}
                      onChangeText={(t) => handlePriceChange(id, t)}
                    />
                  </View>

                  <View
                    style={[
                      styles.descRow,
                      {
                        backgroundColor: colors.input,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <TextInput
                      style={[styles.descInput, { color: colors.text }]}
                      placeholder="Optional bill description (max 50 words)..."
                      placeholderTextColor={colors.textSecondary}
                      value={data.billDescription || ''}
                      onChangeText={(t) => handleDescriptionChange(id, t)}
                      maxLength={500}
                    />
                  </View>
                </View>
              );
            })}
          </ScrollView>

          <TouchableOpacity
            style={[styles.submitBtn, { backgroundColor: colors.primary }]}
            onPress={() => onSave(localCart)}
          >
            <Text style={[styles.submitText, { color: colors.onPrimary }]}>✓ Save Cart Prices</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalBg: { flex: 1, justifyContent: 'flex-end' },
  modalContent: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    paddingBottom: 40,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  title: { fontSize: 22, fontWeight: '800' },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subtitle: { fontSize: 14, marginBottom: 20 },
  card: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
  },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 },
  itemName: { fontSize: 15, fontWeight: '700' },
  itemSub: { fontSize: 12, marginTop: 4 },
  profitBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  profitText: { fontSize: 12, fontWeight: '700' },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingLeft: 16,
  },
  currency: { fontSize: 15, fontWeight: '600', marginRight: 8 },
  priceInput: { flex: 1, paddingVertical: 14, fontSize: 16, fontWeight: '700' },
  descRow: {
    borderWidth: 1,
    borderRadius: 12,
    marginTop: 8,
    paddingHorizontal: 12,
  },
  descInput: { paddingVertical: 10, fontSize: 13 },
  submitBtn: { borderRadius: 12, paddingVertical: 16, alignItems: 'center' },
  submitText: { fontSize: 16, fontWeight: '700' },
});
