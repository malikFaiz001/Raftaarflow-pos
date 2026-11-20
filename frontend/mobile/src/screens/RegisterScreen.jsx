// src/screens/RegisterScreen.jsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  ScrollView,
  Modal,
  ActivityIndicator,
} from 'react-native';
import Toast from 'react-native-toast-message';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { productService, checkoutService, categoryService, formatMoney, api } from '../services/api';
import { mapApiError } from '../services/apiError';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../theme/ThemeContext';
import { generateUUIDv4 } from '../utils/uuid';
import AppHeader from '../components/AppHeader';
import SkeletonCard from '../components/SkeletonCard';
import RaftarFlowLogo from '../components/RaftarFlowLogo';
import CustomItemModal from '../components/CustomItemModal';
import EditPricesModal from '../components/EditPricesModal';
import { SyncStatusBar } from '../components/SyncStatusBar';
import { CashDrawerModal } from '../components/CashDrawerModal';
import { offlineDb } from '../services/offlineDb';

export default function RegisterScreen({ navigation }) {
  const { cashier } = useAuth();
  const { colors, resolvedMode } = useTheme();
  const isDark = resolvedMode === 'dark';

  const [categories, setCategories] = useState([]);
  const [products, setProducts] = useState([]);
  const [category, setCategory] = useState('All');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Cart State: { [id]: { item, qty, finalPrice } }
  const [cart, setCart] = useState({});

  // Idempotency key state: lazy lifecycle (null when idle; generated on checkout attempt)
  const [idempotencyKey, setIdempotencyKey] = useState(null);

  // Shop settings for print preview
  const [shopSettings, setShopSettings] = useState({
    shop_name: 'NORTHSTAR RETAIL',
    shop_address: '85 Main Boulevard, Lahore',
    phone_number: '+92 300 123 4567',
    tax_info: 'NTN 2048849-1',
  });

  // Modals & Cash Drawer
  const [showCustomModal, setShowCustomModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [showCashDrawerModal, setShowCashDrawerModal] = useState(false);
  const [cashReceived, setCashReceived] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Completed sale confirmation modal
  const [completedSale, setCompletedSale] = useState(null);

  // Restore persistent cart on mount
  useEffect(() => {
    (async () => {
      await offlineDb.initialize();
      const saved = offlineDb.getSavedCart();
      if (saved && Array.isArray(saved) && saved.length > 0) {
        const restored = {};
        saved.forEach((c) => {
          if (c && c.item && c.item.id) {
            restored[c.item.id] = c;
          }
        });
        setCart(restored);
      }
    })();
  }, []);

  // Persist cart whenever it changes
  useEffect(() => {
    offlineDb.saveCart(Object.values(cart));
  }, [cart]);

  const loadProducts = useCallback(async () => {
    try {
      const data = await productService.getProducts();
      setProducts(data);
      offlineDb.cacheCatalog(data, categories);
    } catch (e) {
      const cached = offlineDb.getCachedProducts();
      if (cached && cached.length > 0) {
        setProducts(cached);
        Toast.show({ type: 'info', text1: 'Offline Mode', text2: 'Loaded cached product catalog.' });
      } else {
        Toast.show({ type: 'error', text1: 'Error', text2: mapApiError(e).userMessage });
      }
    } finally {
      setLoading(false);
    }
  }, [categories]);

  const loadCategories = useCallback(async () => {
    try {
      const data = await categoryService.getCategories();
      setCategories(data);
    } catch (e) {
      console.warn('Could not load categories:', e.message);
    }
  }, []);

  const loadSettings = useCallback(async () => {
    try {
      const { data } = await api.get('/settings');
      if (data?.shop_name) {
        setShopSettings({
          shop_name: data.shop_name,
          shop_address: data.shop_address || '85 Main Boulevard, Lahore',
          phone_number: data.phone_number || '+92 300 123 4567',
          tax_info: data.tax_info || 'NTN 2048849-1',
        });
      }
    } catch (e) {
      // Fallback default Northstar settings already present; surface failure in dev diagnostics
      if (typeof __DEV__ !== 'undefined' && __DEV__ && typeof console !== 'undefined') {
        console.warn(
          '[Raftaar Flow] Register: failed to load settings, using defaults: ' +
            mapApiError(e).userMessage,
        );
      }
    }
  }, []);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.allSettled([loadProducts(), loadCategories(), loadSettings()]);
    } finally {
      setRefreshing(false);
    }
  }, [loadProducts, loadCategories, loadSettings]);

  // Synchronize products, categories and store settings whenever Register is focused
  useFocusEffect(
    useCallback(() => {
      loadProducts();
      if (cashier) {
        loadCategories();
        loadSettings();
      }
    }, [cashier, loadProducts, loadCategories, loadSettings])
  );

  useEffect(() => {
    if (!cashier) return;
    loadCategories();
    loadSettings();
  }, [cashier, loadCategories, loadSettings]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  const visibleProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products.filter((p) => {
      const matchCat =
        category === 'All' ||
        (typeof p.category_id === 'number' && p.category_id === parseInt(category, 10)) ||
        (typeof p.category === 'string' && p.category === category);
      const matchQuery =
        !q ||
        p.name.toLowerCase().includes(q) ||
        (p.sku && p.sku.toLowerCase().includes(q));
      return matchCat && matchQuery;
    });
  }, [products, category, query]);

  // Cart Calculations
  const { totalItems, totalPrice, totalProfit } = useMemo(() => {
    let items = 0;
    let price = 0;
    let cost = 0;
    Object.values(cart).forEach(({ item, qty, finalPrice }) => {
      items += qty;
      price += qty * finalPrice;
      const unitCost = Number(item.cost_price || 0);
      cost += qty * unitCost;
    });
    return {
      totalItems: items,
      totalPrice: price,
      totalProfit: Math.max(0, price - cost),
    };
  }, [cart]);

  // Cart Mutation Handlers (Invalidate idempotency key when cart changes; key regenerated on checkout)
  const updateQty = (product, delta) => {
    if (idempotencyKey) setIdempotencyKey(null);
    setCart((prev) => {
      const current = prev[product.id] || {
        item: product,
        qty: 0,
        finalPrice: Number(product.sale_price),
      };
      const nextQty = Math.max(0, current.qty + delta);

      if (nextQty === 0) {
        const next = { ...prev };
        delete next[product.id];
        return next;
      }

      if (nextQty > product.stock) {
        Toast.show({ type: 'error', text1: 'Stock limit', text2: `Only ${product.stock} available.` });
        return prev;
      }

      return { ...prev, [product.id]: { ...current, qty: nextQty } };
    });
  };

  const addCustomItem = ({ name, price }) => {
    if (idempotencyKey) setIdempotencyKey(null);
    const customId = `custom_${Date.now()}`;
    setCart((prev) => ({
      ...prev,
      [customId]: {
        item: { id: customId, name, cost_price: 0, sale_price: price, is_custom: true },
        qty: 1,
        finalPrice: price,
      },
    }));
    setShowCustomModal(false);
  };

  const handleOpenCheckout = () => {
    if (totalItems === 0) return;
    if (!idempotencyKey) {
      setIdempotencyKey(generateUUIDv4());
    }
    setShowConfirmModal(true);
  };

  const executeCheckout = async () => {
    if (totalItems === 0 || isSubmitting) return;

    setIsSubmitting(true);
    try {
      const activeKey = idempotencyKey || generateUUIDv4();
      if (!idempotencyKey) {
        setIdempotencyKey(activeKey);
      }

      const itemsPayload = Object.values(cart).map(({ item, qty, finalPrice }) => {
        const isCustom = item.is_custom || String(item.id).startsWith('custom_');
        return {
          product_id: isCustom ? null : parseInt(item.id, 10),
          item_name: item.name.trim(),
          quantity: qty,
          unit_sale_price: Number(finalPrice).toFixed(2),
          unit_cost_price: null,
          cost_unknown: isCustom,
          is_custom: isCustom,
        };
      });

      const receivedNum = cashReceived ? parseFloat(cashReceived) : totalPrice;
      const changeDue = Math.max(0, receivedNum - totalPrice);

      const payload = {
        idempotency_key: activeKey,
        items: itemsPayload,
        payment_method: 'cash',
        total_amount: Number(totalPrice).toFixed(2),
        items_count: totalItems,
        cash_received: Number(receivedNum).toFixed(2),
        change_due: Number(changeDue).toFixed(2),
      };

      let result;
      try {
        result = await checkoutService.processCheckout(payload);
      } catch (networkErr) {
        // Offline resilience (OFF-03): queue transaction in durable local outbox
        const isOffline =
          !networkErr?.status ||
          networkErr?.status === 0 ||
          networkErr?.code === 'ECONNABORTED' ||
          networkErr?.message === 'Network Error';

        if (isOffline) {
          await offlineDb.enqueueOutbox('CHECKOUT', payload);
          result = {
            id: `offline_${Date.now()}`,
            sale_number: `OFFLINE-${activeKey.slice(0, 8).toUpperCase()}`,
            total_amount: payload.total_amount,
            status: 'queued_offline',
            cash_received: payload.cash_received,
            change_due: payload.change_due,
            items_count: totalItems,
            created_at: new Date().toISOString(),
          };
          Toast.show({
            type: 'info',
            text1: 'Saved Offline',
            text2: 'Receipt recorded offline. Will sync when reconnected.',
          });
        } else {
          throw networkErr;
        }
      }

      // On successful completion
      setShowConfirmModal(false);
      setCompletedSale({
        ...result,
        items: Object.values(cart),
      });

      // Clear cart ONLY on confirmed success
      await offlineDb.clearCart();
      setCart({});
      setCashReceived('');
      // Reset key so next sale generates a fresh one
      setIdempotencyKey(null);
      // Refresh inventory stock levels
      loadProducts();
    } catch (e) {
      // Preserve key on error so retry uses identical idempotency key
      Toast.show({ type: 'error', text1: 'Checkout Failed', text2: mapApiError(e).userMessage });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Barcode search / scan handler
  const handleBarcodeScanOrSubmit = (code) => {
    const rawCode = (code || query || '').trim();
    if (!rawCode) return;
    const match = products.find(
      (p) =>
        (p.sku && p.sku.toLowerCase() === rawCode.toLowerCase()) ||
        (p.barcode && p.barcode.toLowerCase() === rawCode.toLowerCase())
    );
    if (match) {
      if (match.stock <= 0) {
        Toast.show({ type: 'error', text1: 'Out of Stock', text2: `${match.name} is currently out of stock.` });
      } else {
        updateQty(match, 1);
        setQuery('');
        Toast.show({ type: 'success', text1: 'Item Added', text2: `${match.name} added to cart.` });
      }
    } else {
      Toast.show({ type: 'info', text1: 'Item Not Found', text2: `No product found matching code: "${rawCode}".` });
    }
  };

  // Helper for product icon & badge styling to match Figma screens
  const getProductBadge = (item) => {
    const name = (item.name || '').toLowerCase();
    const cat = (item.category || '').toLowerCase();
    if (name.includes('charger') || name.includes('usb') || name.includes('cable')) {
      return { icon: '🔌', bg: isDark ? '#132B2B' : '#ECFDF5', color: '#10A37F' };
    }
    if (name.includes('earbud') || name.includes('headphone') || name.includes('audio')) {
      return { icon: '🎧', bg: isDark ? '#261C3B' : '#F5F3FF', color: '#8B5CF6' };
    }
    if (name.includes('screen') || name.includes('guard') || name.includes('glass') || cat === 'mobile') {
      return { icon: '📱', bg: isDark ? '#132B2B' : '#ECFDF5', color: '#10A37F' };
    }
    if (name.includes('vitamin') || name.includes('pill') || cat === 'pharmacy') {
      return { icon: '💊', bg: isDark ? '#132B2B' : '#ECFDF5', color: '#10B981' };
    }
    if (name.includes('lotion') || name.includes('cream')) {
      return { icon: '🧴', bg: isDark ? '#2E2018' : '#FFF7ED', color: '#EA580C' };
    }
    return { icon: '📦', bg: isDark ? '#172A40' : '#F1F5F9', color: '#64748B' };
  };

  const renderProduct = ({ item }) => {
    const inCart = cart[item.id]?.qty || 0;
    const outOfStock = item.stock <= 0;
    const badge = getProductBadge(item);

    return (
      <View
        style={[
          styles.card,
          {
            backgroundColor: colors.card,
            borderColor: colors.cardBorder,
          },
        ]}
      >
        <View style={styles.cardTop}>
          <View style={[styles.iconBox, { backgroundColor: badge.bg }]}>
            <Text style={[styles.iconChar, { color: badge.color }]}>{badge.icon}</Text>
          </View>
          <View
            style={[
              styles.stockBadge,
              {
                backgroundColor: item.stock <= 5 ? (isDark ? '#3D1D20' : '#FEF2F2') : (isDark ? '#16283C' : '#F1F5F9'),
              },
            ]}
          >
            <Text
              style={[
                styles.stockText,
                { color: item.stock <= 5 ? colors.danger : colors.textMuted },
              ]}
            >
              {item.stock} IN STOCK
            </Text>
          </View>
        </View>

        <Text style={[styles.cardName, { color: colors.text }]} numberOfLines={2}>
          {item.name}
        </Text>

        <View style={styles.cardBottom}>
          <View style={styles.priceContainer}>
            <Text style={[styles.priceCurrency, { color: colors.textSecondary }]}>Rs. </Text>
            <Text style={[styles.priceAmount, { color: colors.text }]}>
              {Number(item.sale_price).toLocaleString()}
            </Text>
          </View>

          {inCart > 0 ? (
            <View style={[styles.qtyStepper, { backgroundColor: isDark ? '#1A334E' : '#E6F7F2' }]}>
              <TouchableOpacity onPress={() => updateQty(item, -1)} style={styles.qtyStepperBtn}>
                <Text style={[styles.qtyStepperBtnText, { color: colors.primary }]}>−</Text>
              </TouchableOpacity>
              <Text style={[styles.qtyStepperVal, { color: colors.primary }]}>{inCart}</Text>
              <TouchableOpacity onPress={() => updateQty(item, 1)} style={styles.qtyStepperBtn}>
                <Text style={[styles.qtyStepperBtnText, { color: colors.primary }]}>+</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity
              style={[
                styles.addCircleBtn,
                { backgroundColor: colors.primary },
                outOfStock && { opacity: 0.4 },
              ]}
              onPress={() => updateQty(item, 1)}
              disabled={outOfStock}
              activeOpacity={0.7}
            >
              <Text style={styles.addCircleText}>+</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top']}>
      {/* Official Top App Header */}
      <AppHeader subtitle="REGISTER 01" />
      <SyncStatusBar />

      {/* Screen Title & Search Section */}
      <View style={[styles.topSection, { backgroundColor: colors.background }]}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={[styles.newTransEyebrow, { color: colors.primary }]}>NEW TRANSACTION</Text>
          <TouchableOpacity
            style={styles.cashDrawerHeaderBtn}
            onPress={() => setShowCashDrawerModal(true)}
          >
            <Text style={styles.cashDrawerHeaderBtnText}>💵 Cash Drawer</Text>
          </TouchableOpacity>
        </View>
        <Text style={[styles.selectProdTitle, { color: colors.text }]}>Select products</Text>

        {/* Search Bar with integrated barcode scanner button */}
        <View
          style={[
            styles.searchContainer,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
            },
          ]}
        >
          <Text style={{ fontSize: 16, color: colors.textMuted }}>🔍</Text>
          <TextInput
            style={[styles.searchInput, { color: colors.text }]}
            placeholder="Search products by name or SKU"
            placeholderTextColor={colors.textMuted}
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => handleBarcodeScanOrSubmit(query)}
            returnKeyType="search"
          />
          <TouchableOpacity
            style={[styles.barcodeBtn, { backgroundColor: colors.surfaceSubtle }]}
            onPress={() => handleBarcodeScanOrSubmit(query)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Scan Barcode"
          >
            <Text style={[styles.barcodeIconText, { color: colors.textSecondary }]}>||||</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.refreshBtn,
              { backgroundColor: isDark ? '#1E293B' : '#F1F5F9' },
            ]}
            onPress={handleRefresh}
            activeOpacity={0.7}
            disabled={refreshing}
          >
            <Text style={[styles.refreshIcon, { color: colors.primary }]}>↻</Text>
          </TouchableOpacity>
        </View>

        {/* Horizontal Category Filter Pills */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.catScroll}>
          <TouchableOpacity
            style={[
              styles.catPill,
              { backgroundColor: colors.card, borderColor: colors.border },
              category === 'All' && { backgroundColor: colors.primary, borderColor: colors.primary },
            ]}
            onPress={() => setCategory('All')}
            activeOpacity={0.7}
          >
            <Text
              style={[
                styles.catText,
                { color: colors.textSecondary },
                category === 'All' && { color: colors.onPrimary, fontWeight: '800' },
              ]}
            >
              All
            </Text>
          </TouchableOpacity>
          {categories.map((c) => {
            const catId = typeof c === 'object' ? String(c.id) : String(c);
            const catName = typeof c === 'object' ? c.name : String(c);
            const isActive = category === catId || category === catName;
            return (
              <TouchableOpacity
                key={catId}
                style={[
                  styles.catPill,
                  { backgroundColor: colors.card, borderColor: colors.border },
                  isActive && { backgroundColor: colors.primary, borderColor: colors.primary },
                ]}
                onPress={() => setCategory(catId)}
                activeOpacity={0.7}
              >
                <Text
                  style={[
                    styles.catText,
                    { color: colors.textSecondary },
                    isActive && { color: colors.onPrimary, fontWeight: '800' },
                  ]}
                >
                  {catName}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {refreshing && (
        <View style={styles.refreshOverlay}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      )}
      {/* Products Grid with Skeleton Loading */}
      <View style={styles.contentContainer}>
        {loading ? (
          <View style={styles.skeletonGrid}>
            <View style={styles.skeletonRow}>
              <SkeletonCard type="product" style={{ flex: 1 }} />
              <SkeletonCard type="product" style={{ flex: 1 }} />
            </View>
            <View style={styles.skeletonRow}>
              <SkeletonCard type="product" style={{ flex: 1 }} />
              <SkeletonCard type="product" style={{ flex: 1 }} />
            </View>
          </View>
        ) : (
          <FlatList
            data={visibleProducts}
            keyExtractor={(item) => String(item.id)}
            numColumns={2}
            renderItem={renderProduct}
            contentContainerStyle={styles.list}
            columnWrapperStyle={styles.row}
            showsVerticalScrollIndicator={false}
            ListEmptyComponent={
              <View style={styles.emptyContainer}>
                <Text style={{ fontSize: 40, marginBottom: 8 }}>📦</Text>
                <Text style={[styles.emptyTitle, { color: colors.text }]}>No products found</Text>
                <Text style={[styles.emptySub, { color: colors.textMuted }]}>
                  Try clearing search or changing category.
                </Text>
              </View>
            }
          />
        )}
      </View>

      {/* Floating Bottom Dock (Figma Replicated) */}
      <View style={[styles.floatingDock, { backgroundColor: colors.surface, borderTopColor: colors.border }]}>
        <View style={styles.dockRow}>
          <TouchableOpacity
            style={[
              styles.customBtn,
              {
                backgroundColor: isDark ? colors.surfaceSubtle : '#FFFFFF',
                borderColor: colors.primary,
              },
            ]}
            onPress={() => setShowCustomModal(true)}
            activeOpacity={0.7}
          >
            <Text style={[styles.customBtnText, { color: colors.primary }]}>+ Custom Item</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.editBtn,
              {
                backgroundColor: isDark ? colors.surfaceSubtle : '#FFFFFF',
                borderColor: colors.border,
              },
            ]}
            onPress={() => setShowEditModal(true)}
            disabled={totalItems === 0}
            activeOpacity={0.7}
          >
            <Text style={[styles.editBtnText, { color: colors.text }]}>🧾 Edit Cart Prices</Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          style={[
            styles.checkoutBtn,
            { backgroundColor: colors.primary },
            totalItems === 0 && { opacity: 0.5 },
          ]}
          onPress={handleOpenCheckout}
          disabled={totalItems === 0}
          activeOpacity={0.8}
        >
          <View style={styles.checkoutLeft}>
            <Text style={[styles.checkoutCountText, { color: colors.onPrimary }]}>
              {totalItems} items
            </Text>
            <Text style={[styles.checkoutTitleText, { color: colors.onPrimary }]}>
              Proceed to Checkout
            </Text>
          </View>
          <View style={styles.checkoutRight}>
            <Text style={[styles.checkoutPriceText, { color: colors.onPrimary }]}>
              {formatMoney(totalPrice)}  〉
            </Text>
          </View>
        </TouchableOpacity>
      </View>

      {/* Modals */}
      <CustomItemModal
        visible={showCustomModal}
        onClose={() => setShowCustomModal(false)}
        onAdd={addCustomItem}
      />
      <EditPricesModal
        visible={showEditModal}
        cart={cart}
        onClose={() => setShowEditModal(false)}
        onSave={(c) => {
          if (idempotencyKey) setIdempotencyKey(null);
          setCart(c);
          setShowEditModal(false);
        }}
      />

      {/* Checkout Print Preview & Confirm Modal (Figma Replicated) */}
      <Modal
        visible={showConfirmModal}
        animationType="slide"
        transparent
        onRequestClose={() => {
          if (!isSubmitting) setShowConfirmModal(false);
        }}
      >
        <View style={[styles.modalBg, { backgroundColor: colors.overlay }]}>
          <View style={[styles.previewSheet, { backgroundColor: colors.card }]}>
            {/* Modal Top Bar */}
            <View style={styles.previewTopBar}>
              <Text style={[styles.previewEyebrow, { color: colors.textMuted }]}>PRINT PREVIEW</Text>
              <View style={[styles.badge58mm, { backgroundColor: colors.surfaceSubtle }]}>
                <Text style={[styles.badge58mmText, { color: colors.textSecondary }]}>58MM</Text>
              </View>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 520 }}>
              {/* Thermal Receipt Paper Card */}
              <View style={styles.thermalReceiptPaper}>
                {/* Receipt Header Icon */}
                <View style={styles.thermalLogoBox}>
                  <RaftarFlowLogo size={32} showBackground={true} backgroundColor="#0F2942" />
                </View>

                {/* Shop Metadata */}
                <Text style={styles.thermalShopTitle}>{shopSettings.shop_name.toUpperCase()}</Text>
                <Text style={styles.thermalShopSub}>{shopSettings.shop_address}</Text>
                <Text style={styles.thermalShopSub}>{shopSettings.phone_number}</Text>
                <Text style={styles.thermalShopSub}>{shopSettings.tax_info}</Text>

                <View style={styles.receiptDashedLine} />

                {/* Bill Meta Row */}
                <View style={styles.receiptFlexRow}>
                  <Text style={styles.receiptMonoText}>Bill No: #10045</Text>
                  <Text style={styles.receiptMonoText}>
                    {new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })} •{' '}
                    {new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false })}
                  </Text>
                </View>

                <View style={styles.receiptDashedLine} />

                {/* Itemized Cart Lines */}
                {Object.values(cart).map(({ item, qty, finalPrice }) => (
                  <View key={item.id} style={styles.receiptFlexRow}>
                    <Text style={styles.receiptMonoText} numberOfLines={1}>
                      {qty}× {item.name}
                    </Text>
                    <Text style={styles.receiptMonoText}>{formatMoney(qty * finalPrice)}</Text>
                  </View>
                ))}

                <View style={styles.receiptDashedLine} />

                {/* Subtotal Row */}
                <View style={styles.receiptFlexRow}>
                  <Text style={[styles.receiptMonoText, { fontWeight: '800' }]}>SUBTOTAL</Text>
                  <Text style={[styles.receiptMonoText, { fontWeight: '800' }]}>{formatMoney(totalPrice)}</Text>
                </View>
              </View>

              {/* Back to Cart Action */}
              <TouchableOpacity
                style={styles.backToCartRow}
                onPress={() => setShowConfirmModal(false)}
                disabled={isSubmitting}
              >
                <Text style={[styles.backToCartText, { color: colors.textSecondary }]}>← Back to cart</Text>
              </TouchableOpacity>

              {/* Ready to Complete Section */}
              <View style={styles.readySection}>
                <View style={styles.greenCheckCircle}>
                  <Text style={styles.greenCheckChar}>✓</Text>
                </View>
                <Text style={[styles.readyEyebrow, { color: colors.primary }]}>READY TO COMPLETE</Text>
                <Text style={[styles.readyTitle, { color: colors.text }]}>Confirm & print bill</Text>
                <Text style={[styles.readyDesc, { color: colors.textMuted }]}>
                  Verify the receipt details, then send it directly to your connected thermal printer.
                </Text>
              </View>

              {/* Total & Profit Summary Card */}
              <View style={[styles.summaryBox, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]}>
                <View style={styles.summaryTopRow}>
                  <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>Total amount</Text>
                  <Text style={[styles.summaryItemsCount, { color: colors.textSecondary }]}>{totalItems} items</Text>
                </View>
                <Text style={[styles.summaryPriceLarge, { color: colors.text }]}>
                  {formatMoney(totalPrice)}
                </Text>

                <View style={[styles.summaryDivider, { backgroundColor: colors.border }]} />

                <View style={styles.summaryBottomRow}>
                  <Text style={[styles.profitLabel, { color: colors.textSecondary }]}>Sale profit / loss</Text>
                  <Text style={[styles.profitValue, { color: colors.primary }]}>
                    {formatMoney(totalProfit)}
                  </Text>
                </View>
              </View>

              {/* Cash Tendered & Change (PKR) */}
              <View style={[styles.cashCalcBox, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]}>
                <Text style={[styles.cashCalcTitle, { color: colors.text }]}>Cash Tendered & Change (PKR)</Text>
                <View style={styles.cashInputRow}>
                  <Text style={[styles.cashInputCurrency, { color: colors.textSecondary }]}>Rs. </Text>
                  <TextInput
                    style={[styles.cashReceivedInput, { borderColor: colors.border, color: colors.text }]}
                    placeholder={String(totalPrice)}
                    placeholderTextColor={colors.textMuted}
                    keyboardType="numeric"
                    value={cashReceived}
                    onChangeText={setCashReceived}
                  />
                </View>

                {/* Quick denomination chips */}
                <View style={styles.quickChipsRow}>
                  {[
                    { label: 'Exact', val: totalPrice },
                    { label: '+50', val: totalPrice + 50 },
                    { label: '+100', val: totalPrice + 100 },
                    { label: '+500', val: Math.ceil(totalPrice / 500) * 500 },
                    { label: '+1000', val: Math.ceil(totalPrice / 1000) * 1000 },
                  ].map((chip, idx) => (
                    <TouchableOpacity
                      key={idx}
                      style={[styles.quickChip, { borderColor: colors.border }]}
                      onPress={() => setCashReceived(String(chip.val))}
                    >
                      <Text style={[styles.quickChipText, { color: colors.primary }]}>{chip.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {/* Change Due Row */}
                <View style={styles.changeDueRow}>
                  <Text style={[styles.changeDueLabel, { color: colors.textSecondary }]}>Change Due:</Text>
                  <Text style={[styles.changeDueValue, { color: '#059669' }]}>
                    PKR {Math.max(0, (parseFloat(cashReceived) || totalPrice) - totalPrice).toFixed(2)}
                  </Text>
                </View>
              </View>

              {/* Primary Emerald Print Bill CTA */}
              <TouchableOpacity
                style={[
                  styles.printBillBtn,
                  { backgroundColor: colors.primary },
                  isSubmitting && { opacity: 0.7 },
                ]}
                onPress={executeCheckout}
                disabled={isSubmitting}
                activeOpacity={0.8}
              >
                {isSubmitting ? (
                  <ActivityIndicator color={colors.onPrimary} />
                ) : (
                  <View style={styles.printBtnContent}>
                    <Text style={{ fontSize: 18, marginRight: 8, color: colors.onPrimary }}>🖨️</Text>
                    <Text style={[styles.printBtnText, { color: colors.onPrimary }]}>Print Bill</Text>
                  </View>
                )}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Completed Sale Receipt Modal */}
      <Modal
        visible={!!completedSale}
        animationType="fade"
        transparent
        onRequestClose={() => setCompletedSale(null)}
      >
        <View style={[styles.modalBg, { backgroundColor: colors.overlay }]}>
          <View style={[styles.previewSheet, { backgroundColor: colors.card, alignItems: 'center' }]}>
            <View style={[styles.greenCheckCircle, { width: 64, height: 64, borderRadius: 32, marginBottom: 12 }]}>
              <Text style={{ fontSize: 32, color: '#10A37F' }}>✓</Text>
            </View>
            <Text style={[styles.readyTitle, { color: colors.text }]}>Sale Completed!</Text>
            <Text style={[styles.readyDesc, { color: colors.textMuted, marginBottom: 20 }]}>
              Receipt #{completedSale?.sale_number}
            </Text>

            <View
              style={[
                styles.summaryBox,
                {
                  backgroundColor: colors.surfaceSubtle,
                  borderColor: colors.border,
                  width: '100%',
                  marginBottom: 24,
                },
              ]}
            >
              <View style={styles.summaryTopRow}>
                <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>Amount Paid</Text>
                <Text style={[styles.summaryItemsCount, { color: colors.text, fontWeight: '700' }]}>
                  {formatMoney(completedSale?.total_amount)}
                </Text>
              </View>
              <View style={[styles.summaryTopRow, { marginTop: 8 }]}>
                <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>Items Sold</Text>
                <Text style={[styles.summaryItemsCount, { color: colors.text, fontWeight: '700' }]}>
                  {completedSale?.items_count} items
                </Text>
              </View>
              <View style={[styles.summaryTopRow, { marginTop: 8 }]}>
                <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>Payment Method</Text>
                <Text style={[styles.summaryItemsCount, { color: colors.text, fontWeight: '700' }]}>CASH</Text>
              </View>
              <View style={[styles.summaryTopRow, { marginTop: 8 }]}>
                <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>Cashier</Text>
                <Text style={[styles.summaryItemsCount, { color: colors.text, fontWeight: '700' }]}>
                  {completedSale?.cashier_reference || cashier?.name || cashier?.username}
                </Text>
              </View>
            </View>

            <TouchableOpacity
              style={[styles.printBillBtn, { backgroundColor: colors.primary, width: '100%' }]}
              onPress={() => setCompletedSale(null)}
              activeOpacity={0.8}
            >
              <Text style={[styles.printBtnText, { color: colors.onPrimary }]}>Done / Next Sale</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Cash Drawer Management Modal */}
      <CashDrawerModal
        visible={showCashDrawerModal}
        onClose={() => setShowCashDrawerModal(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  marqueeContainer: {
    paddingVertical: 6,
    borderBottomWidth: 1,
    overflow: 'hidden',
    flexDirection: 'row',
  },
  marqueeText: { fontSize: 12, fontWeight: '700' },
  topSection: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8 },
  newTransEyebrow: { fontSize: 11, fontWeight: '800', letterSpacing: 0.8, marginBottom: 4 },
  selectProdTitle: { fontSize: 26, fontWeight: '800', marginBottom: 14 },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    paddingHorizontal: 14,
    height: 48,
    borderWidth: 1,
    marginBottom: 12,
  },
  searchInput: { flex: 1, marginLeft: 8, fontSize: 14 },
  barcodeBtn: {
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  barcodeIconText: { fontSize: 11, fontWeight: '900', letterSpacing: 1.5 },
  refreshBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  refreshIcon: { fontSize: 20, fontWeight: '700' },
  catScroll: { marginBottom: 6 },
  catPill: {
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    marginRight: 8,
  },
  catText: { fontSize: 13, fontWeight: '600' },
  contentContainer: { flex: 1 },
  skeletonGrid: { paddingHorizontal: 16, gap: 12 },
  skeletonRow: { flexDirection: 'row', gap: 12 },
  list: { paddingHorizontal: 16, paddingBottom: 28, gap: 12 },
  row: { gap: 12 },
  emptyContainer: { alignItems: 'center', justifyContent: 'center', marginTop: 40 },
  emptyTitle: { fontSize: 18, fontWeight: '700', marginBottom: 4 },
  emptySub: { fontSize: 13 },
  refreshOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(15, 41, 66, 0.4)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 100,
  },
  card: {
    flex: 1,
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  iconBox: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconChar: { fontSize: 22 },
  stockBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  stockText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  cardName: { fontSize: 15, fontWeight: '700', marginBottom: 12, minHeight: 40 },
  cardBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  priceContainer: { flex: 1, marginRight: 6 },
  priceCurrency: { fontSize: 12, fontWeight: '600' },
  priceAmount: { fontSize: 17, fontWeight: '800' },
  addCircleBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addCircleText: { fontSize: 24, fontWeight: '600', color: '#FFFFFF', marginTop: -2 },
  qtyStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    paddingHorizontal: 4,
    height: 40,
  },
  qtyStepperBtn: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  qtyStepperBtnText: { fontSize: 18, fontWeight: '800' },
  qtyStepperVal: { fontSize: 14, fontWeight: '800', marginHorizontal: 8 },
  floatingDock: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 16,
    borderTopWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 4,
  },
  dockRow: { flexDirection: 'row', gap: 12, marginBottom: 12 },
  customBtn: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  customBtnText: { fontSize: 13, fontWeight: '700' },
  editBtn: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editBtnText: { fontSize: 13, fontWeight: '700' },
  checkoutBtn: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderRadius: 16,
    paddingHorizontal: 20,
    height: 60,
  },
  checkoutLeft: { justifyContent: 'center' },
  checkoutCountText: { fontSize: 12, fontWeight: '600', opacity: 0.9, marginBottom: 2 },
  checkoutTitleText: { fontSize: 16, fontWeight: '800' },
  checkoutRight: { flexDirection: 'row', alignItems: 'center' },
  checkoutPriceText: { fontSize: 18, fontWeight: '800' },
  modalBg: { flex: 1, justifyContent: 'flex-end' },
  previewSheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 32,
    width: '100%',
  },
  previewTopBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  previewEyebrow: { fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  badge58mm: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  badge58mmText: { fontSize: 10, fontWeight: '800' },
  thermalReceiptPaper: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 16,
    marginVertical: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 2,
    alignItems: 'center',
  },
  thermalLogoBox: { marginBottom: 8 },
  thermalShopTitle: {
    fontFamily: 'monospace',
    fontSize: 14,
    fontWeight: '800',
    color: '#0F2942',
    letterSpacing: 1,
    textAlign: 'center',
  },
  thermalShopSub: {
    fontFamily: 'monospace',
    fontSize: 10,
    color: '#64748B',
    textAlign: 'center',
    marginTop: 2,
  },
  receiptDashedLine: {
    width: '100%',
    borderStyle: 'dashed',
    borderWidth: 0.5,
    borderColor: '#94A3B8',
    marginVertical: 10,
  },
  receiptFlexRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: '100%',
    paddingVertical: 2,
  },
  receiptMonoText: {
    fontFamily: 'monospace',
    fontSize: 11,
    color: '#1E293B',
  },
  backToCartRow: { marginVertical: 10 },
  backToCartText: { fontSize: 13, fontWeight: '700' },
  readySection: { marginBottom: 12 },
  greenCheckCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  greenCheckChar: { fontSize: 16, fontWeight: '900', color: '#10A37F' },
  readyEyebrow: { fontSize: 11, fontWeight: '800', letterSpacing: 0.8, marginBottom: 2 },
  readyTitle: { fontSize: 22, fontWeight: '800', marginBottom: 4 },
  readyDesc: { fontSize: 13, lineHeight: 18 },
  summaryBox: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    marginVertical: 12,
  },
  summaryTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  summaryLabel: { fontSize: 12, fontWeight: '600' },
  summaryItemsCount: { fontSize: 12, fontWeight: '600' },
  summaryPriceLarge: {
    fontFamily: 'monospace',
    fontSize: 26,
    fontWeight: '800',
    marginVertical: 6,
  },
  summaryDivider: { height: 1, marginVertical: 10 },
  summaryBottomRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  profitLabel: { fontSize: 12, fontWeight: '600' },
  profitValue: { fontSize: 13, fontWeight: '800' },
  printBillBtn: {
    borderRadius: 14,
    paddingVertical: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
    marginBottom: 12,
  },
  printBtnContent: { flexDirection: 'row', alignItems: 'center' },
  printBtnText: { fontSize: 16, fontWeight: '800' },
  cashDrawerHeaderBtn: {
    backgroundColor: '#EEF2FF',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#C7D2FE',
  },
  cashDrawerHeaderBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#4338CA',
  },
  cashCalcBox: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    marginBottom: 12,
  },
  cashCalcTitle: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 8,
  },
  cashInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  cashInputCurrency: {
    fontSize: 16,
    fontWeight: '700',
  },
  cashReceivedInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 16,
    fontWeight: '700',
  },
  quickChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 10,
  },
  quickChip: {
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.4)',
  },
  quickChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  changeDueRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingTop: 8,
  },
  changeDueLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  changeDueValue: {
    fontSize: 16,
    fontWeight: '800',
  },
});
