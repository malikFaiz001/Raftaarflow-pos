// src/components/EditPricesModal.jsx
import React, { useState, useEffect, useRef } from 'react';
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

export default function EditPricesModal({ visible, cart = {}, onClose, onSave }) {
  const { colors, isDark } = useTheme();
  const wasVisibleRef = useRef(false);
  const [localCart, setLocalCart] = useState({});
  const [priceDrafts, setPriceDrafts] = useState({});
  const [descDrafts, setDescDrafts] = useState({});

  useEffect(() => {
    if (visible && !wasVisibleRef.current) {
      const snap = { ...cart };
      setLocalCart(snap);
      const pDrafts = {};
      const dDrafts = {};
      Object.entries(snap).forEach(([id, data]) => {
        pDrafts[id] = String(data.finalPrice ?? data.item?.sale_price ?? '0');
        dDrafts[id] = data.billDescription || '';
      });
      setPriceDrafts(pDrafts);
      setDescDrafts(dDrafts);
    }
    wasVisibleRef.current = visible;
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const handlePriceChange = (id, text) => {
    const cleaned = text.replace(/[^0-9.]/g, '');
    const parts = cleaned.split('.');
    const sanitized = parts.length > 2 ? `${parts[0]}.${parts.slice(1).join('')}` : cleaned;
    setPriceDrafts((prev) => ({
      ...prev,
      [id]: sanitized,
    }));
  };

  const handleDescriptionChange = (id, text) => {
    setDescDrafts((prev) => ({
      ...prev,
      [id]: text,
    }));
  };

  const handleSave = () => {
    const updated = { ...localCart };
    Object.keys(updated).forEach((id) => {
      const draftPrice = priceDrafts[id];
      const parsed = parseFloat(draftPrice);
      const finalVal = isNaN(parsed) || parsed < 0
        ? Number(updated[id]?.item?.sale_price || 0)
        : parsed;
      updated[id] = {
        ...updated[id],
        finalPrice: finalVal,
        billDescription: descDrafts[id] !== undefined ? descDrafts[id].trim() : (updated[id]?.billDescription || ''),
      };
    });
    onSave(updated);
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: colors.overlay }}
      >
        <View style={[styles.modalContent, { backgroundColor: colors.surface, maxHeight: '88%' }]}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.text }]}>Edit cart prices</Text>
            <TouchableOpacity
              onPress={onClose}
              style={[styles.closeBtn, { backgroundColor: colors.surfaceMuted }]}
              accessibilityRole="button"
              accessibilityLabel="Close edit prices modal"
            >
              <Text style={{ fontSize: 16, color: colors.textSecondary }}>✕</Text>
            </TouchableOpacity>
          </View>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            Set the final agreed sale price for this customer.
          </Text>

          <ScrollView
            style={{ flexShrink: 1, marginBottom: 16 }}
            contentContainerStyle={{ paddingBottom: 36, paddingTop: 6 }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {Object.entries(localCart).map(([id, data]) => {
              const currentPriceDraft = priceDrafts[id] !== undefined
                ? priceDrafts[id]
                : String(data.finalPrice ?? data.item.sale_price ?? 0);
              const numericDraftPrice = parseFloat(currentPriceDraft) || 0;
              const profit = numericDraftPrice - Number(data.item.cost_price || 0);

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
                      <Text style={[styles.itemName, { color: colors.text }]} numberOfLines={2}>
                        {data.item.name}
                      </Text>
                      <Text style={[styles.itemSub, { color: colors.textSecondary }]}>
                        Default {formatMoney(data.item.sale_price)} • Qty {data.qty}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.profitBadge,
                        { backgroundColor: profit >= 0 ? colors.accentMuted : '#FEE2E2' },
                      ]}
                    >
                      <Text
                        style={[
                          styles.profitText,
                          { color: profit >= 0 ? colors.accent : '#DC2626' },
                        ]}
                      >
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
                      value={currentPriceDraft}
                      onChangeText={(t) => handlePriceChange(id, t)}
                      selectTextOnFocus
                      placeholder="0.00"
                      placeholderTextColor={colors.textSecondary}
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
                      value={descDrafts[id] !== undefined ? descDrafts[id] : (data.billDescription || '')}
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
            onPress={handleSave}
            accessibilityRole="button"
            accessibilityLabel="Save Cart Prices"
          >
            <Text style={[styles.submitText, { color: colors.onPrimary }]}>✓ Save Cart Prices</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalContent: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    width: '100%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
  },
  subtitle: {
    fontSize: 13,
    marginTop: 4,
    marginBottom: 16,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    marginBottom: 12,
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 10,
  },
  itemName: {
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 18,
  },
  itemSub: {
    fontSize: 12,
    marginTop: 2,
  },
  profitBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  profitText: {
    fontSize: 11,
    fontWeight: '700',
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 44,
    marginBottom: 8,
  },
  currency: {
    fontSize: 15,
    fontWeight: '700',
    marginRight: 6,
  },
  priceInput: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    height: 44,
  },
  descRow: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 40,
    justifyContent: 'center',
  },
  descInput: {
    fontSize: 13,
    height: 40,
  },
  submitBtn: {
    height: 50,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitText: {
    fontSize: 16,
    fontWeight: '800',
  },
});
