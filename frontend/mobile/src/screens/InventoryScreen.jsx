// src/screens/InventoryScreen.jsx
import React, { useState, useCallback, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  TextInput,
  FlatList,
  ActivityIndicator,
  Modal,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  Alert,
} from 'react-native';
import Toast from 'react-native-toast-message';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { productService, categoryService, formatMoney } from '../services/api';
import { mapApiError } from '../services/apiError';
import { useTheme } from '../theme/ThemeContext';
import { useAuth } from '../context/AuthContext';
import AppHeader from '../components/AppHeader';
import SkeletonCard from '../components/SkeletonCard';
import AddCategoryModal from '../components/AddCategoryModal';
import { SyncStatusBar } from '../components/SyncStatusBar';
import { ReceiveStockModal } from '../components/ReceiveStockModal';

const getIcon = (category) => {
  switch (category?.toLowerCase()) {
    case 'mobile':
      return '🔌';
    case 'pharmacy':
      return '💊';
    default:
      return '🏷️';
  }
};

const UNITS = [
  'Piece',
  'Packet',
  'Box',
  'Carton',
  'Bottle',
  'Kilogram',
  'Gram',
  'Litre',
  'Dozen',
  'Bag',
];

const initialFormState = {
  name: '',
  category_id: '',
  stock: '0',
  cost_price: '',
  sale_price: '',
  unit: 'Piece',
  sku: '',
  min_stock: '5',
};

export default function InventoryScreen() {
  const { colors, isDark } = useTheme();
  const { cashier } = useAuth();
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [lowStockFilter, setLowStockFilter] = useState(false);

  // Load categories on mount
  useEffect(() => {
    const loadCategories = async () => {
      try {
        const data = await categoryService.getCategories();
        setCategories(data);
      } catch (e) {
        // Fallback default categories; failure is surfaced in development diagnostics
        if (typeof __DEV__ !== 'undefined' && __DEV__ && typeof console !== 'undefined') {
          console.warn(
            '[Raftaar Flow] Inventory: failed to load categories, using defaults: ' +
              mapApiError(e).userMessage,
          );
        }
        setCategories(['Mobile', 'Pharmacy', 'General']);
      }
    };
    loadCategories();
  }, []);

  // Add Product modal state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isAddCategoryModalOpen, setIsAddCategoryModalOpen] = useState(false);
  const [formData, setFormData] = useState(initialFormState);
  const [isSaving, setIsSaving] = useState(false);

  // Edit Product modal state
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [editFormData, setEditFormData] = useState(initialFormState);
  const [isUpdating, setIsUpdating] = useState(false);

  const handleCategoryCreated = (newCat) => {
    if (!newCat) return;
    setCategories((prev) => {
      const exists = prev.some((c) =>
        typeof c === 'object' ? c.id === newCat.id : String(c) === String(newCat.name)
      );
      return exists ? prev : [newCat, ...prev];
    });
    setFormData((prev) => ({
      ...prev,
      category_id: String(newCat.id),
    }));
  };

  // Receiving Stock Modal state (REC-01..05)
  const [isReceivingModalOpen, setIsReceivingModalOpen] = useState(false);
  const [receivingProduct, setReceivingProduct] = useState(null);

  // Active vs Archived Catalog Tab (INV-04)
  const [catalogTab, setCatalogTab] = useState('active'); // 'active' | 'archived'

  // Stock adjustment in-flight tracker
  const [isAdjustingProductId, setIsAdjustingProductId] = useState(null);

  // M4 Stock Movement History modal state
  const [showMovementsModal, setShowMovementsModal] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [movements, setMovements] = useState([]);
  const [movementsLoading, setMovementsLoading] = useState(false);
  const [movementsOffset, setMovementsOffset] = useState(0);
  const [hasMoreMovements, setHasMoreMovements] = useState(true);
  const MOVEMENTS_LIMIT = 20;

  const fetchProducts = useCallback(async () => {
    try {
      const activeOnly = catalogTab === 'active';
      const data = await productService.getProducts({
        low_stock: lowStockFilter,
        active_only: activeOnly,
      });
      // Filter client-side if needed for tab
      const tabFiltered = activeOnly
        ? data.filter((p) => p.is_active !== false)
        : data.filter((p) => p.is_active === false);
      setProducts(tabFiltered);
    } catch (e) {
      Toast.show({ type: 'error', text1: 'Connection Error', text2: mapApiError(e).userMessage });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [lowStockFilter, catalogTab]);

  const fetchCategories = useCallback(async () => {
    try {
      const data = await categoryService.getCategories();
      setCategories(data);
    } catch (_) {
      setCategories(['Mobile', 'Pharmacy', 'General']);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      fetchProducts();
    }, [fetchProducts])
  );

  const onRefresh = () => {
    setRefreshing(true);
    fetchProducts();
  };

  const stats = useMemo(() => {
    let units = 0;
    let value = 0;
    let lowStock = 0;
    products.forEach((p) => {
      units += p.stock;
      value += p.stock * Number(p.cost_price || 0);
      if (p.stock <= (p.min_stock || 0)) lowStock++;
    });
    return { units, value, lowStock, active: products.length };
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.sku && p.sku.toLowerCase().includes(q))
    );
  }, [products, search]);

  const handleStockChange = async (product, delta) => {
    const newStock = product.stock + delta;
    if (newStock < 0) {
      Toast.show({ type: 'error', text1: 'Stock limit', text2: 'Stock cannot be negative.' });
      return;
    }

    if (isAdjustingProductId === product.id) return;
    setIsAdjustingProductId(product.id);

    try {
      await productService.adjustStock(product.id, newStock, 'Manual stepper adjustment');
      // Update local state with confirmed server response
      setProducts((prev) =>
        prev.map((p) => (p.id === product.id ? { ...p, stock: newStock } : p))
      );
    } catch (e) {
      Toast.show({ type: 'error', text1: 'Stock Adjustment Failed', text2: mapApiError(e).userMessage });
    } finally {
      setIsAdjustingProductId(null);
    }
  };

  // Movement history functions
  const loadMovements = async (productId, offset = 0, reset = false) => {
    setMovementsLoading(true);
    try {
      const data = await productService.getProductMovements(productId, {
        limit: MOVEMENTS_LIMIT,
        offset,
      });
      if (reset) {
        setMovements(data);
        setMovementsOffset(data.length);
      } else {
        setMovements((prev) => [...prev, ...data]);
        setMovementsOffset((prev) => prev + data.length);
      }
      setHasMoreMovements(data.length === MOVEMENTS_LIMIT);
    } catch (e) {
      Toast.show({ type: 'error', text1: 'Movement History Error', text2: mapApiError(e).userMessage });
    } finally {
      setMovementsLoading(false);
    }
  };

  const openMovementsModal = (product) => {
    setSelectedProduct(product);
    setMovements([]);
    setMovementsOffset(0);
    setHasMoreMovements(true);
    setShowMovementsModal(true);
    loadMovements(product.id, 0, true);
  };

  const closeMovementsModal = () => {
    setShowMovementsModal(false);
    setSelectedProduct(null);
    setMovements([]);
  };

  const loadMoreMovements = () => {
    if (!movementsLoading && hasMoreMovements && selectedProduct) {
      loadMovements(selectedProduct.id, movementsOffset, false);
    }
  };

  const handleAddProduct = async () => {
    const { name, category_id, stock, cost_price, sale_price, unit, sku, min_stock } = formData;

    if (!name.trim()) return Toast.show({ type: 'error', text1: 'Missing Field', text2: 'Product name is required.' });
    if (!category_id) return Toast.show({ type: 'error', text1: 'Missing Field', text2: 'Please select a category before adding this product.' });
    if (!sale_price) return Toast.show({ type: 'error', text1: 'Missing Field', text2: 'Default sale price is required.' });

    setIsSaving(true);
    try {
      await productService.createProduct({
        name: name.trim(),
        category_id: category_id ? parseInt(category_id, 10) : null,
        cost_price: Number(cost_price) || 0,
        sale_price: Number(sale_price) || 0,
        stock: Number(stock) || 0,
        unit: unit || 'Piece',
        sku: sku.trim() || undefined,
        min_stock: Number(min_stock) || 5,
      });

      setIsAddModalOpen(false);
      setFormData(initialFormState);
      fetchProducts();
      fetchCategories();
      Toast.show({ type: 'success', text1: 'Success', text2: 'Product added to inventory!' });
    } catch (e) {
      Toast.show({ type: 'error', text1: 'Could not add product', text2: mapApiError(e).userMessage });
    } finally {
      setIsSaving(false);
    }
  };

  const openEditModal = (product) => {
    setEditingProduct(product);
    setEditFormData({
      name: product.name,
      category_id: product.category_id ? String(product.category_id) : '',
      stock: String(product.stock || 0),
      cost_price: String(product.cost_price || '0'),
      sale_price: String(product.sale_price || '0'),
      unit: product.unit || 'Piece',
      sku: product.sku || '',
      min_stock: String(product.min_stock || 5),
    });
    setIsEditModalOpen(true);
  };

  const handleUpdateProduct = async () => {
    if (!editingProduct) return;
    const { name, category_id, cost_price, sale_price, unit, sku, min_stock } = editFormData;

    if (!name.trim()) return Toast.show({ type: 'error', text1: 'Missing Field', text2: 'Product name is required.' });
    if (!category_id) return Toast.show({ type: 'error', text1: 'Missing Field', text2: 'Please select a category.' });
    if (!sale_price) return Toast.show({ type: 'error', text1: 'Missing Field', text2: 'Default sale price is required.' });

    setIsUpdating(true);
    try {
      const updated = await productService.updateProduct(editingProduct.id, {
        name: name.trim(),
        category_id: category_id ? parseInt(category_id, 10) : null,
        cost_price: Number(cost_price) || 0,
        sale_price: Number(sale_price) || 0,
        unit: unit || 'Piece',
        sku: sku.trim() || undefined,
        min_stock: Number(min_stock) || 5,
        version: editingProduct.version,
      });

      setProducts((prev) => prev.map((p) => (p.id === editingProduct.id ? updated : p)));
      setIsEditModalOpen(false);
      setEditingProduct(null);
      fetchProducts();
      Toast.show({ type: 'success', text1: 'Success', text2: 'Product updated successfully!' });
    } catch (e) {
      Toast.show({ type: 'error', text1: 'Update Failed', text2: mapApiError(e).userMessage });
    } finally {
      setIsUpdating(false);
    }
  };

  const handleArchiveProduct = (product) => {
    Alert.alert(
      'Archive Product',
      `Are you sure you want to archive "${product.name}"? It will be removed from register checkout.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Archive',
          style: 'destructive',
          onPress: async () => {
            try {
              await productService.archiveProduct(product.id);
              setIsEditModalOpen(false);
              setEditingProduct(null);
              fetchProducts();
              Toast.show({ type: 'success', text1: 'Archived', text2: `${product.name} archived.` });
            } catch (err) {
              Toast.show({ type: 'error', text1: 'Error', text2: mapApiError(err).userMessage });
            }
          },
        },
      ]
    );
  };

  const handleRestoreProduct = async (product) => {
    try {
      await productService.restoreProduct(product.id);
      setIsEditModalOpen(false);
      setEditingProduct(null);
      fetchProducts();
      Toast.show({ type: 'success', text1: 'Restored', text2: `${product.name} restored to catalog!` });
    } catch (err) {
      Toast.show({ type: 'error', text1: 'Error', text2: mapApiError(err).userMessage });
    }
  };

  const openReceiveModal = (product) => {
    setReceivingProduct(product);
    setIsReceivingModalOpen(true);
  };

  const formatTimestamp = (ts) => {
    if (!ts) return 'N/A';
    try {
      const d = new Date(ts);
      return (
        d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) +
        ' ' +
        d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
      );
    } catch (_) {
      return ts;
    }
  };

  const renderHeader = () => (
    <View style={styles.headerContainer}>
      {/* Title & Action Section */}
      <View style={styles.titleSection}>
        <Text style={[styles.sectionEyebrow, { color: colors.primary }]}>STOCK CONTROL</Text>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Inventory</Text>
        <Text style={[styles.sectionDesc, { color: colors.textMuted }]}>
          Track stock levels and add new products to your register.
        </Text>
      </View>

      {/* Full-width + Add Inventory Emerald CTA */}
      <TouchableOpacity
        style={[styles.addInventoryBtn, { backgroundColor: colors.primary }]}
        onPress={() => setIsAddModalOpen(true)}
        activeOpacity={0.8}
      >
        <Text style={[styles.addInventoryBtnText, { color: colors.onPrimary }]}>+ Add Inventory</Text>
      </TouchableOpacity>

      {/* Stacked KPI Cards (Figma Replicated) */}
      <View style={styles.kpiStack}>
        {/* Total Stock Units */}
        <View style={[styles.kpiCardStacked, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={[styles.kpiIconBox, { backgroundColor: '#EFF6FF' }]}>
            <Text style={{ fontSize: 20 }}>⬡</Text>
          </View>
          <Text style={[styles.kpiStackedLabel, { color: colors.textMuted }]}>Total stock units</Text>
          <Text style={[styles.kpiStackedValue, { color: colors.text }]}>{stats.units}</Text>
          <Text style={[styles.kpiStackedSub, { color: colors.textMuted }]}>{stats.active} active products</Text>
        </View>

        {/* Inventory Value */}
        <View style={[styles.kpiCardStacked, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={[styles.kpiIconBox, { backgroundColor: '#F5F3FF' }]}>
            <Text style={{ fontSize: 20 }}>📦</Text>
          </View>
          <Text style={[styles.kpiStackedLabel, { color: colors.textMuted }]}>Inventory value</Text>
          <Text style={[styles.kpiStackedValue, { color: colors.text }]}>{formatMoney(stats.value)}</Text>
          <Text style={[styles.kpiStackedSub, { color: colors.textMuted }]}>At purchase cost</Text>
        </View>

        {/* Low Stock Items */}
        <TouchableOpacity
          style={[
            styles.kpiCardStacked,
            { backgroundColor: colors.card, borderColor: colors.cardBorder },
            lowStockFilter && { borderColor: colors.warning, backgroundColor: colors.surfaceSubtle },
          ]}
          onPress={() => setLowStockFilter(!lowStockFilter)}
          activeOpacity={0.7}
        >
          <View style={[styles.kpiIconBox, { backgroundColor: '#FEF2F2' }]}>
            <Text style={{ fontSize: 20 }}>📈</Text>
          </View>
          <Text style={[styles.kpiStackedLabel, { color: colors.textMuted }]}>Low stock items</Text>
          <Text style={[styles.kpiStackedValue, { color: stats.lowStock > 0 ? colors.danger : colors.text }]}>
            {stats.lowStock}
          </Text>
          <Text style={[styles.kpiStackedSub, { color: stats.lowStock > 0 ? colors.danger : colors.textMuted }]}>
            {lowStockFilter ? 'Showing low stock (tap to reset)' : 'Needs attention'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Catalog Tab Selector (Active vs Archived - INV-04) */}
      <View style={styles.catalogTabRow}>
        <TouchableOpacity
          style={[styles.catalogTab, catalogTab === 'active' && styles.catalogTabActive]}
          onPress={() => setCatalogTab('active')}
        >
          <Text style={[styles.catalogTabText, catalogTab === 'active' && styles.catalogTabTextActive]}>
            Active Catalog ({stats.active})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.catalogTab, catalogTab === 'archived' && styles.catalogTabActive]}
          onPress={() => setCatalogTab('archived')}
        >
          <Text style={[styles.catalogTabText, catalogTab === 'archived' && styles.catalogTabTextActive]}>
            Archived Products
          </Text>
        </TouchableOpacity>
      </View>

      {/* Section Header & Search */}
      <View style={styles.allProductsHeader}>
        <Text style={[styles.allProductsTitle, { color: colors.text }]}>
          {catalogTab === 'active' ? 'Active products' : 'Archived products'}
        </Text>
        <Text style={[styles.allProductsSub, { color: colors.textMuted }]}>
          {catalogTab === 'active'
            ? 'Adjust quantities as new stock arrives.'
            : 'Archived products are hidden from the register.'}
        </Text>
      </View>

      <View
        style={[
          styles.searchBox,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <Text style={{ fontSize: 16, color: colors.textMuted }}>🔍</Text>
        <TextInput
          style={[styles.searchInput, { color: colors.text }]}
          placeholder="Search products by name or SKU"
          placeholderTextColor={colors.textMuted}
          value={search}
          onChangeText={setSearch}
        />
      </View>
    </View>
  );

  const renderItem = ({ item }) => {
    const isLow = item.stock <= (item.min_stock ?? 5);
    const catLabel = item.category_name || item.category || '';
    const unitLabel = item.unit || 'Piece';

    return (
      <View
        style={[
          styles.itemRow,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
          },
        ]}
      >
        <View style={styles.itemLeft}>
          <View style={[styles.itemIconBox, { backgroundColor: colors.surfaceMuted }]}>
            <Text style={{ fontSize: 20 }}>{getIcon(catLabel)}</Text>
          </View>
          <View style={styles.itemInfo}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={[styles.itemName, { color: colors.text, flexShrink: 1 }]} numberOfLines={1}>
                {item.name}
              </Text>
              {isLow && (
                <View style={{ backgroundColor: isDark ? '#3D1D20' : '#FEF2F2', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 }}>
                  <Text style={{ fontSize: 10, fontWeight: '800', color: colors.danger }}>LOW</Text>
                </View>
              )}
            </View>
            <Text style={[styles.itemMeta, { color: colors.textSecondary }]} numberOfLines={1}>
              SKU: {item.sku} {catLabel ? `• ${catLabel}` : ''}
            </Text>
            <Text style={[styles.itemPrice, { color: colors.textSecondary }]} numberOfLines={1}>
              Cost {formatMoney(item.cost_price)} • Sale {formatMoney(item.sale_price)} • {item.stock} {unitLabel}
            </Text>
          </View>
        </View>

        <View style={styles.itemActions}>
          {/* Edit Product Action Button */}
          <TouchableOpacity
            style={[
              styles.historyBtn,
              { backgroundColor: colors.surfaceMuted, borderColor: colors.border },
            ]}
            onPress={() => openEditModal(item)}
            accessibilityRole="button"
            accessibilityLabel={`Edit product ${item.name}`}
          >
            <Text style={{ fontSize: 13 }}>✏️</Text>
          </TouchableOpacity>

          {/* Restored Movement History Trigger Button */}
          <TouchableOpacity
            style={[
              styles.historyBtn,
              { backgroundColor: colors.surfaceMuted, borderColor: colors.border },
            ]}
            onPress={() => openMovementsModal(item)}
            accessibilityLabel={`View movement history for ${item.name}`}
          >
            <Text style={{ fontSize: 13 }}>📜</Text>
          </TouchableOpacity>

          {/* Quick Receive Stock Button (REC-01..05) */}
          <TouchableOpacity
            style={[
              styles.historyBtn,
              { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' },
            ]}
            onPress={() => openReceiveModal(item)}
            accessibilityLabel={`Receive stock for ${item.name}`}
          >
            <Text style={{ fontSize: 13 }}>📥</Text>
          </TouchableOpacity>

          {/* Stepper Stock Adjustment */}
          <View style={[styles.stepper, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Pressable
              style={styles.stepBtn}
              onPress={() => handleStockChange(item, -1)}
              disabled={isAdjustingProductId === item.id}
            >
              <Text style={[styles.stepBtnText, { color: colors.primary }]}>−</Text>
            </Pressable>
            <Text style={[styles.stepQty, { color: colors.text }]}>{item.stock}</Text>
            <Pressable
              style={styles.stepBtn}
              onPress={() => handleStockChange(item, 1)}
              disabled={isAdjustingProductId === item.id}
            >
              <Text style={[styles.stepBtnText, { color: colors.primary }]}>+</Text>
            </Pressable>
          </View>
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top']}>
      {/* Official Top App Header */}
      <AppHeader subtitle="INVENTORY MANAGEMENT" />
      <SyncStatusBar />

      {/* Main List with Skeleton Loading */}
      {loading ? (
        <ScrollView contentContainerStyle={styles.loadingContainer} showsVerticalScrollIndicator={false}>
          <SkeletonCard type="kpi" />
          <SkeletonCard type="kpi" />
          <SkeletonCard type="kpi" />
          <SkeletonCard type="row" />
          <SkeletonCard type="row" />
          <SkeletonCard type="row" />
        </ScrollView>
      ) : (
        <FlatList
          data={filteredProducts}
          keyExtractor={(item) => String(item.id)}
          renderItem={renderItem}
          ListHeaderComponent={renderHeader}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} />
          }
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={{ fontSize: 40, marginBottom: 8 }}>📦</Text>
              <Text style={[styles.emptyTitle, { color: colors.text }]}>No Products Found</Text>
              <Text style={[styles.emptySub, { color: colors.textSecondary }]}>
                {search ? 'Try clearing your search query.' : 'Add your first product to get started.'}
              </Text>
            </View>
          }
        />
      )}

      {/* Add Product Modal */}
      <Modal
        visible={isAddModalOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setIsAddModalOpen(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={[styles.modalContainer, { backgroundColor: colors.surface }]}
        >
          <ScrollView contentContainerStyle={styles.modalScrollContent}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={[styles.modalTitle, { color: colors.text }]}>New Product</Text>
                <Text style={[styles.modalSubtitle, { color: colors.textSecondary }]}>
                  Create catalog item with tracked stock.
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setIsAddModalOpen(false)}
                style={[styles.closeBtn, { backgroundColor: colors.surfaceMuted }]}
              >
                <Text style={{ fontSize: 16, color: colors.textSecondary }}>✕</Text>
              </TouchableOpacity>
            </View>

            <Text style={[styles.label, { color: colors.text }]}>Product Name *</Text>
            <TextInput
              style={[
                styles.input,
                { backgroundColor: colors.input, borderColor: colors.border, color: colors.text },
              ]}
              placeholder="e.g. Panadol 500mg"
              placeholderTextColor={colors.textSecondary}
              value={formData.name}
              onChangeText={(t) => setFormData((prev) => ({ ...prev, name: t }))}
            />

            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, marginTop: 4 }}>
              <Text style={[styles.label, { color: colors.text, marginBottom: 0 }]}>Category *</Text>
              <TouchableOpacity
                onPress={() => setIsAddCategoryModalOpen(true)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  paddingHorizontal: 12,
                  paddingVertical: 6,
                  borderRadius: 10,
                  backgroundColor: colors.surfaceSubtle,
                  borderWidth: 1,
                  borderColor: colors.primary,
                }}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Add Category"
              >
                <Text style={{ fontSize: 13, fontWeight: '800', color: colors.primary }}>+ Add Category</Text>
              </TouchableOpacity>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
              {categories.map((c) => {
                const catId = typeof c === 'object' ? String(c.id) : String(c);
                const catName = typeof c === 'object' ? c.name : String(c);
                const isSelected = String(formData.category_id) === catId || formData.category_id === catName;
                return (
                  <TouchableOpacity
                    key={catId}
                    style={[
                      styles.modalCatPill,
                      { backgroundColor: colors.card, borderColor: colors.border },
                      isSelected && { backgroundColor: colors.primary, borderColor: colors.primary },
                    ]}
                    onPress={() =>
                      setFormData((prev) => ({
                        ...prev,
                        category_id: isSelected ? '' : catId,
                      }))
                    }
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.modalCatText,
                        { color: colors.textSecondary },
                        isSelected && { color: colors.onPrimary, fontWeight: '700' },
                      ]}
                    >
                      {catName}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {/* Unit Selection */}
            <Text style={[styles.label, { color: colors.text }]}>Unit of Measurement *</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
              {UNITS.map((u) => {
                const isSelected = (formData.unit || 'Piece') === u;
                return (
                  <TouchableOpacity
                    key={u}
                    style={[
                      styles.modalCatPill,
                      { backgroundColor: colors.card, borderColor: colors.border },
                      isSelected && { backgroundColor: colors.primary, borderColor: colors.primary },
                    ]}
                    onPress={() => setFormData((prev) => ({ ...prev, unit: u }))}
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.modalCatText,
                        { color: colors.textSecondary },
                        isSelected && { color: colors.onPrimary, fontWeight: '700' },
                      ]}
                    >
                      {u}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {/* Barcode / SKU Input */}
            <Text style={[styles.label, { color: colors.text }]}>Barcode / SKU <Text style={{ color: colors.textMuted, fontWeight: '400' }}>(Optional)</Text></Text>
            <TextInput
              style={[
                styles.input,
                { backgroundColor: colors.input, borderColor: colors.border, color: colors.text },
              ]}
              placeholder="Auto-generated if left blank"
              placeholderTextColor={colors.textSecondary}
              value={formData.sku}
              onChangeText={(t) => setFormData((prev) => ({ ...prev, sku: t }))}
            />

            <Text style={[styles.label, { color: colors.text }]}>Opening Stock *</Text>
            <TextInput
              style={[
                styles.input,
                { backgroundColor: colors.input, borderColor: colors.border, color: colors.text },
              ]}
              placeholder="0"
              placeholderTextColor={colors.textSecondary}
              keyboardType="numeric"
              value={formData.stock}
              onChangeText={(t) => setFormData((prev) => ({ ...prev, stock: t }))}
            />

            <Text style={[styles.label, { color: colors.text }]}>Low-Stock Alert Threshold</Text>
            <TextInput
              style={[
                styles.input,
                { backgroundColor: colors.input, borderColor: colors.border, color: colors.text },
              ]}
              placeholder="5"
              placeholderTextColor={colors.textSecondary}
              keyboardType="numeric"
              value={formData.min_stock}
              onChangeText={(t) => setFormData((prev) => ({ ...prev, min_stock: t }))}
            />

            <Text style={[styles.label, { color: colors.text }]}>Purchase Price (Rs.)</Text>
            <TextInput
              style={[
                styles.input,
                { backgroundColor: colors.input, borderColor: colors.border, color: colors.text },
              ]}
              placeholder="0.00"
              placeholderTextColor={colors.textSecondary}
              keyboardType="numeric"
              value={formData.cost_price}
              onChangeText={(t) => setFormData((prev) => ({ ...prev, cost_price: t }))}
            />

            <Text style={[styles.label, { color: colors.text }]}>Default Sale Price (Rs.) *</Text>
            <TextInput
              style={[
                styles.input,
                { backgroundColor: colors.input, borderColor: colors.border, color: colors.text },
              ]}
              placeholder="0.00"
              placeholderTextColor={colors.textSecondary}
              keyboardType="numeric"
              value={formData.sale_price}
              onChangeText={(t) => setFormData((prev) => ({ ...prev, sale_price: t }))}
            />

            {/* Real-time Profit Indicator */}
            {(() => {
              const cost = parseFloat(formData.cost_price);
              const sale = parseFloat(formData.sale_price);

              if (
                formData.cost_price === '' ||
                formData.sale_price === '' ||
                isNaN(cost) ||
                isNaN(sale) ||
                sale <= 0 ||
                cost < 0
              ) {
                return null;
              }

              const profit = sale - cost;
              const margin = (profit / sale) * 100;
              const isLoss = profit < 0;
              const isZero = profit === 0;
              const isLowMargin = profit > 0 && margin < 15;
              const indicatorColor = isLoss
                ? '#EF4444'
                : isZero
                ? (isDark ? '#94A3B8' : '#64748B')
                : isLowMargin
                ? '#F59E0B'
                : '#10A37F';
              const marginDisplay = Math.round(margin);
              const profitFormatted = Math.abs(profit).toLocaleString('en-IN', {
                minimumFractionDigits: 0,
                maximumFractionDigits: 2,
              });

              let label = `Profit: Rs. ${profitFormatted} (${marginDisplay}% margin)`;
              if (isLoss) {
                label = `Loss: Rs. ${profitFormatted} (${marginDisplay}% margin)`;
              } else if (isZero) {
                label = `Zero Profit: Rs. 0 (0% margin)`;
              }

              return (
                <View
                  testID="profit-indicator"
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    marginTop: 6,
                    marginBottom: 12,
                    paddingHorizontal: 14,
                    paddingVertical: 10,
                    borderRadius: 10,
                    backgroundColor: isDark ? '#1E293B' : '#F8FAFC',
                    borderLeftWidth: 4,
                    borderLeftColor: indicatorColor,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 14,
                      fontWeight: '800',
                      color: indicatorColor,
                    }}
                  >
                    {label}
                  </Text>
                </View>
              );
            })()}

            <TouchableOpacity
              style={[
                styles.submitBtn,
                { backgroundColor: colors.primary },
                isSaving && { opacity: 0.7 },
              ]}
              onPress={handleAddProduct}
              disabled={isSaving}
            >
              {isSaving ? (
                <ActivityIndicator color={colors.onPrimary} />
              ) : (
                <Text style={[styles.submitBtnText, { color: colors.onPrimary }]}>Save Product</Text>
              )}
            </TouchableOpacity>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      {/* Edit Product Modal */}
      <Modal
        visible={isEditModalOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setIsEditModalOpen(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={[styles.modalContainer, { backgroundColor: colors.surface }]}
        >
          <ScrollView contentContainerStyle={styles.modalScrollContent}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={[styles.modalTitle, { color: colors.text }]}>Edit Product</Text>
                <Text style={[styles.modalSubtitle, { color: colors.textSecondary }]}>
                  Update catalog information and prices.
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setIsEditModalOpen(false)}
                style={[styles.closeBtn, { backgroundColor: colors.surfaceMuted }]}
                accessibilityRole="button"
                accessibilityLabel="Close Edit Modal"
              >
                <Text style={{ fontSize: 16, color: colors.textSecondary }}>✕</Text>
              </TouchableOpacity>
            </View>

            <Text style={[styles.label, { color: colors.text }]}>Product Name *</Text>
            <TextInput
              style={[
                styles.input,
                { backgroundColor: colors.input, borderColor: colors.border, color: colors.text },
              ]}
              placeholder="e.g. Panadol 500mg"
              placeholderTextColor={colors.textSecondary}
              value={editFormData.name}
              onChangeText={(t) => setEditFormData((prev) => ({ ...prev, name: t }))}
            />

            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, marginTop: 4 }}>
              <Text style={[styles.label, { color: colors.text, marginBottom: 0 }]}>Category *</Text>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
              {categories.map((c) => {
                const catId = typeof c === 'object' ? String(c.id) : String(c);
                const catName = typeof c === 'object' ? c.name : String(c);
                const isSelected = String(editFormData.category_id) === catId || editFormData.category_id === catName;
                return (
                  <TouchableOpacity
                    key={catId}
                    style={[
                      styles.modalCatPill,
                      { backgroundColor: colors.card, borderColor: colors.border },
                      isSelected && { backgroundColor: colors.primary, borderColor: colors.primary },
                    ]}
                    onPress={() =>
                      setEditFormData((prev) => ({
                        ...prev,
                        category_id: catId,
                      }))
                    }
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.modalCatText,
                        { color: colors.textSecondary },
                        isSelected && { color: colors.onPrimary, fontWeight: '700' },
                      ]}
                    >
                      {catName}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {/* Unit Selection */}
            <Text style={[styles.label, { color: colors.text }]}>Unit of Measurement *</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
              {UNITS.map((u) => {
                const isSelected = (editFormData.unit || 'Piece') === u;
                return (
                  <TouchableOpacity
                    key={u}
                    style={[
                      styles.modalCatPill,
                      { backgroundColor: colors.card, borderColor: colors.border },
                      isSelected && { backgroundColor: colors.primary, borderColor: colors.primary },
                    ]}
                    onPress={() => setEditFormData((prev) => ({ ...prev, unit: u }))}
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.modalCatText,
                        { color: colors.textSecondary },
                        isSelected && { color: colors.onPrimary, fontWeight: '700' },
                      ]}
                    >
                      {u}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {/* Barcode / SKU Input */}
            <Text style={[styles.label, { color: colors.text }]}>Barcode / SKU</Text>
            <TextInput
              style={[
                styles.input,
                { backgroundColor: colors.input, borderColor: colors.border, color: colors.text },
              ]}
              placeholder="Barcode or SKU"
              placeholderTextColor={colors.textSecondary}
              value={editFormData.sku}
              onChangeText={(t) => setEditFormData((prev) => ({ ...prev, sku: t }))}
            />

            <Text style={[styles.label, { color: colors.text }]}>Low-Stock Alert Threshold</Text>
            <TextInput
              style={[
                styles.input,
                { backgroundColor: colors.input, borderColor: colors.border, color: colors.text },
              ]}
              placeholder="5"
              placeholderTextColor={colors.textSecondary}
              keyboardType="numeric"
              value={editFormData.min_stock}
              onChangeText={(t) => setEditFormData((prev) => ({ ...prev, min_stock: t }))}
            />

            <Text style={[styles.label, { color: colors.text }]}>Purchase Price (Rs.)</Text>
            <TextInput
              style={[
                styles.input,
                { backgroundColor: colors.input, borderColor: colors.border, color: colors.text },
              ]}
              placeholder="0.00"
              placeholderTextColor={colors.textSecondary}
              keyboardType="numeric"
              value={editFormData.cost_price}
              onChangeText={(t) => setEditFormData((prev) => ({ ...prev, cost_price: t }))}
            />

            <Text style={[styles.label, { color: colors.text }]}>Default Sale Price (Rs.) *</Text>
            <TextInput
              style={[
                styles.input,
                { backgroundColor: colors.input, borderColor: colors.border, color: colors.text },
              ]}
              placeholder="0.00"
              placeholderTextColor={colors.textSecondary}
              keyboardType="numeric"
              value={editFormData.sale_price}
              onChangeText={(t) => setEditFormData((prev) => ({ ...prev, sale_price: t }))}
            />

            {/* Real-time Profit Indicator in Edit Modal */}
            {(() => {
              const cost = parseFloat(editFormData.cost_price);
              const sale = parseFloat(editFormData.sale_price);

              if (
                editFormData.cost_price === '' ||
                editFormData.sale_price === '' ||
                isNaN(cost) ||
                isNaN(sale) ||
                sale <= 0 ||
                cost < 0
              ) {
                return null;
              }

              const profit = sale - cost;
              const margin = (profit / sale) * 100;
              const isLoss = profit < 0;
              const isZero = profit === 0;
              const isLowMargin = profit > 0 && margin < 15;
              const indicatorColor = isLoss
                ? '#EF4444'
                : isZero
                ? (isDark ? '#94A3B8' : '#64748B')
                : isLowMargin
                ? '#F59E0B'
                : '#10A37F';
              const marginDisplay = Math.round(margin);
              const profitFormatted = Math.abs(profit).toLocaleString('en-IN', {
                minimumFractionDigits: 0,
                maximumFractionDigits: 2,
              });

              let label = `Profit: Rs. ${profitFormatted} (${marginDisplay}% margin)`;
              if (isLoss) {
                label = `Loss: Rs. ${profitFormatted} (${marginDisplay}% margin)`;
              } else if (isZero) {
                label = `Zero Profit: Rs. 0 (0% margin)`;
              }

              return (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    marginTop: 6,
                    marginBottom: 12,
                    paddingHorizontal: 14,
                    paddingVertical: 10,
                    borderRadius: 10,
                    backgroundColor: isDark ? '#1E293B' : '#F8FAFC',
                    borderLeftWidth: 4,
                    borderLeftColor: indicatorColor,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 14,
                      fontWeight: '800',
                      color: indicatorColor,
                    }}
                  >
                    {label}
                  </Text>
                </View>
              );
            })()}

            <TouchableOpacity
              style={[
                styles.submitBtn,
                { backgroundColor: colors.primary },
                isUpdating && { opacity: 0.7 },
              ]}
              onPress={handleUpdateProduct}
              disabled={isUpdating}
            >
              {isUpdating ? (
                <ActivityIndicator color={colors.onPrimary} />
              ) : (
                <Text style={[styles.submitBtnText, { color: colors.onPrimary }]}>Save Changes</Text>
              )}
            </TouchableOpacity>

            {/* Quick Receive Stock from Edit Modal */}
            <TouchableOpacity
              style={[styles.submitBtn, { backgroundColor: '#10B981', marginTop: 10 }]}
              onPress={() => {
                setIsEditModalOpen(false);
                openReceiveModal(editingProduct);
              }}
            >
              <Text style={[styles.submitBtnText, { color: '#FFFFFF' }]}>📥 Receive Stock Batch</Text>
            </TouchableOpacity>

            {/* Archive or Restore Product (INV-04) */}
            {editingProduct?.is_active !== false ? (
              <TouchableOpacity
                style={[styles.submitBtn, { backgroundColor: '#EF4444', marginTop: 10 }]}
                onPress={() => handleArchiveProduct(editingProduct)}
              >
                <Text style={[styles.submitBtnText, { color: '#FFFFFF' }]}>Archive Product</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={[styles.submitBtn, { backgroundColor: '#059669', marginTop: 10 }]}
                onPress={() => handleRestoreProduct(editingProduct)}
              >
                <Text style={[styles.submitBtnText, { color: '#FFFFFF' }]}>Restore to Catalog</Text>
              </TouchableOpacity>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      {/* Restored M4 Stock Movement History Modal */}
      <Modal
        visible={showMovementsModal}
        animationType="slide"
        transparent
        onRequestClose={closeMovementsModal}
      >
        <View style={[styles.modalOverlay, { backgroundColor: colors.overlay }]}>
          <View style={[styles.movementModalContent, { backgroundColor: colors.surface }]}>
            <View style={styles.movementModalHeader}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={[styles.movementModalTitle, { color: colors.text }]} numberOfLines={1}>
                  {selectedProduct?.name || 'Product'}
                </Text>
                <Text style={[styles.movementModalSub, { color: colors.textSecondary }]}>
                  SKU: {selectedProduct?.sku || 'N/A'} • Current Stock: {selectedProduct?.stock ?? 0}
                </Text>
              </View>
              <TouchableOpacity
                onPress={closeMovementsModal}
                style={[styles.closeBtn, { backgroundColor: colors.surfaceMuted }]}
              >
                <Text style={{ fontSize: 16, color: colors.textSecondary }}>✕</Text>
              </TouchableOpacity>
            </View>

            <View style={[styles.movementDivider, { backgroundColor: colors.border }]} />

            {movementsLoading && movements.length === 0 ? (
              <View style={styles.centerMovement}>
                <ActivityIndicator size="large" color={colors.primary} />
                <Text style={[styles.centerText, { color: colors.textSecondary }]}>
                  Loading audit movement ledger...
                </Text>
              </View>
            ) : movements.length === 0 ? (
              <View style={styles.centerMovement}>
                <Text style={{ fontSize: 36, marginBottom: 8 }}>📋</Text>
                <Text style={[styles.emptyTitle, { color: colors.text }]}>No Movements Recorded</Text>
                <Text style={[styles.emptySub, { color: colors.textSecondary }]}>
                  Stock adjustments and sales deductions will appear in this ledger.
                </Text>
              </View>
            ) : (
              <FlatList
                data={movements}
                keyExtractor={(item) => String(item.id)}
                showsVerticalScrollIndicator={false}
                renderItem={({ item }) => {
                  const isPositive = item.quantity_delta > 0;
                  const deltaColor = isPositive ? colors.accent : colors.error;
                  return (
                    <View
                      style={[
                        styles.movementRow,
                        { borderBottomColor: colors.border },
                      ]}
                    >
                      <View style={{ flex: 1 }}>
                        <View style={styles.movementBadgeRow}>
                          <View
                            style={[
                              styles.movementBadge,
                              { backgroundColor: colors.surfaceMuted },
                            ]}
                          >
                            <Text style={[styles.movementBadgeText, { color: colors.text }]}>
                              {item.movement_type}
                            </Text>
                          </View>
                          <Text style={[styles.movementTime, { color: colors.textSecondary }]}>
                            {formatTimestamp(item.created_at)}
                          </Text>
                        </View>
                        <Text style={[styles.movementReason, { color: colors.textSecondary }]}>
                          Reason: {item.reason || 'None specified'}
                        </Text>
                        {item.actor_reference && (
                          <Text style={[styles.movementActor, { color: colors.textSecondary }]}>
                            By: {item.actor_reference}
                          </Text>
                        )}
                      </View>

                      <View style={{ alignItems: 'flex-end', marginLeft: 12 }}>
                        <Text style={[styles.movementDelta, { color: deltaColor }]}>
                          {isPositive ? `+${item.quantity_delta}` : `${item.quantity_delta}`}
                        </Text>
                        <Text style={[styles.movementTransition, { color: colors.textSecondary }]}>
                          {item.previous_stock} → {item.new_stock}
                        </Text>
                      </View>
                    </View>
                  );
                }}
                onEndReached={loadMoreMovements}
                onEndReachedThreshold={0.3}
                ListFooterComponent={
                  movementsLoading ? (
                    <ActivityIndicator style={{ marginVertical: 12 }} color={colors.primary} />
                  ) : null
                }
              />
            )}

            <TouchableOpacity
              style={[styles.doneMovementBtn, { backgroundColor: colors.primary }]}
              onPress={closeMovementsModal}
            >
              <Text style={[styles.doneMovementText, { color: colors.onPrimary }]}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Add Category Modal */}
      <AddCategoryModal
        visible={isAddCategoryModalOpen}
        onClose={() => setIsAddCategoryModalOpen(false)}
        onSuccess={handleCategoryCreated}
        existingCategories={categories}
      />

      {/* Receive Stock Modal (REC-01..05) */}
      <ReceiveStockModal
        visible={isReceivingModalOpen}
        product={receivingProduct}
        onClose={() => {
          setIsReceivingModalOpen(false);
          setReceivingProduct(null);
        }}
        onSuccess={() => fetchProducts()}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  catalogTabRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
    marginBottom: 6,
  },
  catalogTab: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F8FAFC',
  },
  catalogTabActive: {
    backgroundColor: '#0F172A',
    borderColor: '#0F172A',
  },
  catalogTabText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
  },
  catalogTabTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  appHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  appHeaderLeft: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  logoBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  appHeaderTitle: { fontSize: 18, fontWeight: '800' },
  appHeaderSubtitle: { fontSize: 11, fontWeight: '700', letterSpacing: 1 },
  cashierBadge: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
  },
  cashierBadgeText: { fontSize: 12, fontWeight: '700' },
  headerContainer: { padding: 16, paddingBottom: 8 },
  titleSection: { marginBottom: 12 },
  sectionEyebrow: { fontSize: 11, fontWeight: '800', letterSpacing: 0.8, marginBottom: 4 },
  sectionTitle: { fontSize: 26, fontWeight: '800', marginBottom: 4 },
  sectionDesc: { fontSize: 13, lineHeight: 18 },
  addInventoryBtn: {
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  addInventoryBtnText: { fontSize: 15, fontWeight: '800' },
  kpiStack: { gap: 12, marginBottom: 20 },
  kpiCardStacked: {
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  kpiIconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  kpiStackedLabel: { fontSize: 12, fontWeight: '600', marginBottom: 4 },
  kpiStackedValue: { fontSize: 28, fontWeight: '800', marginBottom: 4 },
  kpiStackedSub: { fontSize: 12, fontWeight: '500' },
  allProductsHeader: { marginBottom: 10 },
  allProductsTitle: { fontSize: 18, fontWeight: '800', marginBottom: 2 },
  allProductsSub: { fontSize: 12, lineHeight: 16 },
  loadingContainer: { padding: 16, gap: 12 },
  statsGrid: { flexDirection: 'row', gap: 8, marginBottom: 16 },
  statCard: {
    flex: 1,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
  },
  statValue: { fontSize: 16, fontWeight: '800', marginBottom: 2 },
  statLabel: { fontSize: 11, fontWeight: '600', textAlign: 'center' },
  searchBarRow: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 48,
  },
  searchInput: { flex: 1, marginLeft: 8, fontSize: 14 },
  addBtn: {
    paddingHorizontal: 16,
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addBtnText: { fontSize: 14, fontWeight: '700' },
  listContent: { paddingBottom: 40 },
  itemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginHorizontal: 16,
    marginBottom: 8,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  itemLeft: { flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 8 },
  itemIconBox: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  itemInfo: { flex: 1 },
  itemName: { fontSize: 14, fontWeight: '700', marginBottom: 2 },
  itemMeta: { fontSize: 12, marginBottom: 2 },
  itemPrice: { fontSize: 11 },
  itemActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  historyBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 10,
    padding: 2,
  },
  stepBtn: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  stepBtnText: { fontSize: 18, fontWeight: '700' },
  stepQty: { fontSize: 14, fontWeight: '800', width: 32, textAlign: 'center' },
  emptyContainer: { alignItems: 'center', justifyContent: 'center', padding: 40 },
  emptyTitle: { fontSize: 18, fontWeight: '800', marginBottom: 4 },
  emptySub: { fontSize: 13, textAlign: 'center' },
  modalContainer: { flex: 1 },
  modalScrollContent: { padding: 24, paddingBottom: 60 },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 20,
  },
  modalTitle: { fontSize: 22, fontWeight: '800', marginBottom: 4 },
  modalSubtitle: { fontSize: 13 },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { fontSize: 13, fontWeight: '700', marginBottom: 6, marginTop: 12 },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 14,
  },
  modalCatPill: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    marginRight: 8,
  },
  modalCatText: { fontSize: 13, fontWeight: '600' },
  submitBtn: { borderRadius: 12, paddingVertical: 16, alignItems: 'center', marginTop: 24 },
  submitBtnText: { fontSize: 16, fontWeight: '700' },
  modalOverlay: { flex: 1, justifyContent: 'flex-end' },
  movementModalContent: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: '80%',
  },
  movementModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  movementModalTitle: { fontSize: 18, fontWeight: '800' },
  movementModalSub: { fontSize: 12, marginTop: 2 },
  movementDivider: { height: 1, marginVertical: 14 },
  centerMovement: { alignItems: 'center', justifyContent: 'center', padding: 40 },
  centerText: { fontSize: 13, marginTop: 8 },
  movementRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  movementBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  movementBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  movementBadgeText: { fontSize: 10, fontWeight: '700' },
  movementTime: { fontSize: 11 },
  movementReason: { fontSize: 12 },
  movementActor: { fontSize: 11, fontStyle: 'italic', marginTop: 2 },
  movementDelta: { fontSize: 16, fontWeight: '800' },
  movementTransition: { fontSize: 11, marginTop: 2 },
  doneMovementBtn: {
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 14,
  },
  doneMovementText: { fontSize: 15, fontWeight: '700' },
});
