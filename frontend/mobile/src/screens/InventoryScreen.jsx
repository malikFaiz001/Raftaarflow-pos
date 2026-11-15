// src/screens/InventoryScreen.jsx
import React, { useState, useCallback, useMemo } from 'react';
import {
  View, Text, StyleSheet, Pressable, TextInput, // Changed to Pressable
  FlatList, ActivityIndicator, Alert, Modal, KeyboardAvoidingView, Platform, ScrollView
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { productService, formatMoney } from '../services/api';

const getIcon = (category) => {
  switch (category?.toLowerCase()) {
    case 'mobile': return '🔌';
    case 'pharmacy': return '💊';
    default: return '🏷️';
  }
};

const initialFormState = {
  name: '', category: '', stock: '0', cost_price: '', sale_price: ''
};

export default function InventoryScreen() {
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [formData, setFormData] = useState(initialFormState);
  const [isSaving, setIsSaving] = useState(false);

  const fetchProducts = async () => {
    try {
      const data = await productService.getProducts();
      setProducts(data);
    } catch (e) {
      Alert.alert('Connection Error', e.message);
    } finally {
      setLoading(false);
    }
  };

  useFocusEffect(
    useCallback(() => {
      fetchProducts();
    }, [])
  );

  const stats = useMemo(() => {
    let units = 0, value = 0, lowStock = 0;
    products.forEach(p => {
      units += p.stock;
      value += p.stock * Number(p.cost_price);
      if (p.stock <= (p.min_stock || 0)) lowStock++;
    });
    return { units, value, lowStock, active: products.length };
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.toLowerCase().trim();
    if (!q) return products;
    return products.filter(p => 
      p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q)
    );
  }, [products, search]);

  const handleStockChange = async (product, delta) => {
    const newStock = Math.max(0, product.stock + delta);
    if (newStock === product.stock) return;

    setProducts(prev => prev.map(p => p.id === product.id ? { ...p, stock: newStock } : p));

    try {
      await productService.updateStock(product.id, newStock);
    } catch (e) {
      setProducts(prev => prev.map(p => p.id === product.id ? { ...p, stock: product.stock } : p));
      Alert.alert('Update failed', e.message);
    }
  };

  const handleAddProduct = async () => {
    const { name, category, stock, cost_price, sale_price } = formData;
    
    if (!name.trim()) return Alert.alert('Missing Field', 'Product name is required.');
    if (!sale_price) return Alert.alert('Missing Field', 'Default sale price is required.');

    setIsSaving(true);
    try {
      await productService.createProduct({
        name: name.trim(), 
        sku: `SKU-${Date.now().toString().slice(-6)}`,
        category: category.trim() || 'General',
        cost_price: Number(cost_price) || 0,
        sale_price: Number(sale_price) || 0,
        stock: Number(stock) || 0,
        min_stock: 5 
      });
      
      setIsAddModalOpen(false);
      setFormData(initialFormState);
      fetchProducts(); 
      Alert.alert('Success', 'Product added to inventory!');
    } catch (e) {
      Alert.alert('Could not add product', e.message);
      // Note: Modal stays open on error so you don't lose your typed data
    } finally {
      setIsSaving(false);
    }
  };

  const renderHeader = () => (
    <View style={styles.headerContainer}>
      <View style={styles.titleSection}>
        <Text style={styles.sectionEyebrow}>STOCK CONTROL</Text>
        <Text style={styles.sectionTitle}>Inventory</Text>
        <Text style={styles.sectionDesc}>Track stock levels and add new products to your register.</Text>
      </View>

      {/* CHANGED TO PRESSABLE */}
      <Pressable 
        style={({ pressed }) => [styles.addBtn, pressed && { opacity: 0.8 }]} 
        onPress={() => setIsAddModalOpen(true)}
      >
        <Text style={styles.addBtnText}>+ Add Inventory</Text>
      </Pressable>

      <View style={styles.card}>
        <View style={[styles.iconBox, { backgroundColor: '#EFF6FF' }]}><Text style={{ fontSize: 20 }}>🧊</Text></View>
        <Text style={styles.cardLabel}>Total stock units</Text>
        <Text style={styles.cardValue}>{stats.units}</Text>
        <Text style={styles.cardSub}>{stats.active} active products</Text>
      </View>

      <View style={styles.card}>
        <View style={[styles.iconBox, { backgroundColor: '#F3E8FF' }]}><Text style={{ fontSize: 20 }}>📦</Text></View>
        <Text style={styles.cardLabel}>Inventory value</Text>
        <Text style={styles.cardValue}>{formatMoney(stats.value)}</Text>
        <Text style={styles.cardSub}>At purchase cost</Text>
      </View>

      <View style={styles.card}>
        <View style={[styles.iconBox, { backgroundColor: '#FEE2E2' }]}><Text style={{ fontSize: 20 }}>📈</Text></View>
        <Text style={styles.cardLabel}>Low stock items</Text>
        <Text style={styles.cardValue}>{stats.lowStock}</Text>
        <Text style={styles.cardSub}>Needs attention</Text>
      </View>

      <View style={styles.listHeader}>
        <Text style={styles.listTitle}>All products</Text>
        <Text style={styles.listSub}>Adjust quantities as new stock arrives.</Text>
        <View style={styles.searchBar}>
          <Text style={{ fontSize: 16, color: '#94A3B8' }}>🔍</Text>
          <TextInput
            style={styles.searchInput}
            placeholder="Search inventory"
            placeholderTextColor="#94A3B8"
            value={search}
            onChangeText={setSearch}
          />
        </View>
      </View>
    </View>
  );

  const renderItem = ({ item }) => (
    <View style={styles.itemRow}>
      <View style={styles.itemLeft}>
        <View style={styles.itemIconBox}>
          <Text style={{ fontSize: 20 }}>{getIcon(item.category)}</Text>
        </View>
        <View style={styles.itemInfo}>
          <Text style={styles.itemName} numberOfLines={1}>{item.name}</Text>
          <Text style={styles.itemMeta} numberOfLines={1}>SKU: {item.sku} • {item.category}</Text>
          <Text style={styles.itemPrice} numberOfLines={1}>
            Cost {formatMoney(item.cost_price)} • Sale {formatMoney(item.sale_price)}
          </Text>
        </View>
      </View>

      <View style={styles.stepper}>
        <Pressable style={styles.stepBtn} onPress={() => handleStockChange(item, -1)}>
          <Text style={styles.stepBtnText}>−</Text>
        </Pressable>
        <Text style={styles.stepQty}>{item.stock}</Text>
        <Pressable style={styles.stepBtn} onPress={() => handleStockChange(item, 1)}>
          <Text style={styles.stepBtnText}>+</Text>
        </Pressable>
      </View>
    </View>
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      
      <View style={styles.appHeader}>
        <View style={styles.appHeaderLeft}>
          <View style={styles.logoBox}><Text style={{ fontSize: 20, color: '#FFF' }}>🧾</Text></View>
          <View>
            <Text style={styles.appHeaderTitle}>LumaPOS</Text>
            <Text style={styles.appHeaderSubtitle}>REGISTER 01</Text>
          </View>
        </View>
        <Pressable style={styles.profileBtn}><Text style={{ fontSize: 18 }}>👤</Text></Pressable>
      </View>

      {loading ? (
        <ActivityIndicator style={{ marginTop: 40 }} color="#2563EB" />
      ) : (
        <FlatList
          data={filteredProducts}
          keyExtractor={item => String(item.id)}
          renderItem={renderItem}
          ListHeaderComponent={renderHeader} 
          contentContainerStyle={styles.listContainer}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled" 
        />
      )}

      {/* ADDED statusBarTranslucent and presentationStyle for Android reliability */}
      <Modal 
        visible={isAddModalOpen} 
        animationType="slide" 
        transparent={false}
        statusBarTranslucent={true}
        presentationStyle="overFullScreen"
        onRequestClose={() => setIsAddModalOpen(false)}
      >
        <SafeAreaView style={styles.modalContainer}>
          <KeyboardAvoidingView 
            behavior={Platform.OS === 'ios' ? 'padding' : undefined} 
            style={{ flex: 1 }}
          >
            <ScrollView 
              contentContainerStyle={styles.modalScrollContent} 
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              
              <View style={styles.modalHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.modalTitle}>Add Inventory Item</Text>
                  <Text style={styles.modalSubtitle}>Create a product and set its opening stock.</Text>
                </View>
                <Pressable onPress={() => setIsAddModalOpen(false)} style={styles.closeBtn}>
                  <Text style={{ fontSize: 18, color: '#64748B' }}>✕</Text>
                </Pressable>
              </View>

              <Text style={styles.label}>Product name</Text>
              <TextInput 
                style={styles.input} 
                placeholder="e.g. Fast charging cable" 
                placeholderTextColor="#94A3B8"
                value={formData.name} 
                onChangeText={t => setFormData({ ...formData, name: t })} 
              />

              <Text style={styles.label}>Category</Text>
              <TextInput 
                style={styles.input} 
                placeholder="Type any category, e.g. Cosmetics" 
                placeholderTextColor="#94A3B8"
                value={formData.category} 
                onChangeText={t => setFormData({ ...formData, category: t })} 
              />
              <Text style={styles.helperText}>Create any category you need, or choose an existing one.</Text>

              <Text style={styles.label}>Opening stock</Text>
              <TextInput 
                style={styles.input} 
                placeholder="0" 
                placeholderTextColor="#94A3B8"
                keyboardType="numeric" 
                value={formData.stock} 
                onChangeText={t => setFormData({ ...formData, stock: t })} 
              />

              <Text style={styles.label}>Purchase price</Text>
              <View style={styles.priceInputRow}>
                <Text style={styles.currencyPrefix}>Rs.</Text>
                <TextInput 
                  style={styles.priceInput} 
                  placeholder="Cost" 
                  placeholderTextColor="#94A3B8"
                  keyboardType="numeric" 
                  value={formData.cost_price} 
                  onChangeText={t => setFormData({ ...formData, cost_price: t })} 
                />
              </View>

              <Text style={styles.label}>Default sale price</Text>
              <View style={styles.priceInputRow}>
                <Text style={styles.currencyPrefix}>Rs.</Text>
                <TextInput 
                  style={styles.priceInput} 
                  placeholder="0" 
                  placeholderTextColor="#94A3B8"
                  keyboardType="numeric" 
                  value={formData.sale_price} 
                  onChangeText={t => setFormData({ ...formData, sale_price: t })} 
                />
              </View>

              <Pressable 
                style={({ pressed }) => [styles.submitBtn, (isSaving || pressed) && { opacity: 0.7 }]} 
                onPress={handleAddProduct} 
                disabled={isSaving}
              >
                <Text style={styles.submitBtnText}>
                  {isSaving ? 'Saving to Database...' : '+ Add to Inventory'}
                </Text>
              </Pressable>

            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>

    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F8FAFC' },
  listContainer: { paddingBottom: 24 },
  
  appHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#E2E8F0' },
  appHeaderLeft: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  logoBox: { width: 44, height: 44, borderRadius: 12, backgroundColor: '#2563EB', alignItems: 'center', justifyContent: 'center' },
  appHeaderTitle: { fontSize: 18, fontWeight: '800', color: '#0F172A' },
  appHeaderSubtitle: { fontSize: 11, fontWeight: '700', color: '#94A3B8', letterSpacing: 1 },
  profileBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#E2E8F0' },

  headerContainer: { padding: 16 },
  titleSection: { marginBottom: 16 },
  sectionEyebrow: { fontSize: 12, fontWeight: '800', color: '#2563EB', letterSpacing: 0.5, marginBottom: 4 },
  sectionTitle: { fontSize: 26, fontWeight: '800', color: '#0F172A', marginBottom: 6 },
  sectionDesc: { fontSize: 14, color: '#64748B', lineHeight: 20 },

  addBtn: { backgroundColor: '#2563EB', borderRadius: 14, paddingVertical: 16, alignItems: 'center', marginBottom: 20 },
  addBtnText: { color: '#FFF', fontSize: 16, fontWeight: '700' },

  card: { backgroundColor: '#FFF', borderRadius: 16, padding: 20, marginBottom: 16, borderWidth: 1, borderColor: '#E2E8F0' },
  iconBox: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  cardLabel: { fontSize: 13, fontWeight: '600', color: '#64748B', marginBottom: 4 },
  cardValue: { fontSize: 26, fontWeight: '800', color: '#0F172A', marginBottom: 6 },
  cardSub: { fontSize: 12, color: '#94A3B8' },

  listHeader: { marginTop: 10, marginBottom: 16 },
  listTitle: { fontSize: 18, fontWeight: '800', color: '#0F172A', marginBottom: 4 },
  listSub: { fontSize: 13, color: '#64748B', marginBottom: 12 },
  searchBar: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#FFF', borderRadius: 12, paddingHorizontal: 14, height: 48, borderWidth: 1, borderColor: '#E2E8F0' },
  searchInput: { flex: 1, marginLeft: 8, fontSize: 15, color: '#0F172A' },

  itemRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#FFF', padding: 16, marginHorizontal: 16, marginBottom: 8, borderRadius: 12, borderWidth: 1, borderColor: '#E2E8F0' },
  itemLeft: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  itemIconBox: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#F8FAFC', alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  itemInfo: { flex: 1 },
  itemName: { fontSize: 15, fontWeight: '700', color: '#0F172A', marginBottom: 2 },
  itemMeta: { fontSize: 12, color: '#94A3B8', marginBottom: 4 },
  itemPrice: { fontSize: 11, color: '#64748B' },

  stepper: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 10, padding: 4, backgroundColor: '#FFF' },
  stepBtn: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  stepBtnText: { fontSize: 18, fontWeight: '600', color: '#2563EB' },
  stepQty: { fontSize: 14, fontWeight: '700', color: '#0F172A', width: 32, textAlign: 'center' },

  modalContainer: { flex: 1, backgroundColor: '#FFFFFF' },
  modalScrollContent: { padding: 24, paddingBottom: 60 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 },
  modalTitle: { fontSize: 24, fontWeight: '800', color: '#0F172A', marginBottom: 6 },
  modalSubtitle: { fontSize: 14, color: '#64748B', lineHeight: 20 },
  closeBtn: { padding: 8, backgroundColor: '#F1F5F9', borderRadius: 20, marginLeft: 10 },
  label: { fontSize: 14, fontWeight: '700', color: '#0F172A', marginBottom: 8, marginTop: 8 },
  input: { backgroundColor: '#FFF', borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 12, padding: 16, fontSize: 15, color: '#0F172A', marginBottom: 8 },
  helperText: { fontSize: 12, color: '#64748B', marginBottom: 16 },
  priceInputRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 12, paddingHorizontal: 16, marginBottom: 16, backgroundColor: '#FFF' },
  currencyPrefix: { fontSize: 15, fontWeight: '700', color: '#64748B', marginRight: 8 },
  priceInput: { flex: 1, paddingVertical: 16, fontSize: 15, color: '#0F172A' },
  submitBtn: { backgroundColor: '#60A5FA', borderRadius: 14, paddingVertical: 18, alignItems: 'center', marginTop: 16 },
  submitBtnText: { color: '#FFF', fontSize: 16, fontWeight: '700' },
});