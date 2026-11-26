// src/components/CustomItemModal.jsx
import React, { useState, useRef, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { useTheme } from '../theme/ThemeContext';

export default function CustomItemModal({ visible, onClose, onAdd }) {
  const { colors } = useTheme();
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const priceInputRef = useRef(null);

  // Reset fields whenever modal is opened
  useEffect(() => {
    if (visible) {
      setName('');
      setPrice('');
    }
  }, [visible]);

  const handleAdd = () => {
    const trimmedName = name.trim();
    const parsedPrice = parseFloat(price);
    if (!trimmedName || isNaN(parsedPrice) || parsedPrice <= 0) return;
    onAdd({ name: trimmedName, price: parsedPrice });
    setName('');
    setPrice('');
  };

  const isFormValid = Boolean(name.trim() && price && !isNaN(price) && parseFloat(price) > 0);

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={[styles.modalOverlay, { backgroundColor: colors.overlay || 'rgba(15, 41, 66, 0.52)' }]}
      >
        <View style={[styles.modalContent, { backgroundColor: colors.surface || '#FFFFFF', maxHeight: '85%' }]}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: 32 }}
            showsVerticalScrollIndicator={false}
            bounces={false}
            testID="custom-item-form"
          >
            <View style={styles.header}>
              <View style={[styles.iconBox, { backgroundColor: colors.surfaceMuted }]}>
                <Text style={[styles.iconText, { color: colors.primary }]}>+</Text>
              </View>
              <TouchableOpacity
                onPress={onClose}
                style={[styles.closeBtn, { backgroundColor: colors.surfaceMuted }]}
                accessibilityLabel="Close"
              >
                <Text style={{ fontSize: 16, color: colors.textSecondary }}>✕</Text>
              </TouchableOpacity>
            </View>

            <Text style={[styles.title, { color: colors.text }]}>Add custom item</Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
              For products not saved in your inventory.
            </Text>

            <Text style={[styles.label, { color: colors.text }]}>Item name</Text>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: colors.input,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
              placeholder="e.g. Repair service"
              placeholderTextColor={colors.textSecondary}
              value={name}
              onChangeText={setName}
              returnKeyType="next"
              onSubmitEditing={() => priceInputRef.current?.focus()}
              blurOnSubmit={false}
              testID="custom-item-name-input"
            />

            <Text style={[styles.label, { color: colors.text }]}>Price</Text>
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
                ref={priceInputRef}
                style={[styles.priceInput, { color: colors.text }]}
                placeholder="0.00"
                placeholderTextColor={colors.textSecondary}
                keyboardType="numeric"
                value={price}
                onChangeText={setPrice}
                returnKeyType="done"
                onSubmitEditing={handleAdd}
                testID="custom-item-price-input"
              />
            </View>

            <TouchableOpacity
              style={[
                styles.submitBtn,
                { backgroundColor: colors.primary },
                !isFormValid && { opacity: 0.5 },
              ]}
              onPress={handleAdd}
              disabled={!isFormValid}
              testID="custom-item-add-button"
            >
              <Text style={[styles.submitText, { color: colors.onPrimary }]}>+ Add to Cart</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalContent: {
    width: '100%',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    paddingBottom: 36,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 16 },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconText: { fontSize: 24, fontWeight: '400' },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 22, fontWeight: '800', marginBottom: 6 },
  subtitle: { fontSize: 14, marginBottom: 24 },
  label: { fontSize: 13, fontWeight: '700', marginBottom: 8 },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 16,
    fontSize: 15,
    marginBottom: 16,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingLeft: 16,
    marginBottom: 24,
  },
  currency: { fontSize: 16, fontWeight: '600', marginRight: 8 },
  priceInput: { flex: 1, paddingVertical: 16, fontSize: 16, fontWeight: '700' },
  submitBtn: { borderRadius: 12, paddingVertical: 16, alignItems: 'center' },
  submitText: { fontSize: 16, fontWeight: '700' },
});
