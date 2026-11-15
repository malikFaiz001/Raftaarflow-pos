// src/components/EditPricesModal.jsx
import React, { useState, useEffect } from 'react';
import {
  Modal, View, Text, TextInput, TouchableOpacity,
  ScrollView, StyleSheet
} from 'react-native';
import { formatMoney } from '../services/api';

export default function EditPricesModal({ visible, cart, onClose, onSave }) {
  const [localCart, setLocalCart] = useState({});

  useEffect(() => {
    if (visible) setLocalCart(JSON.parse(JSON.stringify(cart)));
  }, [visible, cart]);

  const handlePriceChange = (id, text) => {
    setLocalCart(prev => ({
      ...prev,
      [id]: { ...prev[id], finalPrice: parseFloat(text) || 0 }
    }));
  };

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={styles.modalBg}>
        <View style={styles.modalContent}>
          <View style={styles.header}>
            <Text style={styles.title}>Edit cart prices</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Text style={{ fontSize: 16 }}>✕</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.subtitle}>Set the final agreed sale price for this customer.</Text>

          <ScrollView style={{ maxHeight: 400, marginBottom: 16 }}>
            {Object.entries(localCart).map(([id, data]) => {
              const profit = data.finalPrice - Number(data.item.cost_price);
              return (
                <View key={id} style={styles.card}>
                  <View style={styles.cardTop}>
                    <View>
                      <Text style={styles.itemName}>{data.item.name}</Text>
                      <Text style={styles.itemSub}>Default {formatMoney(data.item.sale_price)} • Qty {data.qty}</Text>
                    </View>
                    <View style={styles.profitBadge}>
                      <Text style={styles.profitText}>Profit {formatMoney(profit)}</Text>
                    </View>
                  </View>
                  <View style={styles.priceRow}>
                    <Text style={styles.currency}>Rs.</Text>
                    <TextInput
                      style={styles.priceInput}
                      keyboardType="numeric"
                      value={String(data.finalPrice)}
                      onChangeText={(t) => handlePriceChange(id, t)}
                    />
                  </View>
                </View>
              );
            })}
          </ScrollView>

          <TouchableOpacity style={styles.submitBtn} onPress={() => onSave(localCart)}>
            <Text style={styles.submitText}>✓ Save Cart Prices</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalBg: { flex: 1, backgroundColor: 'rgba(15,23,42,0.5)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: '#FFF', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, paddingBottom: 40 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  title: { fontSize: 22, fontWeight: '800', color: '#0F172A' },
  closeBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center' },
  subtitle: { fontSize: 14, color: '#64748B', marginBottom: 20 },
  card: { borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 16, padding: 16, marginBottom: 12, backgroundColor: '#F8FAFC' },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 },
  itemName: { fontSize: 15, fontWeight: '700', color: '#0F172A' },
  itemSub: { fontSize: 12, color: '#64748B', marginTop: 4 },
  profitBadge: { backgroundColor: '#DCFCE7', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  profitText: { fontSize: 12, fontWeight: '700', color: '#16A34A' },
  priceRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 12, paddingLeft: 16, backgroundColor: '#FFF' },
  currency: { fontSize: 15, color: '#64748B', fontWeight: '600', marginRight: 8 },
  priceInput: { flex: 1, paddingVertical: 14, fontSize: 16, color: '#0F172A', fontWeight: '700' },
  submitBtn: { backgroundColor: '#2563EB', borderRadius: 12, paddingVertical: 16, alignItems: 'center' },
  submitText: { color: '#FFF', fontSize: 16, fontWeight: '700' },
});