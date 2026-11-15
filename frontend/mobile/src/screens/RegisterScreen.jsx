// src/screens/RegisterScreen.jsx
import React, { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import {
  ActivityIndicator, Alert, FlatList, StyleSheet,
  Text, TextInput, TouchableOpacity, View, ScrollView,
  Animated, Easing
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { productService, checkoutService, formatMoney } from '../services/api';
import CustomItemModal from '../components/CustomItemModal';
import EditPricesModal from '../components/EditPricesModal';

const CATEGORIES = ['All', 'Mobile', 'Pharmacy', 'General'];

// --- NEW: Running Announcement Component ---
const RunningAnnouncement = () => {
  const scrollAnim = useRef(new Animated.Value(0)).current;
  const [textWidth, setTextWidth] = useState(0);
  const [containerWidth, setContainerWidth] = useState(0);

  useEffect(() => {
    if (textWidth > 0 && containerWidth > 0) {
      // Start off-screen to the right
      scrollAnim.setValue(containerWidth); 
      
      Animated.loop(
        Animated.timing(scrollAnim, {
          toValue: -textWidth, // Move completely off-screen to the left
          duration: 15000, // Speed: higher number = slower scroll
          easing: Easing.linear,
          useNativeDriver: true,
        })
      ).start();
    }
  }, [textWidth, containerWidth, scrollAnim]);

  return (
    <View 
      style={styles.marqueeContainer} 
      onLayout={(e) => setContainerWidth(e.nativeEvent.layout.width)}
    >
      <Animated.View style={{ transform: [{ translateX: scrollAnim }] }}>
        <Text 
          style={styles.marqueeText} 
          onLayout={(e) => setTextWidth(e.nativeEvent.layout.width)}
          numberOfLines={1}
        >
          📢Project by Bitneka.Contact for the setup. Now on 03438613477.
        </Text>
      </Animated.View>
    </View>
  );
};

export default function RegisterScreen({ navigation }) {
  const [products, setProducts] = useState([]);
  const [category, setCategory] = useState('All');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);

  // Cart State: { [id]: { item, qty, finalPrice } }
  const [cart, setCart] = useState({});

  // Modals
  const [showCustomModal, setShowCustomModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);

  const loadProducts = useCallback(async () => {
    try {
      const data = await productService.getProducts();
      setProducts(data);
    } catch (e) {
      Alert.alert('Error', e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  const visibleProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products.filter(
      p =>
        (category === 'All' || p.category === category) &&
        (!q || p.name.toLowerCase().includes(q)),
    );
  }, [products, category, query]);

  // Cart Calculations
  const { totalItems, totalPrice } = useMemo(() => {
    let items = 0;
    let price = 0;
    Object.values(cart).forEach(({ qty, finalPrice }) => {
      items += qty;
      price += qty * finalPrice;
    });
    return { totalItems: items, totalPrice: price };
  }, [cart]);

  const updateQty = (product, delta) => {
    setCart(prev => {
      const current = prev[product.id] || { item: product, qty: 0, finalPrice: Number(product.sale_price) };
      const nextQty = Math.max(0, current.qty + delta);

      if (nextQty === 0) {
        const next = { ...prev };
        delete next[product.id];
        return next;
      }

      if (nextQty > product.stock) {
        Alert.alert('Stock limit', `Only ${product.stock} available.`);
        return prev;
      }

      return { ...prev, [product.id]: { ...current, qty: nextQty } };
    });
  };

  const addCustomItem = ({ name, price }) => {
    const customId = `custom_${Date.now()}`;
    setCart(prev => ({
      ...prev,
      [customId]: {
        item: { id: customId, name, cost_price: 0, sale_price: price },
        qty: 1,
        finalPrice: price,
      },
    }));
    setShowCustomModal(false);
  };

  const handleCheckout = async () => {
    if (totalItems === 0) return;
    try {
      await checkoutService.processCheckout(totalPrice, totalItems);
      setCart({});
      Alert.alert('Success', 'Sale completed successfully!');
    } catch (e) {
      Alert.alert('Checkout failed', e.message);
    }
  };

  const renderProduct = ({ item }) => {
    const inCart = cart[item.id]?.qty || 0;
    const outOfStock = item.stock <= 0;

    return (
      <View style={styles.card}>
        <View style={styles.cardTop}>
          <View style={styles.iconPlaceholder}>
            <Text style={{ fontSize: 20 }}>📦</Text>
          </View>
          <View style={styles.stockBadge}>
            <Text style={styles.stockText}>{item.stock} IN STOCK</Text>
          </View>
        </View>
        <Text style={styles.cardName} numberOfLines={2}>{item.name}</Text>
        <View style={styles.cardBottom}>
          <Text style={styles.price}>{formatMoney(item.sale_price)}</Text>

          {inCart > 0 ? (
            <View style={styles.qtyControl}>
              <TouchableOpacity onPress={() => updateQty(item, -1)} style={styles.qtyBtn}>
                <Text style={styles.qtyBtnText}>−</Text>
              </TouchableOpacity>
              <Text style={styles.qtyText}>{inCart}</Text>
              <TouchableOpacity onPress={() => updateQty(item, 1)} style={styles.qtyBtn}>
                <Text style={styles.qtyBtnText}>+</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity
              style={[styles.addBtn, outOfStock && { opacity: 0.5 }]}
              onPress={() => updateQty(item, 1)}
              disabled={outOfStock}>
              <Text style={styles.addBtnText}>+</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <View style={styles.logoBox}><Text style={{ fontSize: 20, color: '#FFF' }}>🧾</Text></View>
          <View>
            <Text style={styles.headerTitle}>LumaPOS</Text>
            <Text style={styles.headerSubtitle}>REGISTER 01</Text>
          </View>
        </View>
        
        <TouchableOpacity style={styles.profileBtn} onPress={() => navigation.navigate('Profile')}>
          <Text style={{ fontSize: 18 }}>👤</Text>
        </TouchableOpacity>
      </View>

      {/* NEW: Running Announcement */}
      <RunningAnnouncement />

      <View style={styles.topSection}>
        <Text style={styles.newTransText}>NEW TRANSACTION</Text>
        <Text style={styles.selectProdText}>Select products</Text>

        <View style={styles.searchContainer}>
          <Text style={{ fontSize: 16, color: '#94A3B8' }}>🔍</Text>
          <TextInput
            style={styles.searchInput}
            placeholder="Search products by name"
            placeholderTextColor="#94A3B8"
            value={query}
            onChangeText={setQuery}
          />
          <Text style={{ fontSize: 18, color: '#2563EB', fontWeight: '800' }}>|||</Text>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.catScroll}>
          {CATEGORIES.map(c => (
            <TouchableOpacity
              key={c}
              style={[styles.catPill, c === category && styles.catPillActive]}
              onPress={() => setCategory(c)}>
              <Text style={[styles.catText, c === category && styles.catTextActive]}>{c}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      <View style={styles.contentContainer}>
        {loading ? (
          <ActivityIndicator style={{ marginTop: 40 }} color="#2563EB" />
        ) : (
          <FlatList
            data={visibleProducts}
            keyExtractor={item => String(item.id)}
            numColumns={2}
            renderItem={renderProduct}
            contentContainerStyle={styles.list}
            columnWrapperStyle={styles.row}
            showsVerticalScrollIndicator={false}
          />
        )}
      </View>

      {/* Action Buttons */}
      <View style={styles.actionRow}>
        <TouchableOpacity style={styles.customBtn} onPress={() => setShowCustomModal(true)}>
          <Text style={styles.customBtnText}>+ Custom Item</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.editBtn} onPress={() => setShowEditModal(true)} disabled={totalItems === 0}>
          <Text style={styles.editBtnText}>📝 Edit Cart Prices</Text>
        </TouchableOpacity>
      </View>

      {/* Sticky Checkout Bar */}
      <View style={styles.checkoutBar}>
        <TouchableOpacity
          style={[styles.checkoutBtn, totalItems === 0 && { opacity: 0.7 }]}
          onPress={handleCheckout}
          disabled={totalItems === 0}>
          <View>
            <Text style={styles.checkoutItems}>{totalItems} items</Text>
            <Text style={styles.checkoutText}>Proceed to Checkout</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={styles.checkoutPrice}>{formatMoney(totalPrice)}</Text>
            <Text style={styles.checkoutArrow}> 〉</Text>
          </View>
        </TouchableOpacity>
      </View>

      <CustomItemModal visible={showCustomModal} onClose={() => setShowCustomModal(false)} onAdd={addCustomItem} />
      <EditPricesModal visible={showEditModal} cart={cart} onClose={() => setShowEditModal(false)} onSave={(c) => { setCart(c); setShowEditModal(false); }} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F8FAFC' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#E2E8F0' },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  logoBox: { width: 44, height: 44, borderRadius: 12, backgroundColor: '#2563EB', alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 18, fontWeight: '800', color: '#0F172A' },
  headerSubtitle: { fontSize: 11, fontWeight: '700', color: '#94A3B8', letterSpacing: 1 },
  profileBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#E2E8F0' },
  
  // New Marquee Styles
  marqueeContainer: { 
    backgroundColor: '#EFF6FF', 
    paddingVertical: 6, 
    borderBottomWidth: 1, 
    borderBottomColor: '#DBEAFE',
    overflow: 'hidden',
    flexDirection: 'row'
  },
  marqueeText: { 
    color: '#1E40AF', 
    fontSize: 12, 
    fontWeight: '600',
  },

  topSection: { padding: 16, backgroundColor: '#F8FAFC' },
  newTransText: { fontSize: 12, fontWeight: '800', color: '#2563EB', letterSpacing: 0.5, marginBottom: 4 },
  selectProdText: { fontSize: 24, fontWeight: '800', color: '#0F172A', marginBottom: 16 },
  searchContainer: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#FFF', borderRadius: 12, paddingHorizontal: 12, height: 50, borderWidth: 1, borderColor: '#E2E8F0', marginBottom: 16 },
  searchInput: { flex: 1, marginLeft: 8, fontSize: 15, color: '#0F172A' },
  catScroll: { marginBottom: 4 },
  catPill: { paddingHorizontal: 20, paddingVertical: 10, borderRadius: 999, backgroundColor: '#FFF', borderWidth: 1, borderColor: '#E2E8F0', marginRight: 8 },
  catPillActive: { backgroundColor: '#2563EB', borderColor: '#2563EB' },
  catText: { fontSize: 14, fontWeight: '600', color: '#475569' },
  catTextActive: { color: '#FFF' },
  
  contentContainer: { flex: 1 },
  
  list: { paddingHorizontal: 16, paddingBottom: 16, gap: 12 },
  row: { gap: 12 },
  card: { flex: 1, backgroundColor: '#FFF', borderRadius: 16, padding: 12, borderWidth: 1, borderColor: '#E2E8F0' },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 },
  iconPlaceholder: { width: 44, height: 44, borderRadius: 12, backgroundColor: '#EFF6FF', alignItems: 'center', justifyContent: 'center' },
  stockBadge: { backgroundColor: '#F1F5F9', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
  stockText: { fontSize: 9, fontWeight: '700', color: '#64748B' },
  cardName: { fontSize: 14, fontWeight: '700', color: '#0F172A', marginBottom: 12, minHeight: 40 },
  cardBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  price: { fontSize: 14, fontWeight: '800', color: '#0F172A' },
  addBtn: { width: 32, height: 32, borderRadius: 10, backgroundColor: '#2563EB', alignItems: 'center', justifyContent: 'center' },
  addBtnText: { color: '#FFF', fontSize: 20, fontWeight: '600', marginTop: -2 },
  qtyControl: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#EFF6FF', borderRadius: 10, padding: 4 },
  qtyBtn: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  qtyBtnText: { color: '#2563EB', fontSize: 16, fontWeight: '700' },
  qtyText: { fontSize: 13, fontWeight: '700', color: '#2563EB', marginHorizontal: 8 },
  actionRow: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingBottom: 12, backgroundColor: '#F8FAFC' },
  customBtn: { flex: 1, paddingVertical: 14, borderRadius: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: '#2563EB', backgroundColor: '#EFF6FF', alignItems: 'center' },
  customBtnText: { fontSize: 13, fontWeight: '700', color: '#2563EB' },
  editBtn: { flex: 1, paddingVertical: 14, borderRadius: 12, borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#FFF', alignItems: 'center' },
  editBtnText: { fontSize: 13, fontWeight: '700', color: '#0F172A' },
  checkoutBar: { padding: 16, backgroundColor: '#FFF', borderTopWidth: 1, borderTopColor: '#E2E8F0' },
  checkoutBtn: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#2563EB', borderRadius: 14, padding: 16 },
  checkoutItems: { fontSize: 12, color: '#DBEAFE', marginBottom: 2 },
  checkoutText: { fontSize: 16, fontWeight: '800', color: '#FFF' },
  checkoutPrice: { fontSize: 16, fontWeight: '800', color: '#FFF' },
  checkoutArrow: { fontSize: 16, color: '#FFF', marginLeft: 4 },
});