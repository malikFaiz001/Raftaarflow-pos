// src/components/CustomItemModal.jsx
import React, { useState } from 'react';
import {
  Modal, View, Text, TextInput, TouchableOpacity,
  KeyboardAvoidingView, Platform, StyleSheet
} from 'react-native';

export default function CustomItemModal({ visible, onClose, onAdd }) {
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');

  const handleAdd = () => {
    if (!name.trim() || !price || isNaN(price)) return;
    onAdd({ name, price: parseFloat(price) });
    setName('');
    setPrice('');
  };

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <KeyboardAvoidingView 
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'} 
        style={styles.modalBg}>
        <View style={styles.modalContent}>
          <View style={styles.header}>
            <View style={styles.iconBox}><Text style={styles.iconText}>+</Text></View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Text style={{ fontSize: 16 }}>✕</Text>
            </TouchableOpacity>
          </View>
          
          <Text style={styles.title}>Add custom item</Text>
          <Text style={styles.subtitle}>For products not saved in your inventory.</Text>

          <Text style={styles.label}>Item name</Text>
          <TextInput
            style={styles.input}
            placeholder="e.g. Repair service"
            placeholderTextColor="#94A3B8"
            value={name}
            onChangeText={setName}
          />

          <Text style={styles.label}>Price</Text>
          <View style={styles.priceRow}>
            <Text style={styles.currency}>Rs.</Text>
            <TextInput
              style={styles.priceInput}
              placeholder="0.00"
              placeholderTextColor="#94A3B8"
              keyboardType="numeric"
              value={price}
              onChangeText={setPrice}
            />
          </View>

          <TouchableOpacity 
            style={[styles.submitBtn, (!name || !price) && { opacity: 0.5 }]} 
            onPress={handleAdd}
            disabled={!name || !price}>
            <Text style={styles.submitText}>+ Add to Cart</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalBg: { flex: 1, backgroundColor: 'rgba(15,23,42,0.5)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: '#FFF', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, paddingBottom: 40 },
  header: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 16 },
  iconBox: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#EFF6FF', alignItems: 'center', justifyContent: 'center' },
  iconText: { color: '#2563EB', fontSize: 24, fontWeight: '400' },
  closeBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 22, fontWeight: '800', color: '#0F172A', marginBottom: 6 },
  subtitle: { fontSize: 14, color: '#64748B', marginBottom: 24 },
  label: { fontSize: 13, fontWeight: '700', color: '#0F172A', marginBottom: 8 },
  input: { backgroundColor: '#FFF', borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 12, padding: 16, fontSize: 15, marginBottom: 16 },
  priceRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#93C5FD', borderRadius: 12, paddingLeft: 16, marginBottom: 24 },
  currency: { fontSize: 16, color: '#64748B', fontWeight: '600', marginRight: 8 },
  priceInput: { flex: 1, paddingVertical: 16, fontSize: 16, color: '#0F172A', fontWeight: '700' },
  submitBtn: { backgroundColor: '#60A5FA', borderRadius: 12, paddingVertical: 16, alignItems: 'center' },
  submitText: { color: '#FFF', fontSize: 16, fontWeight: '700' },
});