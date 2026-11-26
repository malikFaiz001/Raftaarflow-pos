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
  KeyboardAvoidingView,
  Platform,
  Image,
} from 'react-native';
import Toast from 'react-native-toast-message';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { productService, checkoutService, categoryService, cashSessionService, formatMoney, api } from '../services/api';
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
import AnnouncementMarquee from '../components/AnnouncementMarquee';
import VariantSelectionModal from '../components/VariantSelectionModal';
import ConfirmDialog from '../components/ConfirmDialog';
import CategoryFilterBar from '../components/CategoryFilterBar';
import { offlineDb } from '../services/offlineDb';
import { printOrShareReceipt } from '../services/receiptService';
import CartStore from '../store/cartStore';
import { groupProductFamilies } from '../utils/productGrouping';
import { formatSellingUnitWithContent } from '../utils/productMeasurement';
import {
  EmptyState,
  NoResultsState,
  SkeletonShimmer,
  ErrorState,
  TimeoutState,
  SessionExpiredSheet,
  UndoSnackbar,
} from '../components/states';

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

  // UI-states kit state
  const [fetchError, setFetchError] = useState(null);
  const [undoRemovedCartLine, setUndoRemovedCartLine] = useState(null);
  const [checkoutTimeout, setCheckoutTimeout] = useState(null);
  const [sessionExpired, setSessionExpired] = useState(false);

  // Shop settings for print preview
  const [shopSettings, setShopSettings] = useState({
    shop_name: 'NORTHSTAR RETAIL',
    shop_address: '85 Main Boulevard, Lahore',
    phone_number: '+92 300 123 4567',
    tax_info: 'NTN 2048849-1',
    logo_url: '',
  });

  // Modals & Cash Drawer
  const [showCustomModal, setShowCustomModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [showCashDrawerModal, setShowCashDrawerModal] = useState(false);
  const [activeCashSession, setActiveCashSession] = useState(null);
  const [variantModalProduct, setVariantModalProduct] = useState(null);
  const [cashReceived, setCashReceived] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [checkoutAction, setCheckoutAction] = useState(null); // 'save' | 'print' | null

  // Completed sale confirmation modal
  const [completedSale, setCompletedSale] = useState(null);
  const [archivedItemConflict, setArchivedItemConflict] = useState(null);

  const fetchActiveCashSession = useCallback(async () => {
    try {
      const session = await cashSessionService.getCurrentSession();
      setActiveCashSession(session);
    } catch {
      // quiet fallback in background
    }
  }, []);

  useEffect(() => {
    fetchActiveCashSession();
  }, [fetchActiveCashSession]);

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
      setFetchError(null);
      const data = await productService.getProducts({ parents_only: true });
      setProducts(data);
      offlineDb.cacheCatalog(data, categories);
      // Validate active cart against latest catalog
      setCart((currentCart) => {
        if (!currentCart || Object.keys(currentCart).length === 0) return currentCart;
        const { validatedCart, hasChanges, warnings } = CartStore.validateCartAgainstCatalog(currentCart, data);
        if (hasChanges && warnings.length > 0) {
          Toast.show({
            type: 'info',
            text1: 'Cart Synchronized',
            text2: warnings.slice(0, 2).join(' '),
          });
        }
        return validatedCart;
      });
    } catch (e) {
      const cached = offlineDb.getCachedProducts();
      if (cached && cached.length > 0) {
        setProducts(cached);
        Toast.show({ type: 'info', text1: 'Offline Mode', text2: 'Loaded cached product catalog.' });
      } else {
        const msg = mapApiError(e).userMessage;
        setFetchError(msg);
        Toast.show({ type: 'error', text1: 'Error', text2: msg });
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
          logo_url: data.logo_url || '',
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
    const grouped = groupProductFamilies(products);
    const filtered = grouped.filter((p) => {
      const matchCat = (() => {
        if (category === 'All') return true;
        const targetId = parseInt(category, 10);
        if (p.category_id === targetId) return true;
        const prodCat = categories.find((c) => typeof c === 'object' && c.id === p.category_id);
        if (prodCat && prodCat.parent_id === targetId) return true;
        return false;
      })();
      const matchQuery =
        !q ||
        p.name.toLowerCase().includes(q) ||
        (p.sku && p.sku.toLowerCase().includes(q)) ||
        (p.brand && p.brand.toLowerCase().includes(q)) ||
        (p.has_variants && Array.isArray(p.variants) && p.variants.some((v) =>
          (v.name && v.name.toLowerCase().includes(q)) ||
          (v.variant_name && v.variant_name.toLowerCase().includes(q)) ||
          (v.sku && v.sku.toLowerCase().includes(q))
        ));
      return matchCat && matchQuery;
    });

    // Move out-of-stock items to the bottom (Section 5 requirements)
    return filtered.sort((a, b) => {
      const aStock = parseFloat(a.stock || 0);
      const bStock = parseFloat(b.stock || 0);
      const aInStock = a.has_variants
        ? (a.variants && a.variants.some((v) => parseFloat(v.stock || 0) > 0))
        : aStock > 0;
      const bInStock = b.has_variants
        ? (b.variants && b.variants.some((v) => parseFloat(v.stock || 0) > 0))
        : bStock > 0;

      if (aInStock && !bInStock) return -1;
      if (!aInStock && bInStock) return 1;
      return a.name.localeCompare(b.name);
    });
  }, [products, category, query, categories]);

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
      const prevLine = prev[product.id];
      const { nextCart, error } = CartStore.addItem(prev, product, delta);
      if (error) {
        Toast.show({ type: 'error', text1: 'Cart Notice', text2: error });
        return prev;
      }
      if (prevLine && !nextCart[product.id]) {
        // Line was completely removed from cart -> offer Undo!
        setUndoRemovedCartLine({ product, qty: prevLine.qty, finalPrice: prevLine.finalPrice });
      }
      return nextCart;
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
    const { validatedCart, hasChanges, warnings } = CartStore.validateCartAgainstCatalog(cart, products);
    if (hasChanges) {
      setCart(validatedCart);
      if (warnings.length > 0) {
        Toast.show({
          type: 'warning',
          text1: 'Cart Updated',
          text2: warnings[0],
        });
      }
      const newTotals = CartStore.calculateTotals(validatedCart);
      if (newTotals.totalItems === 0) return;
    }
    if (!idempotencyKey) {
      setIdempotencyKey(generateUUIDv4());
    }
    setShowConfirmModal(true);
  };

  const handleCheckoutError = (e, activeKey) => {
    if (e?.response?.status === 401 || e?.status === 401) {
      setSessionExpired(true);
      return;
    }
    const isTimeout =
      e?.code === 'ECONNABORTED' ||
      (e?.message && e.message.toLowerCase().includes('timeout')) ||
      e?.response?.status === 504 ||
      e?.status === 504;
    if (isTimeout) {
      setCheckoutTimeout({ activeKey });
      return;
    }
    const rawDetail = e?.response?.data?.detail || e?.data?.detail || e?.message || '';
    if (rawDetail.includes('is archived and cannot be sold') || e?.response?.status === 409 || e?.status === 409) {
      if (rawDetail.includes('is archived and cannot be sold')) {
        let matchingCartItemId = null;
        for (const [id, cartItem] of Object.entries(cart)) {
          if (rawDetail.includes(cartItem.item.name) || (cartItem.item.variant_name && rawDetail.includes(cartItem.item.variant_name))) {
            matchingCartItemId = id;
            break;
          }
        }
        setArchivedItemConflict({
          message: rawDetail,
          itemId: matchingCartItemId,
        });
        return;
      }
    }
    // Preserve key on error so retry uses identical idempotency key
    Toast.show({ type: 'error', text1: 'Checkout Failed', text2: mapApiError(e).userMessage });
  };

  const submitSale = async () => {
    const activeKey = idempotencyKey || generateUUIDv4();
    if (!idempotencyKey) {
      setIdempotencyKey(activeKey);
    }

    const itemsPayload = Object.values(cart).map(({ item, qty, finalPrice, billDescription }) => {
      const isCustom = item.is_custom || String(item.id).startsWith('custom_');
      return {
        product_id: isCustom ? null : parseInt(item.id, 10),
        item_name: item.name.trim(),
        quantity: qty,
        unit_sale_price: Number(finalPrice).toFixed(2),
        unit_cost_price: null,
        cost_unknown: isCustom,
        is_custom: isCustom,
        bill_description: billDescription?.trim() || null,
      };
    });

    const receivedNum = cashReceived ? parseFloat(cashReceived) : totalPrice;
    if (isNaN(receivedNum) || receivedNum < totalPrice) {
      Toast.show({
        type: 'error',
        text1: 'Insufficient Cash Tendered',
        text2: `Received PKR ${isNaN(receivedNum) ? '0.00' : receivedNum.toFixed(2)} is less than total payable PKR ${totalPrice.toFixed(2)}.`,
      });
      return null;
    }
    const changeDue = receivedNum - totalPrice;

    const payload = {
      idempotency_key: activeKey,
      items: itemsPayload,
      payment_method: 'cash',
      total_amount: Number(totalPrice).toFixed(2),
      items_count: totalItems,
      cash_received: Number(receivedNum).toFixed(2),
      change_due: Number(changeDue).toFixed(2),
      cash_session_id: activeCashSession?.id || null,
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

    return {
      ...result,
      items: Object.values(cart),
      cash_received: payload.cash_received,
      change_due: payload.change_due,
    };
  };

  const handleSaveSale = async () => {
    if (totalItems === 0 || isSubmitting) return;

    setIsSubmitting(true);
    setCheckoutAction('save');
    const activeKey = idempotencyKey || generateUUIDv4();
    try {
      const completed = await submitSale();
      if (!completed) return;

      // Close modal and present completed sale
      setShowConfirmModal(false);
      setCompletedSale(completed);

      // Clear cart ONLY on confirmed success
      await offlineDb.clearCart();
      setCart({});
      setCashReceived('');
      setIdempotencyKey(null);
      loadProducts();
      fetchActiveCashSession();

      Toast.show({
        type: 'success',
        text1: 'Sale Saved Successfully',
        text2: `Receipt #${completed.sale_number} recorded.`,
      });
    } catch (e) {
      handleCheckoutError(e, activeKey);
    } finally {
      setIsSubmitting(false);
      setCheckoutAction(null);
    }
  };

  const handlePrintBill = async () => {
    if (totalItems === 0 || isSubmitting) return;

    setIsSubmitting(true);
    setCheckoutAction('print');
    const activeKey = idempotencyKey || generateUUIDv4();
    try {
      const completed = await submitSale();
      if (!completed) return;

      // Close modal and present completed sale
      setShowConfirmModal(false);
      setCompletedSale(completed);

      // Clear cart ONLY on confirmed success
      await offlineDb.clearCart();
      setCart({});
      setCashReceived('');
      setIdempotencyKey(null);
      loadProducts();
      fetchActiveCashSession();

      // Attempt thermal printing with PDF fallback
      try {
        await printOrShareReceipt(completed, shopSettings);
      } catch (printErr) {
        console.warn('Printing / PDF fallback notice:', printErr);
        Toast.show({
          type: 'info',
          text1: 'Sale Saved',
          text2: 'Sale is recorded. Receipt printing could not launch.',
        });
      }
    } catch (e) {
      handleCheckoutError(e, activeKey);
    } finally {
      setIsSubmitting(false);
      setCheckoutAction(null);
    }
  };

  const executeCheckout = handlePrintBill;

  // Barcode search / scan handler
  const handleBarcodeScanOrSubmit = (code) => {
    const rawCode = (code || query || '').trim();
    if (!rawCode) return;

    let targetItem = null;
    let isParentWithVariants = false;

    for (const p of products) {
      if (
        (p.sku && p.sku.toLowerCase() === rawCode.toLowerCase()) ||
        (p.barcode && p.barcode.toLowerCase() === rawCode.toLowerCase())
      ) {
        if (p.has_variants && Array.isArray(p.variants) && p.variants.length > 0) {
          isParentWithVariants = true;
          targetItem = p;
        } else {
          targetItem = p;
        }
        break;
      }
      if (p.has_variants && Array.isArray(p.variants)) {
        const vMatch = p.variants.find(
          (v) =>
            (v.sku && v.sku.toLowerCase() === rawCode.toLowerCase()) ||
            (v.barcode && v.barcode.toLowerCase() === rawCode.toLowerCase())
        );
        if (vMatch) {
          targetItem = {
            ...vMatch,
            name: vMatch.name || `${p.name} - ${vMatch.variant_name || ''}`,
            parent_name: p.name,
            brand: p.brand || vMatch.brand,
            category_id: p.category_id,
            parent_id: p.id,
          };
          break;
        }
      }
    }

    if (!targetItem) {
      Toast.show({
        type: 'info',
        text1: 'Item Not Found',
        text2: `No product found matching code: "${rawCode}".`,
      });
      return;
    }

    if (isParentWithVariants) {
      setVariantModalProduct(targetItem);
      setQuery('');
      return;
    }

    if (parseFloat(targetItem.stock || 0) <= 0) {
      Toast.show({
        type: 'error',
        text1: 'Out of Stock',
        text2: `${targetItem.name || targetItem.variant_name} is currently out of stock.`,
      });
      return;
    }

    updateQty(targetItem, 1);
    setQuery('');
    Toast.show({
      type: 'success',
      text1: 'Item Added',
      text2: `${targetItem.name || targetItem.variant_name} added to cart.`,
    });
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
    const outOfStock = item.has_variants
      ? (!item.variants || item.variants.length === 0 || !item.variants.some((v) => parseFloat(v.stock || 0) > 0))
      : item.stock <= 0;
    const badge = getProductBadge(item);

    return (
      <TouchableOpacity
        style={[
          styles.card,
          {
            backgroundColor: colors.card,
            borderColor: colors.cardBorder,
          },
        ]}
        activeOpacity={item.has_variants ? 0.7 : 1}
        onPress={() => {
          if (item.has_variants && item.variants && item.variants.length > 0) {
            setVariantModalProduct(item);
          }
        }}
      >
        <View style={styles.cardTop}>
          <View style={[styles.iconBox, { backgroundColor: badge.bg }]}>
            <Text style={[styles.iconChar, { color: badge.color }]}>{badge.icon}</Text>
          </View>
          <View
            style={[
              styles.stockBadge,
              {
                backgroundColor: outOfStock
                  ? (isDark ? '#451A1A' : '#FEE2E2')
                  : (item.stock <= 5 ? (isDark ? '#3D1D20' : '#FEF2F2') : (isDark ? '#16283C' : '#F1F5F9')),
              },
            ]}
          >
            <Text
              style={[
                styles.stockText,
                { color: outOfStock ? '#DC2626' : (item.stock <= 5 ? colors.danger : colors.textMuted) },
              ]}
            >
              {outOfStock ? 'OUT OF STOCK' : (item.has_variants ? `${item.variants?.length || 0} SIZES` : `${item.stock} IN STOCK`)}
            </Text>
          </View>
        </View>

        <Text style={[styles.cardName, { color: colors.text }]} numberOfLines={2}>
          {item.name}
        </Text>

        {item.brand ? (
          <Text
            style={{ fontSize: 11, color: colors.textSecondary, marginTop: -2, marginBottom: 4 }}
            numberOfLines={1}
            testID="product-card-brand"
          >
            {item.brand}
          </Text>
        ) : null}

        <View style={styles.cardBottom}>
          <View style={styles.priceContainer}>
            {item.has_variants && item.variants && item.variants.length > 0 ? (
              (() => {
                const prices = item.variants
                  .map((v) => Number(v.sale_price))
                  .filter((p) => !isNaN(p));
                const minP = Math.min(...prices);
                const maxP = Math.max(...prices);
                return (
                  <View>
                    <Text style={[styles.priceAmount, { color: colors.text, fontSize: 13 }]}>
                      {minP === maxP ? `Rs. ${minP.toLocaleString()}` : `Rs. ${minP.toLocaleString()} – ${maxP.toLocaleString()}`}
                    </Text>
                    <Text style={{ fontSize: 10, fontWeight: '800', color: colors.primary, marginTop: 1 }}>
                      {item.variants.length} PACK SIZES
                    </Text>
                  </View>
                );
              })()
            ) : (
              <>
                <Text style={[styles.priceCurrency, { color: colors.textSecondary }]}>Rs. </Text>
                <Text style={[styles.priceAmount, { color: colors.text }]}>
                  {Number(item.sale_price).toLocaleString()}
                </Text>
              </>
            )}
          </View>

          {inCart > 0 ? (
            <View style={[styles.qtyStepper, { backgroundColor: isDark ? '#1A334E' : '#E6F7F2' }]}>
              <TouchableOpacity
                onPress={() => updateQty(item, -1)}
                style={styles.qtyStepperBtn}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityRole="button"
                accessibilityLabel="Decrease quantity"
              >
                <Text style={[styles.qtyStepperBtnText, { color: colors.primary }]}>−</Text>
              </TouchableOpacity>
              <Text style={[styles.qtyStepperVal, { color: colors.primary }]}>{inCart}</Text>
              <TouchableOpacity
                onPress={() => {
                  if (item.has_variants && item.variants && item.variants.length > 0) {
                    setVariantModalProduct(item);
                  } else {
                    updateQty(item, 1);
                  }
                }}
                style={styles.qtyStepperBtn}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityRole="button"
                accessibilityLabel="Increase quantity"
              >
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
              onPress={() => {
                if (item.has_variants && item.variants && item.variants.length > 0) {
                  setVariantModalProduct(item);
                } else {
                  updateQty(item, 1);
                }
              }}
              disabled={outOfStock}
              activeOpacity={0.7}
            >
              <Text style={styles.addCircleText}>+</Text>
            </TouchableOpacity>
          )}
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top']}>
      {/* Official Top App Header */}
      <AppHeader subtitle="REGISTER 01" />
      <SyncStatusBar />
      <AnnouncementMarquee />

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
          {query.trim() ? (
            <TouchableOpacity
              style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
              onPress={() => setQuery('')}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Text style={{ fontSize: 16, color: colors.textSecondary, fontWeight: '700' }}>✕</Text>
            </TouchableOpacity>
          ) : null}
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
            accessibilityRole="button"
            accessibilityLabel="Refresh products"
          >
            <Text style={[styles.refreshIcon, { color: colors.primary }]}>↻</Text>
          </TouchableOpacity>
        </View>

        {/* 2-Level Category Filter Bar (Checkpoint 4) */}
        <CategoryFilterBar
          categories={categories}
          selectedCategoryId={category}
          onSelectCategory={(catId) => setCategory(String(catId))}
        />
      </View>

      {refreshing && (
        <View style={styles.refreshOverlay}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      )}
      {/* Products Grid with Skeleton Loading */}
      <View style={styles.contentContainer}>
        {loading && !refreshing ? (
          <SkeletonShimmer lines={6} card={true} style={{ padding: 16 }} />
        ) : fetchError && (!products || products.length === 0) ? (
          <ErrorState message={fetchError} onRetry={loadProducts} />
        ) : (
          <FlatList
            data={visibleProducts}
            keyExtractor={(item) => String(item.id)}
            numColumns={2}
            renderItem={renderProduct}
            contentContainerStyle={styles.list}
            columnWrapperStyle={styles.row}
            showsVerticalScrollIndicator={false}
            initialNumToRender={10}
            maxToRenderPerBatch={10}
            windowSize={7}
            removeClippedSubviews={Platform.OS === 'android'}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            ListEmptyComponent={
              query || category !== 'All' ? (
                <NoResultsState
                  query={query || category}
                  onClear={() => {
                    setQuery('');
                    setCategory('All');
                  }}
                />
              ) : (
                <EmptyState
                  title="No Products Found"
                  message="Your inventory catalog is currently empty."
                  actionLabel="Go to Inventory"
                  onAction={() => navigation.navigate('Inventory')}
                />
              )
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
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={[styles.modalBg, { backgroundColor: colors.overlay }]}
        >
          <View style={[styles.previewSheet, { backgroundColor: colors.card, maxHeight: '92%' }]}>
            {/* Modal Top Bar */}
            <View style={styles.previewTopBar}>
              <Text style={[styles.previewEyebrow, { color: colors.textMuted }]}>PRINT PREVIEW</Text>
              <View style={[styles.badge58mm, { backgroundColor: colors.surfaceSubtle }]}>
                <Text style={[styles.badge58mmText, { color: colors.textSecondary }]}>58MM</Text>
              </View>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingBottom: 48 }}
              style={{ flexShrink: 1 }}
            >
              {/* Thermal Receipt Paper Card */}
              <View style={styles.thermalReceiptPaper}>
                {/* Receipt Header Logo - Only render if shop owner uploaded one */}
                {shopSettings.logo_url ? (
                  <View style={styles.thermalLogoBox}>
                    <Image
                      source={{ uri: `${(api.defaults.baseURL || '').replace(/\/api\/v1\/?$/, '')}${shopSettings.logo_url}` }}
                      style={{ width: 44, height: 44, borderRadius: 8 }}
                      resizeMode="contain"
                    />
                  </View>
                ) : null}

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
                {Object.values(cart).map(({ item, qty, finalPrice, billDescription }) => (
                  <View key={item.id} style={{ marginBottom: 4 }}>
                    <View style={styles.receiptFlexRow}>
                      <Text style={styles.receiptMonoText} numberOfLines={1}>
                        {qty}× {item.name} {item.unit ? `(${formatSellingUnitWithContent(item.unit, item.content_quantity ?? item.pack_quantity, item.content_unit)})` : ''}
                      </Text>
                      <Text style={styles.receiptMonoText}>{formatMoney(qty * finalPrice)}</Text>
                    </View>
                    {billDescription ? (
                      <Text style={[styles.receiptMonoText, { fontSize: 10, fontStyle: 'italic', color: '#64748B' }]}>
                        ↳ {billDescription}
                      </Text>
                    ) : null}
                  </View>
                ))}

                <View style={styles.receiptDashedLine} />

                {/* Subtotal Row */}
                <View style={styles.receiptFlexRow}>
                  <Text style={[styles.receiptMonoText, { fontWeight: '800' }]}>SUBTOTAL</Text>
                  <Text style={[styles.receiptMonoText, { fontWeight: '800' }]}>{formatMoney(totalPrice)}</Text>
                </View>

                {/* Payment Breakdown on Bill */}
                <View style={[styles.receiptFlexRow, { marginTop: 4 }]}>
                  <Text style={styles.receiptMonoText}>CASH RECEIVED</Text>
                  <Text style={styles.receiptMonoText}>
                    PKR {(parseFloat(cashReceived) || totalPrice).toFixed(2)}
                  </Text>
                </View>
                <View style={styles.receiptFlexRow}>
                  <Text style={[styles.receiptMonoText, { fontWeight: '700' }]}>CHANGE RETURNED</Text>
                  <Text style={[styles.receiptMonoText, { fontWeight: '700' }]}>
                    PKR {Math.max(0, (parseFloat(cashReceived) || totalPrice) - totalPrice).toFixed(2)}
                  </Text>
                </View>

                <View style={styles.receiptDashedLine} />

                <Text style={styles.receiptFooterText}>WWW.BITNEKA.COM</Text>
                <Text style={styles.receiptSubFooterText}>Product by Bitneka Technologies</Text>
                <Text style={styles.receiptSubFooterText}>Cell: +923330200750</Text>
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
                <Text style={[styles.readyTitle, { color: colors.text }]}>Confirm Your Sale</Text>
                <Text style={[styles.readyDesc, { color: colors.textMuted }]}>
                  Verify the sale details, then complete the transaction or print a bill.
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
              {(() => {
                const parsedTender = cashReceived !== '' ? parseFloat(cashReceived) : totalPrice;
                const isUnderpaid = cashReceived !== '' && (isNaN(parsedTender) || parsedTender < totalPrice);
                const shortage = isUnderpaid ? totalPrice - (isNaN(parsedTender) ? 0 : parsedTender) : 0;
                const changeAmount = !isUnderpaid && !isNaN(parsedTender) ? parsedTender - totalPrice : 0;

                return (
                  <View style={[styles.cashCalcBox, { backgroundColor: colors.surfaceSubtle, borderColor: isUnderpaid ? '#EF4444' : colors.border }]}>
                    <Text style={[styles.cashCalcTitle, { color: colors.text }]}>Cash Tendered & Change (PKR)</Text>
                    <View style={styles.cashInputRow}>
                      <Text style={[styles.cashInputCurrency, { color: colors.textSecondary }]}>Rs. </Text>
                      <TextInput
                        style={[
                          styles.cashReceivedInput,
                          {
                            borderColor: isUnderpaid ? '#EF4444' : colors.border,
                            color: colors.text,
                            backgroundColor: isUnderpaid ? (isDark ? '#3B1A1A' : '#FEF2F2') : undefined,
                          },
                        ]}
                        placeholder={String(totalPrice)}
                        placeholderTextColor={colors.textMuted}
                        keyboardType="numeric"
                        selectTextOnFocus={true}
                        value={cashReceived}
                        onChangeText={setCashReceived}
                      />
                    </View>

                    {isUnderpaid ? (
                      <View style={{ marginTop: 6, paddingVertical: 4, paddingHorizontal: 8, backgroundColor: isDark ? '#451A1A' : '#FEE2E2', borderRadius: 6 }}>
                        <Text style={{ color: '#DC2626', fontSize: 13, fontWeight: '700' }}>
                          ⚠️ Insufficient Cash: Short by PKR {shortage.toFixed(2)}
                        </Text>
                      </View>
                    ) : (
                      /* Change Due Row */
                      <View style={styles.changeDueRow}>
                        <Text style={[styles.changeDueLabel, { color: colors.textSecondary }]}>Change Due:</Text>
                        <Text style={[styles.changeDueValue, { color: '#059669' }]}>
                          PKR {changeAmount.toFixed(2)}
                        </Text>
                      </View>
                    )}

                    {/* Stacked Checkout Actions: Done Sale & Print Bill */}
                    <View style={styles.checkoutActionsRow}>
                      {/* Secondary / Neutral Button: Done Sale */}
                      <TouchableOpacity
                        style={[
                          styles.saveSaleBtn,
                          {
                            borderColor: isDark ? '#475569' : '#0F2942',
                            backgroundColor: isDark ? '#1E293B' : '#F8FAFC',
                          },
                          (isSubmitting || isUnderpaid) && { opacity: 0.6 },
                        ]}
                        onPress={handleSaveSale}
                        disabled={isSubmitting || isUnderpaid}
                        activeOpacity={0.8}
                        testID="checkout-done-sale-btn"
                        accessibilityLabel="Done Sale"
                        accessibilityRole="button"
                      >
                        {isSubmitting && checkoutAction === 'save' ? (
                          <ActivityIndicator color={isDark ? '#FFFFFF' : '#0F2942'} size="small" />
                        ) : (
                          <Text style={[styles.saveSaleBtnText, { color: isDark ? '#FFFFFF' : '#0F2942' }]}>
                            Done Sale
                          </Text>
                        )}
                      </TouchableOpacity>

                      {/* Primary Emerald Button: Print Bill */}
                      <TouchableOpacity
                        style={[
                          styles.printBillBtn,
                          {
                            backgroundColor: isUnderpaid ? '#94A3B8' : '#10A37F',
                          },
                          (isSubmitting || isUnderpaid) && { opacity: 0.7 },
                        ]}
                        onPress={handlePrintBill}
                        disabled={isSubmitting || isUnderpaid}
                        activeOpacity={0.8}
                        testID="checkout-print-bill-btn"
                        accessibilityLabel={isUnderpaid ? 'Insufficient Cash Tender' : 'Print Bill'}
                        accessibilityRole="button"
                      >
                        {isSubmitting && checkoutAction === 'print' ? (
                          <ActivityIndicator color="#FFFFFF" size="small" />
                        ) : (
                          <View style={styles.printBtnContent}>
                            <Text style={{ fontSize: 16, marginRight: 6, color: '#FFFFFF' }}>{isUnderpaid ? '⚠️' : '🖨️'}</Text>
                            <Text style={styles.printBtnText}>
                              {isUnderpaid ? 'Insufficient Cash' : 'Print Bill'}
                            </Text>
                          </View>
                        )}
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })()}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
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
        onSessionUpdated={(session) => setActiveCashSession(session)}
      />

      {/* Variant Selection Modal */}
      <VariantSelectionModal
        visible={!!variantModalProduct}
        product={variantModalProduct}
        cart={cart}
        onClose={() => setVariantModalProduct(null)}
        onSelectVariant={(variant, parentProduct, qty = 1) => {
          const inheritedUnit = variant.unit || parentProduct.unit || 'Piece';
          const contentQty = variant.content_quantity !== undefined && variant.content_quantity !== null
            ? variant.content_quantity
            : variant.pack_quantity;
          const contentUnit = variant.content_unit;
          const formattedSelling = formatSellingUnitWithContent(inheritedUnit, contentQty, contentUnit);
          const packLabel = variant.variant_name || (contentUnit ? formattedSelling : (contentQty ? `${contentQty} ${inheritedUnit}` : inheritedUnit));
          const variantItem = {
            ...variant,
            name: `${parentProduct.name} — ${packLabel}`,
            unit: inheritedUnit,
            content_quantity: contentQty,
            content_unit: contentUnit,
            category_id: parentProduct.category_id,
            category: parentProduct.category,
          };
          updateQty(variantItem, qty);
        }}
        onUpdateVariantQty={(variant, parentProduct, delta) => {
          const inheritedUnit = variant.unit || parentProduct.unit || 'Piece';
          const contentQty = variant.content_quantity !== undefined && variant.content_quantity !== null
            ? variant.content_quantity
            : variant.pack_quantity;
          const contentUnit = variant.content_unit;
          const formattedSelling = formatSellingUnitWithContent(inheritedUnit, contentQty, contentUnit);
          const packLabel = variant.variant_name || (contentUnit ? formattedSelling : (contentQty ? `${contentQty} ${inheritedUnit}` : inheritedUnit));
          const variantItem = {
            ...variant,
            name: `${parentProduct.name} — ${packLabel}`,
            unit: inheritedUnit,
            content_quantity: contentQty,
            content_unit: contentUnit,
            category_id: parentProduct.category_id,
            category: parentProduct.category,
          };
          updateQty(variantItem, delta);
        }}
      />

      {/* Archived Product Conflict Modal (Graceful handling of 409 stale cart items) */}
      <ConfirmDialog
        visible={!!archivedItemConflict}
        title="Unavailable Product"
        message={`${archivedItemConflict?.message || 'A product in your cart has been archived and cannot be sold.'}\n\nWould you like to remove this item from your cart? Other items will be preserved.`}
        confirmLabel="Remove Unavailable Item"
        cancelLabel="Keep Cart & Close"
        variant="destructive"
        onConfirm={() => {
          if (archivedItemConflict?.itemId) {
            setCart((prev) => {
              const next = { ...prev };
              delete next[archivedItemConflict.itemId];
              return next;
            });
            setIdempotencyKey(null);
          }
          setArchivedItemConflict(null);
          setShowConfirmModal(false);
          loadProducts();
          Toast.show({
            type: 'info',
            text1: 'Item Removed',
            text2: 'Unavailable item was removed from cart.',
          });
        }}
        onCancel={() => {
          setArchivedItemConflict(null);
          setShowConfirmModal(false);
          loadProducts();
        }}
      />

      {/* Checkout Timeout State Modal */}
      {checkoutTimeout && (
        <TimeoutState
          onRetry={() => {
            const keyToRetry = checkoutTimeout.activeKey;
            setCheckoutTimeout(null);
            executeCheckout();
          }}
          onCancel={() => setCheckoutTimeout(null)}
        />
      )}

      {/* Session Expired Sheet (Cart preserved) */}
      <SessionExpiredSheet
        visible={sessionExpired}
        onLoginSuccess={() => setSessionExpired(false)}
        onDismiss={() => setSessionExpired(false)}
      />

      {/* Undo Removed Cart Line */}
      {undoRemovedCartLine && (
        <UndoSnackbar
          message={`Removed "${undoRemovedCartLine.product.name}" from cart`}
          onUndo={() => {
            const line = undoRemovedCartLine;
            setUndoRemovedCartLine(null);
            setCart((prev) => ({
              ...prev,
              [line.product.id]: {
                item: line.product,
                qty: line.qty,
                finalPrice: line.finalPrice,
              },
            }));
          }}
          onDismiss={() => setUndoRemovedCartLine(null)}
        />
      )}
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
  receiptFooterText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#0F172A',
    textAlign: 'center',
    marginTop: 4,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  receiptSubFooterText: {
    fontSize: 8,
    fontWeight: '600',
    color: '#64748B',
    textAlign: 'center',
    marginTop: 2,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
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
  checkoutActionsRow: {
    flexDirection: 'column',
    gap: 10,
    marginTop: 14,
    marginBottom: 12,
    width: '100%',
  },
  saveSaleBtn: {
    width: '100%',
    height: 52,
    borderWidth: 1.5,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveSaleBtnText: {
    fontSize: 16,
    fontWeight: '800',
  },
  printBillBtn: {
    width: '100%',
    height: 52,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  printBtnContent: { flexDirection: 'row', alignItems: 'center' },
  printBtnText: { fontSize: 15, fontWeight: '700', color: '#FFFFFF' },
  cashDrawerHeaderBtn: {
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  cashDrawerHeaderBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#047857',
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
