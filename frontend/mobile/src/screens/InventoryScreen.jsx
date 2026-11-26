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
} from 'react-native';
import Toast from 'react-native-toast-message';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { productService, categoryService, formatMoney } from '../services/api';
import { mapApiError } from '../services/apiError';
import { useTheme } from '../theme/ThemeContext';
import { useAuth } from '../context/AuthContext';
import AppHeader from '../components/AppHeader';
import SkeletonCard from '../components/SkeletonCard';
import AddCategoryModal from '../components/AddCategoryModal';
import ConfirmDialog from '../components/ConfirmDialog';
import CategoryFilterBar from '../components/CategoryFilterBar';
import CategoryChipSelector from '../components/CategoryChipSelector';
import { SyncStatusBar } from '../components/SyncStatusBar';
import { ReceiveStockModal } from '../components/ReceiveStockModal';
import { groupProductFamilies } from '../utils/productGrouping';
import KeyboardAwareForm from '../components/KeyboardAwareForm';
import BitnekaFooter from '../components/BitnekaFooter';
import {
  getContentUnitSymbol,
  formatSellingUnitWithContent,
} from '../utils/productMeasurement';
import {
  EmptyState,
  NoResultsState,
  SkeletonShimmer,
  ErrorState,
  UnsavedChangesDialog,
  UndoSnackbar,
  InlineFieldValidation,
  SessionExpiredSheet,
} from '../components/states';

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
  'Pack',
  'Bottle',
  'Box',
  'Bag',
  'Carton',
  'Strip',
  'Dozen',
  'kg',
  'g',
  'L',
  'ml',
];

const NET_SIZE_ELIGIBLE_UNITS = ['Pack', 'Packet', 'Bottle', 'Box', 'Bag', 'Carton', 'Strip'];
const isNetSizeEligible = (unit) => {
  if (!unit) return false;
  return NET_SIZE_ELIGIBLE_UNITS.map((u) => u.toLowerCase()).includes(String(unit).toLowerCase());
};

const NET_SIZE_PILLS = ['ml', 'Ltr', 'gm', 'Kg', 'pcs'];
const isPillSelected = (currentVal, pill) => {
  if (!currentVal) return false;
  return getContentUnitSymbol(currentVal).toLowerCase() === getContentUnitSymbol(pill).toLowerCase();
};

const initialFormState = {
  name: '',
  brand: '',
  category_id: '',
  stock: '0',
  cost_price: '',
  sale_price: '',
  unit: 'Piece',
  content_quantity: '',
  content_unit: '',
  sku: '',
  min_stock: '5',
  description: '',
  has_variants: false,
  variants: [],
};

const ProductRow = React.memo(function ProductRow({
  item,
  isDark,
  colors,
  isAdjusting,
  isExpanded,
  onToggleExpand,
  onEdit,
  onHistory,
  onReceive,
  onStockChange,
}) {
  const catLabel = item.category_name || item.category || '';
  const unitLabel = formatSellingUnitWithContent(
    item.unit,
    item.content_quantity ?? item.pack_quantity,
    item.content_unit
  );

  // =========================================================================
  // CASE 1: VARIANT PRODUCT CARD (With Variants) — 2-Row Header + Stacked Sub-rows
  // =========================================================================
  if (item.has_variants && Array.isArray(item.variants) && item.variants.length > 0) {
    const totalVariantStock = item.variants.reduce(
      (sum, v) => sum + parseFloat(v.stock || 0),
      0
    );

    return (
      <View
        style={[
          styles.antiSquishCard,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
          },
        ]}
      >
        {/* Parent Header Row: Left: Icon + Base Name + Total Units | Right: X Variants Pill + Chevron + Edit */}
        <View style={styles.cardRowTop}>
          <View style={styles.cardLeftInfoBlock}>
            <View style={[styles.productIconBadge, { backgroundColor: colors.surfaceMuted }]}>
              <Text style={{ fontSize: 20 }}>{getIcon(catLabel)}</Text>
            </View>
            <View style={styles.productInfoTextBlock}>
              <Text
                style={[styles.productTitleText, { color: colors.text }]}
                numberOfLines={1}
              >
                {item.name}
              </Text>
              <Text
                style={[styles.productMetaText, { color: colors.textSecondary }]}
                numberOfLines={1}
              >
                {totalVariantStock} total units{item.brand ? ` • ${item.brand}` : ''}{catLabel ? ` • ${catLabel}` : ''}
              </Text>
            </View>
          </View>

          <View style={styles.variantHeaderActionsRight}>
            <View
              style={[
                styles.variantCountPill,
                {
                  backgroundColor: isDark ? '#064E3B' : '#ECFDF5',
                  borderColor: isDark ? '#047857' : '#A7F3D0',
                },
              ]}
            >
              <Text
                style={[
                  styles.variantCountPillText,
                  { color: isDark ? '#34D399' : '#047857' },
                ]}
                numberOfLines={1}
              >
                {item.variants.length} Variants
              </Text>
            </View>

            <TouchableOpacity
              style={[
                styles.iconActionBtn,
                { backgroundColor: colors.surfaceMuted, borderColor: colors.border },
              ]}
              onPress={() => onEdit(item)}
              accessibilityRole="button"
              accessibilityLabel={`Edit product ${item.name}`}
              activeOpacity={0.7}
            >
              <Text style={{ fontSize: 13 }}>✏️</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.iconActionBtn,
                {
                  backgroundColor: isExpanded
                    ? (isDark ? '#1E293B' : '#E0F2FE')
                    : colors.surfaceMuted,
                  borderColor: isExpanded ? colors.primary : colors.border,
                },
              ]}
              onPress={() => onToggleExpand(item.id)}
              accessibilityRole="button"
              accessibilityLabel={
                isExpanded
                  ? `Collapse variants for ${item.name}`
                  : `Expand variants for ${item.name}`
              }
              activeOpacity={0.7}
            >
              <Text
                style={{
                  fontSize: 13,
                  fontWeight: '800',
                  color: isExpanded ? colors.primary : colors.text,
                }}
              >
                {isExpanded ? '▲' : '▼'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Expanded Variant Sub-Rows (Inside the Same Card) */}
        {isExpanded && (
          <View
            style={[
              styles.variantSubRowsContainer,
              {
                borderTopColor: colors.border,
                backgroundColor: isDark ? '#0F172A' : '#F8FAFC',
              },
            ]}
          >
            {item.variants.map((v, idx) => {
              const vOutOfStock = parseFloat(v.stock || 0) <= 0;
              const vLow = !vOutOfStock && parseFloat(v.stock || 0) <= (v.min_stock ?? 5);
              const vUnitLabel = formatSellingUnitWithContent(
                v.unit || item.unit,
                v.content_quantity ?? v.pack_quantity,
                v.content_unit
              );

              return (
                <View
                  key={v.id || idx}
                  style={[
                    styles.variantSubRowCard,
                    idx > 0 && { borderTopWidth: 1, borderTopColor: colors.border },
                  ]}
                >
                  {/* Sub-Row Top: Variant name/size, SKU • Cost Rs. ... on left (flex: 1); Status pill on right (flexShrink: 0) */}
                  <View style={styles.cardRowTop}>
                    <View style={styles.variantSubRowLeft}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text
                          style={[styles.variantTitleText, { color: colors.text }]}
                          numberOfLines={1}
                        >
                          {v.variant_name || v.name}
                        </Text>
                        {vUnitLabel ? (
                          <View
                            style={[
                              styles.miniUnitTag,
                              {
                                backgroundColor: colors.surfaceSubtle,
                                borderColor: colors.border,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.miniUnitTagText,
                                { color: colors.primary },
                              ]}
                              numberOfLines={1}
                            >
                              {vUnitLabel}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      <Text
                        style={[styles.variantMetaText, { color: colors.textSecondary }]}
                        numberOfLines={1}
                      >
                        {v.sku ? `SKU: ${v.sku} • ` : ''}Cost: {formatMoney(v.cost_price)} • Sale: {formatMoney(v.sale_price)}
                      </Text>
                    </View>

                    {/* Status Pill Badge (Single Line, Never Shrinks) */}
                    <View
                      style={[
                        styles.statusPillBadge,
                        vOutOfStock
                          ? { backgroundColor: isDark ? '#451A1A' : '#FEE2E2', borderColor: '#FCA5A5' }
                          : vLow
                            ? { backgroundColor: isDark ? '#3D1D20' : '#FEF2F2', borderColor: '#FECACA' }
                            : { backgroundColor: isDark ? '#064E3B' : '#ECFDF5', borderColor: isDark ? '#047857' : '#A7F3D0' },
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusPillBadgeText,
                          {
                            color: vOutOfStock
                              ? '#DC2626'
                              : vLow
                                ? colors.danger
                                : isDark ? '#34D399' : '#059669',
                          },
                        ]}
                        numberOfLines={1}
                      >
                        {vOutOfStock
                          ? 'OUT OF STOCK'
                          : vLow
                            ? 'LOW STOCK'
                            : `${v.stock} IN STOCK`}
                      </Text>
                    </View>
                  </View>

                  {/* Sub-Row Bottom: Receive / History buttons on left; Stepper on right */}
                  <View style={styles.cardRowBottom}>
                    <View style={styles.actionButtonsRow}>
                      <TouchableOpacity
                        style={[
                          styles.actionPillBtn,
                          {
                            backgroundColor: '#ECFDF5',
                            borderColor: '#A7F3D0',
                          },
                        ]}
                        onPress={() => onReceive(v, item)}
                        accessibilityLabel={`Receive stock for ${v.variant_name || v.name}`}
                        activeOpacity={0.7}
                      >
                        <Text style={{ fontSize: 12 }}>📥</Text>
                        <Text style={[styles.actionPillBtnText, { color: '#059669' }]}>
                          Stock
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={[
                          styles.actionPillBtn,
                          {
                            backgroundColor: colors.surfaceMuted,
                            borderColor: colors.border,
                          },
                        ]}
                        onPress={() => onHistory(v)}
                        accessibilityLabel={`View movement history for ${v.variant_name || v.name}`}
                        activeOpacity={0.7}
                      >
                        <Text style={{ fontSize: 12 }}>📜</Text>
                        <Text style={[styles.actionPillBtnText, { color: colors.textSecondary }]}>
                          History
                        </Text>
                      </TouchableOpacity>
                    </View>

                    {/* Variant Stepper with comfortable touch targets */}
                    <View
                      style={[
                        styles.stepperContainer,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <Pressable
                        style={({ pressed }) => [
                          styles.stepperTouchBtn,
                          { backgroundColor: pressed ? colors.surfaceMuted : 'transparent' },
                        ]}
                        onPress={() => onStockChange(v, -1)}
                        disabled={isAdjusting}
                        accessibilityRole="button"
                        accessibilityLabel={`Decrease stock for ${v.variant_name || v.name}`}
                      >
                        <Text style={[styles.stepperTouchBtnText, { color: colors.primary }]}>−</Text>
                      </Pressable>
                      <Text style={[styles.stepperQtyText, { color: colors.text }]}>{v.stock}</Text>
                      <Pressable
                        style={({ pressed }) => [
                          styles.stepperTouchBtn,
                          { backgroundColor: pressed ? colors.surfaceMuted : 'transparent' },
                        ]}
                        onPress={() => onStockChange(v, 1)}
                        disabled={isAdjusting}
                        accessibilityRole="button"
                        accessibilityLabel={`Increase stock for ${v.variant_name || v.name}`}
                      >
                        <Text style={[styles.stepperTouchBtnText, { color: colors.primary }]}>+</Text>
                      </Pressable>
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </View>
    );
  }

  // =========================================================================
  // CASE 2: STANDARD PRODUCT CARD (Without Variants) — 2-Row Vertical Layout
  // =========================================================================
  const isOutOfStock = parseFloat(item.stock || 0) <= 0;
  const isLowStock = !isOutOfStock && parseFloat(item.stock || 0) <= (item.min_stock ?? 5);

  return (
    <View
      style={[
        styles.antiSquishCard,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
        },
      ]}
    >
      {/* Row 1 (Top — Product Info, Full Width) */}
      <View style={styles.cardRowTop}>
        <View style={styles.cardLeftInfoBlock}>
          <View style={[styles.productIconBadge, { backgroundColor: colors.surfaceMuted }]}>
            <Text style={{ fontSize: 20 }}>{getIcon(catLabel)}</Text>
          </View>
          <View style={styles.productInfoTextBlock}>
            <Text
              style={[styles.productTitleText, { color: colors.text }]}
              numberOfLines={1}
            >
              {item.name}
            </Text>
            <Text
              style={[styles.productMetaText, { color: colors.textSecondary }]}
              numberOfLines={1}
            >
              SKU: {item.sku || 'N/A'}{item.brand ? ` • ${item.brand}` : ''} • Cost: {formatMoney(item.cost_price)}{unitLabel ? ` • ${unitLabel}` : ''}
            </Text>
          </View>
        </View>

        {/* Right: Status pill badge (Always stays on single horizontal line) */}
        <View
          style={[
            styles.statusPillBadge,
            isOutOfStock
              ? { backgroundColor: isDark ? '#451A1A' : '#FEE2E2', borderColor: '#FCA5A5' }
              : isLowStock
                ? { backgroundColor: isDark ? '#3D1D20' : '#FEF2F2', borderColor: '#FECACA' }
                : { backgroundColor: isDark ? '#064E3B' : '#ECFDF5', borderColor: isDark ? '#047857' : '#A7F3D0' },
          ]}
        >
          <Text
            style={[
              styles.statusPillBadgeText,
              {
                color: isOutOfStock
                  ? '#DC2626'
                  : isLowStock
                    ? colors.danger
                    : isDark ? '#34D399' : '#059669',
              },
            ]}
            numberOfLines={1}
          >
            {isOutOfStock
              ? 'OUT OF STOCK'
              : isLowStock
                ? 'LOW STOCK'
                : `${item.stock} IN STOCK`}
          </Text>
        </View>
      </View>

      {/* Divider: Subtle hairline divider */}
      <View style={[styles.cardDivider, { backgroundColor: colors.border }]} />

      {/* Row 2 (Bottom — Actions & Stock Stepper) */}
      <View style={styles.cardRowBottom}>
        <View style={styles.actionButtonsRow}>
          {/* Edit */}
          <TouchableOpacity
            style={[
              styles.actionPillBtn,
              { backgroundColor: colors.surfaceMuted, borderColor: colors.border },
            ]}
            onPress={() => onEdit(item)}
            accessibilityRole="button"
            accessibilityLabel={`Edit product ${item.name}`}
            activeOpacity={0.7}
          >
            <Text style={{ fontSize: 13 }}>✏️</Text>
            <Text style={[styles.actionPillBtnText, { color: colors.textSecondary }]}>
              Edit
            </Text>
          </TouchableOpacity>

          {/* History */}
          <TouchableOpacity
            style={[
              styles.actionPillBtn,
              { backgroundColor: colors.surfaceMuted, borderColor: colors.border },
            ]}
            onPress={() => onHistory(item)}
            accessibilityLabel={`View movement history for ${item.name}`}
            activeOpacity={0.7}
          >
            <Text style={{ fontSize: 13 }}>📜</Text>
            <Text style={[styles.actionPillBtnText, { color: colors.textSecondary }]}>
              History
            </Text>
          </TouchableOpacity>

          {/* Receive Stock */}
          <TouchableOpacity
            style={[
              styles.actionPillBtn,
              { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' },
            ]}
            onPress={() => onReceive(item)}
            accessibilityLabel={`Receive stock for ${item.name}`}
            activeOpacity={0.7}
          >
            <Text style={{ fontSize: 12 }}>📥</Text>
            <Text style={[styles.actionPillBtnText, { color: '#059669' }]}>
              Stock
            </Text>
          </TouchableOpacity>
        </View>

        {/* Right: Stock quantity stepper */}
        <View
          style={[
            styles.stepperContainer,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Pressable
            style={({ pressed }) => [
              styles.stepperTouchBtn,
              { backgroundColor: pressed ? colors.surfaceMuted : 'transparent' },
            ]}
            onPress={() => onStockChange(item, -1)}
            disabled={isAdjusting}
            accessibilityRole="button"
            accessibilityLabel={`Decrease stock for ${item.name}`}
          >
            <Text style={[styles.stepperTouchBtnText, { color: colors.primary }]}>−</Text>
          </Pressable>
          <Text style={[styles.stepperQtyText, { color: colors.text }]}>{item.stock}</Text>
          <Pressable
            style={({ pressed }) => [
              styles.stepperTouchBtn,
              { backgroundColor: pressed ? colors.surfaceMuted : 'transparent' },
            ]}
            onPress={() => onStockChange(item, 1)}
            disabled={isAdjusting}
            accessibilityRole="button"
            accessibilityLabel={`Increase stock for ${item.name}`}
          >
            <Text style={[styles.stepperTouchBtnText, { color: colors.primary }]}>+</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
});

function useSafeInsets() {
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    return useSafeAreaInsets();
  } catch (_) {
    return { top: 0, bottom: 0, left: 0, right: 0 };
  }
}

export default function InventoryScreen({ navigation }) {
  const insets = useSafeInsets();
  const { colors, isDark } = useTheme();
  const { cashier, login } = useAuth();
  const [sessionExpired, setSessionExpired] = useState(false);
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [lowStockFilter, setLowStockFilter] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalProducts, setTotalProducts] = useState(0);

  // Archive confirmation modal state
  const [archiveTargetProduct, setArchiveTargetProduct] = useState(null);
  const [isArchiving, setIsArchiving] = useState(false);

  // Permanent Delete confirmation modal state (Section 1)
  const [deleteTargetProduct, setDeleteTargetProduct] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // UI-states kit integration
  const [fetchError, setFetchError] = useState(null);
  const [undoArchiveProduct, setUndoArchiveProduct] = useState(null);
  const [showUnsavedDialog, setShowUnsavedDialog] = useState(false);
  const [unsavedTarget, setUnsavedTarget] = useState('add');
  const [addFormErrors, setAddFormErrors] = useState({});
  const [editFormErrors, setEditFormErrors] = useState({});

  // Expanded variant cards in list (Section 2.3)
  const [expandedProductIds, setExpandedProductIds] = useState({});

  // Adding variant to existing product in edit modal
  const [newVariantForm, setNewVariantForm] = useState({
    variant_name: '',
    content_quantity: '',
    content_unit: '',
    pack_quantity: '',
    packSize: '',
    cost_price: '',
    sale_price: '',
    stock: '0',
    min_stock: '5',
    sku: '',
    description: '',
  });
  const [isAddingVariant, setIsAddingVariant] = useState(false);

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
    fetchCategories();
  };

  // Receiving Stock Modal state (REC-01..05)
  const [isReceivingModalOpen, setIsReceivingModalOpen] = useState(false);
  const [receivingProduct, setReceivingProduct] = useState(null);
  const [receivingFamilyVariants, setReceivingFamilyVariants] = useState(null);
  const [receivingInitialVariantId, setReceivingInitialVariantId] = useState(null);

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

  const fetchProducts = useCallback(async (pageToLoad = currentPage) => {
    try {
      setFetchError(null);
      const activeOnly = catalogTab === 'active';
      const res = await productService.getProducts({
        low_stock: lowStockFilter ? true : undefined,
        active_only: activeOnly,
        page: pageToLoad,
        page_size: 50,
      });

      if (res && res.items) {
        setProducts(res.items);
        setTotalPages(res.total_pages || 1);
        setTotalProducts(res.total || res.items.length);
        setCurrentPage(res.page || 1);
      } else if (Array.isArray(res)) {
        const tabFiltered = activeOnly
          ? res.filter((p) => p.is_active !== false)
          : res.filter((p) => p.is_active === false);
        setProducts(tabFiltered);
        setTotalPages(1);
        setTotalProducts(tabFiltered.length);
      }
    } catch (e) {
      if (e?.status === 401 || e?.code === 'UNAUTHORIZED' || e?.response?.status === 401) {
        setSessionExpired(true);
      }
      const msg = mapApiError(e).userMessage;
      setFetchError(msg);
      Toast.show({ type: 'error', text1: 'Connection Error', text2: msg });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [lowStockFilter, catalogTab, currentPage]);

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
      fetchCategories();
    }, [fetchProducts, fetchCategories])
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
    const grouped = groupProductFamilies(products);
    return grouped.filter((p) => {
      const matchCat = (() => {
        if (selectedCategory === 'All') return true;
        const targetId = parseInt(selectedCategory, 10);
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
  }, [products, search, selectedCategory, categories]);

  const handleStockChange = useCallback(async (product, delta) => {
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
        prev.map((p) => {
          if (p.id === product.id) {
            return { ...p, stock: newStock };
          }
          if (p.has_variants && Array.isArray(p.variants)) {
            const hasV = p.variants.some((v) => v.id === product.id);
            if (hasV) {
              return {
                ...p,
                variants: p.variants.map((v) =>
                  v.id === product.id ? { ...v, stock: newStock } : v
                ),
              };
            }
          }
          return p;
        })
      );
    } catch (e) {
      Toast.show({ type: 'error', text1: 'Stock Adjustment Failed', text2: mapApiError(e).userMessage });
    } finally {
      setIsAdjustingProductId(null);
    }
  }, [isAdjustingProductId]);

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

  const openMovementsModal = useCallback((product) => {
    setSelectedProduct(product);
    setMovements([]);
    setMovementsOffset(0);
    setHasMoreMovements(true);
    setShowMovementsModal(true);
    loadMovements(product.id, 0, true);
  }, []);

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

  const handleAddVariantRow = () => {
    setFormData((prev) => ({
      ...prev,
      has_variants: true,
      variants: [
        ...(prev.variants || []),
        {
          id: `var_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
          variant_name: '',
          content_quantity: '',
          content_unit: '',
          pack_quantity: '',
          packSize: '',
          unit: prev.unit || 'Piece', // strictly inherits parent unit
          cost_price: '',
          sale_price: '',
          stock: '0',
          min_stock: '5',
          sku: '',
          description: '',
        },
      ],
    }));
  };

  const handleSelectParentUnit = (selectedUnit) => {
    const eligible = isNetSizeEligible(selectedUnit);
    setFormData((prev) => ({
      ...prev,
      unit: selectedUnit,
      content_quantity: eligible ? prev.content_quantity : '',
      content_unit: eligible ? prev.content_unit : '',
      variants: (prev.variants || []).map((v) => ({
        ...v,
        unit: selectedUnit, // propagate inherited unit to all child variants
      })),
    }));
  };

  const handleUpdateVariantRow = (idx, field, val) => {
    setFormData((prev) => {
      const updated = [...(prev.variants || [])];
      updated[idx] = { ...updated[idx], [field]: val };
      return { ...prev, variants: updated };
    });
  };

  const handleRemoveVariantRow = (idx) => {
    setFormData((prev) => {
      const updated = (prev.variants || []).filter((_, i) => i !== idx);
      return { ...prev, variants: updated, has_variants: updated.length > 0 };
    });
  };

  const handleRequestCloseAddModal = () => {
    const isDirty = Boolean(
      formData.name.trim() ||
      formData.brand?.trim() ||
      formData.category_id ||
      formData.sale_price ||
      (formData.variants && formData.variants.length > 0)
    );
    if (isDirty) {
      setUnsavedTarget('add');
      setShowUnsavedDialog(true);
    } else {
      setIsAddModalOpen(false);
      setFormData(initialFormState);
      setAddFormErrors({});
    }
  };

  const handleRequestCloseEditModal = () => {
    if (!editingProduct) {
      setIsEditModalOpen(false);
      return;
    }
    const isDirty = Boolean(
      editFormData.name !== editingProduct.name ||
      (editFormData.brand || '') !== (editingProduct.brand || '') ||
      editFormData.sale_price !== String(editingProduct.sale_price) ||
      editFormData.cost_price !== String(editingProduct.cost_price || '0')
    );
    if (isDirty) {
      setUnsavedTarget('edit');
      setShowUnsavedDialog(true);
    } else {
      setIsEditModalOpen(false);
      setEditingProduct(null);
      setEditFormErrors({});
    }
  };

  const handleAddProduct = async () => {
    const { name, category_id, stock, cost_price, sale_price, unit, sku, min_stock, description, variants } = formData;
    const errors = {};
    if (!name.trim()) errors.name = 'Product name is required.';
    if (!category_id) errors.category_id = 'Please select a category.';
    const hasV = variants && variants.length > 0;
    if (!hasV && !sale_price) errors.sale_price = 'Default sale price is required.';

    if (Object.keys(errors).length > 0) {
      setAddFormErrors(errors);
      return Toast.show({ type: 'error', text1: 'Validation Error', text2: 'Please fill in required fields.' });
    }
    setAddFormErrors({});

    const parsedCatId = parseInt(category_id, 10);
    if (isNaN(parsedCatId)) {
      return Toast.show({ type: 'error', text1: 'Invalid Category', text2: 'Please select a valid category from the list.' });
    }

    if (hasV) {
      for (let i = 0; i < variants.length; i++) {
        const v = variants[i];
        if (!v.sale_price || isNaN(parseFloat(v.sale_price))) {
          return Toast.show({
            type: 'error',
            text1: 'Invalid Variant Price',
            text2: `Variant #${i + 1} requires a valid sale price.`,
          });
        }
      }
    }

    setIsSaving(true);
    try {
      const isEligible = isNetSizeEligible(unit);
      const contentQty = isEligible && formData.content_quantity && !isNaN(parseFloat(formData.content_quantity))
        ? parseFloat(formData.content_quantity)
        : undefined;
      const contentUnitVal = isEligible && contentQty ? (formData.content_unit?.trim() || undefined) : undefined;

      const payload = {
        name: name.trim(),
        brand: formData.brand?.trim() || undefined,
        category_id: parsedCatId,
        cost_price: hasV ? (Number(variants[0].cost_price) || 0) : (Number(cost_price) || 0),
        sale_price: hasV ? (Number(variants[0].sale_price) || 0) : (Number(sale_price) || 0),
        stock: hasV ? 0 : (Number(stock) || 0),
        unit: unit || 'Piece',
        content_quantity: hasV ? undefined : contentQty,
        content_unit: hasV ? undefined : contentUnitVal,
        pack_quantity: hasV ? undefined : contentQty,
        sku: sku.trim() || undefined,
        min_stock: Number(min_stock) || 5,
        description: description?.trim() || undefined,
        has_variants: hasV,
        variants: hasV
          ? variants.map((v) => {
            const vContentQty = v.content_quantity && !isNaN(parseFloat(v.content_quantity))
              ? parseFloat(v.content_quantity)
              : (v.pack_quantity ? parseFloat(v.pack_quantity) : (v.packSize ? parseFloat(v.packSize) : null));
            const vContentUnit = v.content_unit?.trim() || undefined;
            const sym = getContentUnitSymbol(vContentUnit);
            const parentU = unit || 'Piece';
            const vName = v.variant_name?.trim() || (vContentQty && sym ? `${vContentQty} ${sym}` : (vContentQty ? `${vContentQty} ${parentU}` : parentU));
            return {
              variant_name: vName,
              content_quantity: vContentQty && vContentQty > 0 ? vContentQty : undefined,
              content_unit: vContentUnit,
              pack_quantity: vContentQty && vContentQty > 0 ? vContentQty : undefined,
              unit: parentU, // strictly inherited from parent Unit of Measurement
              cost_price: Number(v.cost_price) || 0,
              sale_price: Number(v.sale_price) || 0,
              stock: Number(v.stock) || 0,
              min_stock: Number(v.min_stock) || 5,
              sku: v.sku?.trim() || undefined,
              description: v.description?.trim() || undefined,
            };
          })
          : undefined,
      };

      await productService.createProduct(payload);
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

  const handleConfirmPermanentDelete = async () => {
    if (!deleteTargetProduct) return;
    try {
      setIsDeleting(true);
      await productService.deleteProduct(deleteTargetProduct.id);
      setIsEditModalOpen(false);
      setEditingProduct(null);
      setDeleteTargetProduct(null);
      fetchProducts();
      Toast.show({
        type: 'success',
        text1: 'Deleted Permanently',
        text2: `Product "${deleteTargetProduct.name}" removed from database.`,
      });
    } catch (err) {
      Toast.show({
        type: 'error',
        text1: 'Deletion Blocked',
        text2: mapApiError(err).userMessage,
        visibilityTime: 5000,
      });
      setDeleteTargetProduct(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleAddNewVariantToProduct = async () => {
    if (!editingProduct) return;
    const { variant_name, content_quantity, content_unit, pack_quantity, packSize, cost_price, sale_price, stock, min_stock, sku, description } = newVariantForm;
    if (!sale_price || isNaN(parseFloat(sale_price))) {
      return Toast.show({ type: 'error', text1: 'Invalid Price', text2: 'Variant sale price is required.' });
    }

    const parentUnit = editingProduct.unit || 'Piece';
    const vContentQty = content_quantity && !isNaN(parseFloat(content_quantity))
      ? parseFloat(content_quantity)
      : (pack_quantity ? parseFloat(pack_quantity) : (packSize ? parseFloat(packSize) : null));
    const vContentUnit = content_unit?.trim() || undefined;
    const sym = getContentUnitSymbol(vContentUnit);
    const vName = variant_name?.trim() || (vContentQty && sym ? `${vContentQty} ${sym}` : (vContentQty ? `${vContentQty} ${parentUnit}` : parentUnit));

    setIsAddingVariant(true);
    try {
      const added = await productService.addVariant(editingProduct.id, {
        variant_name: vName,
        content_quantity: vContentQty && vContentQty > 0 ? vContentQty : undefined,
        content_unit: vContentUnit,
        pack_quantity: vContentQty && vContentQty > 0 ? vContentQty : undefined,
        unit: parentUnit, // strictly inherits parent product's Unit of Measurement
        cost_price: Number(cost_price) || 0,
        sale_price: Number(sale_price) || 0,
        stock: Number(stock) || 0,
        min_stock: Number(min_stock) || 5,
        sku: sku.trim() || undefined,
        description: description?.trim() || undefined,
      });

      // Update local editingProduct variants
      setEditingProduct((prev) => ({
        ...prev,
        has_variants: true,
        variants: [...(prev.variants || []), added],
      }));
      setNewVariantForm({
        variant_name: '',
        content_quantity: '',
        content_unit: '',
        pack_quantity: '',
        packSize: '',
        cost_price: '',
        sale_price: '',
        stock: '0',
        min_stock: '5',
        sku: '',
        description: '',
      });
      fetchProducts();
      Toast.show({ type: 'success', text1: 'Variant Added', text2: `${vName} added to product.` });
    } catch (e) {
      Toast.show({ type: 'error', text1: 'Failed to Add Variant', text2: mapApiError(e).userMessage });
    } finally {
      setIsAddingVariant(false);
    }
  };

  const openEditModal = useCallback((product) => {
    setEditingProduct(product);
    setEditFormData({
      name: product.name,
      brand: product.brand || '',
      category_id: product.category_id ? String(product.category_id) : '',
      stock: String(product.stock || 0),
      cost_price: String(product.cost_price || '0'),
      sale_price: String(product.sale_price || '0'),
      unit: product.unit || 'Piece',
      content_quantity: product.content_quantity !== undefined && product.content_quantity !== null
        ? String(product.content_quantity)
        : (product.pack_quantity ? String(product.pack_quantity) : ''),
      content_unit: product.content_unit || '',
      sku: product.sku || '',
      min_stock: String(product.min_stock || 5),
      description: product.description || '',
    });
    setIsEditModalOpen(true);
  }, []);

  const handleUpdateProduct = async () => {
    if (!editingProduct) return;
    const { name, brand, category_id, cost_price, sale_price, unit, content_quantity, content_unit, sku, min_stock, description } = editFormData;

    const errors = {};
    if (!name.trim()) errors.name = 'Product name is required.';
    if (!category_id) errors.category_id = 'Please select a category.';
    if (!sale_price) errors.sale_price = 'Default sale price is required.';

    if (Object.keys(errors).length > 0) {
      setEditFormErrors(errors);
      return Toast.show({ type: 'error', text1: 'Validation Error', text2: 'Please fill in required fields.' });
    }
    setEditFormErrors({});

    setIsUpdating(true);
    try {
      const isEligible = isNetSizeEligible(unit);
      const parsedContentQty = isEligible && content_quantity && !isNaN(parseFloat(content_quantity))
        ? parseFloat(content_quantity)
        : null;
      const parsedContentUnit = isEligible && parsedContentQty ? (content_unit?.trim() || null) : null;

      const updated = await productService.updateProduct(editingProduct.id, {
        name: name.trim(),
        brand: brand !== undefined ? (brand.trim() || null) : undefined,
        category_id: category_id ? parseInt(category_id, 10) : null,
        cost_price: Number(cost_price) || 0,
        sale_price: Number(sale_price) || 0,
        unit: unit || 'Piece',
        content_quantity: parsedContentQty,
        content_unit: parsedContentUnit,
        pack_quantity: parsedContentQty,
        sku: sku.trim() || undefined,
        min_stock: Number(min_stock) || 5,
        description: description?.trim() || undefined,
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
    setArchiveTargetProduct(product);
  };

  const handleConfirmArchive = async () => {
    if (!archiveTargetProduct) return;
    const target = archiveTargetProduct;
    try {
      setIsArchiving(true);
      await productService.archiveProduct(target.id);
      setIsEditModalOpen(false);
      setEditingProduct(null);
      setArchiveTargetProduct(null);
      fetchProducts();
      setUndoArchiveProduct(target);
      Toast.show({ type: 'success', text1: 'Archived', text2: `${target.name} archived.` });
    } catch (err) {
      Toast.show({ type: 'error', text1: 'Error', text2: mapApiError(err).userMessage });
    } finally {
      setIsArchiving(false);
    }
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

  const openReceiveModal = useCallback((targetProduct, parentProduct = null) => {
    if (!targetProduct) return;
    if (targetProduct.has_variants && Array.isArray(targetProduct.variants) && targetProduct.variants.length > 0) {
      setReceivingProduct(targetProduct);
      setReceivingFamilyVariants(targetProduct.variants);
      setReceivingInitialVariantId(targetProduct.variants[0]?.id || null);
    } else {
      const parent = parentProduct ||
        (targetProduct.parent_id ? products.find((p) => p.id === targetProduct.parent_id) : null) ||
        products.find((p) => Array.isArray(p.variants) && p.variants.some((v) => v.id === targetProduct.id));

      if (parent && Array.isArray(parent.variants) && parent.variants.length > 0) {
        setReceivingProduct(parent);
        setReceivingFamilyVariants(parent.variants);
        setReceivingInitialVariantId(targetProduct.id);
      } else {
        setReceivingProduct(targetProduct);
        setReceivingFamilyVariants(null);
        setReceivingInitialVariantId(null);
      }
    }
    setIsReceivingModalOpen(true);
  }, [products]);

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

  const renderedHeader = useMemo(() => (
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
        {search.trim() ? (
          <TouchableOpacity
            style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
            onPress={() => setSearch('')}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Text style={{ fontSize: 16, color: colors.textSecondary, fontWeight: '700' }}>✕</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {/* 2-Level Category Filter Bar (Checkpoint 4) */}
      <CategoryFilterBar
        categories={categories}
        selectedCategoryId={selectedCategory}
        onSelectCategory={(catId) => setSelectedCategory(String(catId))}
        onManageCategories={() => navigation?.navigate?.('Categories')}
        style={{ marginTop: 8 }}
      />
    </View>
  ), [
    colors,
    stats,
    lowStockFilter,
    catalogTab,
    search,
    categories,
    selectedCategory,
    navigation,
  ]);

  const handleToggleExpand = useCallback((id) => {
    setExpandedProductIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }, []);

  const renderItem = useCallback(
    ({ item }) => (
      <ProductRow
        item={item}
        isDark={isDark}
        colors={colors}
        isAdjusting={isAdjustingProductId === item.id}
        isExpanded={Boolean(expandedProductIds[item.id])}
        onToggleExpand={handleToggleExpand}
        onEdit={openEditModal}
        onHistory={openMovementsModal}
        onReceive={openReceiveModal}
        onStockChange={handleStockChange}
      />
    ),
    [
      isDark,
      colors,
      isAdjustingProductId,
      expandedProductIds,
      handleToggleExpand,
      openEditModal,
      openMovementsModal,
      openReceiveModal,
      handleStockChange,
    ]
  );

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top']}>
      {/* Official Top App Header */}
      <AppHeader subtitle="INVENTORY MANAGEMENT" />
      <SyncStatusBar />

      {/* Main List with Skeleton Loading */}
      {loading && !refreshing ? (
        <SkeletonShimmer lines={6} card={true} style={{ padding: 16 }} />
      ) : fetchError ? (
        <ErrorState message={fetchError} onRetry={() => fetchProducts()} />
      ) : (
        <FlatList
          data={filteredProducts}
          keyExtractor={(item) => String(item.id)}
          renderItem={renderItem}
          ListHeaderComponent={renderedHeader}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          initialNumToRender={8}
          maxToRenderPerBatch={8}
          windowSize={7}
          removeClippedSubviews={Platform.OS === 'android'}
          updateCellsBatchingPeriod={50}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} />
          }
          ListEmptyComponent={
            search ? (
              <NoResultsState query={search} onClear={() => setSearch('')} />
            ) : (
              <EmptyState
                title="No Products Found"
                message="Add your first product to get started."
                actionLabel="+ Add Product"
                onAction={() => setIsAddModalOpen(true)}
              />
            )
          }
          ListFooterComponent={
            <View>
              {totalPages > 1 && (
                <View style={styles.paginationRow}>
                  <TouchableOpacity
                    style={[
                      styles.pageBtn,
                      { borderColor: colors.border, backgroundColor: colors.surfaceSubtle },
                      currentPage <= 1 && { opacity: 0.4 },
                    ]}
                    disabled={currentPage <= 1}
                    onPress={() => {
                      const prev = Math.max(1, currentPage - 1);
                      setCurrentPage(prev);
                      fetchProducts(prev);
                    }}
                    accessibilityLabel="Previous Page"
                  >
                    <Text style={[styles.pageBtnText, { color: colors.text }]}>‹ Previous</Text>
                  </TouchableOpacity>

                  <Text style={[styles.pageIndicatorText, { color: colors.textSecondary }]}>
                    Page {currentPage} of {totalPages} ({totalProducts} items)
                  </Text>

                  <TouchableOpacity
                    style={[
                      styles.pageBtn,
                      { borderColor: colors.border, backgroundColor: colors.surfaceSubtle },
                      currentPage >= totalPages && { opacity: 0.4 },
                    ]}
                    disabled={currentPage >= totalPages}
                    onPress={() => {
                      const next = Math.min(totalPages, currentPage + 1);
                      setCurrentPage(next);
                      fetchProducts(next);
                    }}
                    accessibilityLabel="Next Page"
                  >
                    <Text style={[styles.pageBtnText, { color: colors.text }]}>Next ›</Text>
                  </TouchableOpacity>
                </View>
              )}
              <BitnekaFooter variant="onLight" style={{ marginVertical: 20 }} />
            </View>
          }
        />
      )}

      {/* Add Product Modal */}
      <Modal
        visible={isAddModalOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={handleRequestCloseAddModal}
      >
        <View style={[styles.modalContainer, { backgroundColor: colors.surface }]}>
          <KeyboardAwareForm
            contentContainerStyle={[styles.modalScrollContent, { paddingBottom: (insets?.bottom || 0) + 40 }]}
            testID="new-product-form"
          >
            <View style={styles.modalHeader}>
              <View>
                <Text style={[styles.modalTitle, { color: colors.text }]}>New Product</Text>
                <Text style={[styles.modalSubtitle, { color: colors.textSecondary }]}>
                  Create catalog item with tracked stock.
                </Text>
              </View>
              <TouchableOpacity
                onPress={handleRequestCloseAddModal}
                style={[styles.closeBtn, { backgroundColor: colors.surfaceMuted }]}
              >
                <Text style={{ fontSize: 16, color: colors.textSecondary }}>✕</Text>
              </TouchableOpacity>
            </View>

            <Text style={[styles.label, { color: colors.text }]}>Product Name *</Text>
            <TextInput
              style={[
                styles.input,
                { backgroundColor: colors.input, borderColor: addFormErrors.name ? '#EF4444' : colors.border, color: colors.text },
              ]}
              placeholder="e.g. Panadol 500mg"
              placeholderTextColor={colors.textSecondary}
              value={formData.name}
              onChangeText={(t) => {
                setFormData((prev) => ({ ...prev, name: t }));
                if (addFormErrors.name) setAddFormErrors((prev) => ({ ...prev, name: '' }));
              }}
            />
            <InlineFieldValidation error={addFormErrors.name} />

            <Text style={[styles.label, { color: colors.text }]}>Brand</Text>
            <TextInput
              style={[
                styles.input,
                { backgroundColor: colors.input, borderColor: colors.border, color: colors.text },
              ]}
              placeholder="e.g. GSK, Nestle, Guard"
              placeholderTextColor={colors.textSecondary}
              value={formData.brand || ''}
              onChangeText={(t) => setFormData((prev) => ({ ...prev, brand: t }))}
              maxLength={100}
            />

            <Text style={[styles.label, { color: colors.text }]}>Short Description</Text>
            <TextInput
              style={[
                styles.input,
                { backgroundColor: colors.input, borderColor: colors.border, color: colors.text },
              ]}
              placeholder="e.g. Paracetamol pain reliever, pack of 10"
              placeholderTextColor={colors.textSecondary}
              value={formData.description || ''}
              onChangeText={(t) => {
                const words = t.trim().split(/\s+/).filter(Boolean);
                if (words.length <= 30) {
                  setFormData((prev) => ({ ...prev, description: t }));
                }
              }}
              maxLength={255}
            />

            {/* 2-Level Category Chip Selector (Checkpoint 4) */}
            <CategoryChipSelector
              categories={categories}
              selectedCategoryId={formData.category_id}
              onSelectCategory={(catId) => setFormData((prev) => ({ ...prev, category_id: String(catId) }))}
              onAddNewCategory={() => setIsAddCategoryModalOpen(true)}
            />

            {/* Unit Selection */}
            <Text style={[styles.label, { color: colors.text, marginTop: 4 }]}>Unit *</Text>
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
                    onPress={() => handleSelectParentUnit(u)}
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

            {/* Smart Conditional Net Size (Optional) Row */}
            {(!formData.variants || formData.variants.length === 0) && isNetSizeEligible(formData.unit) && (
              <View style={{ marginBottom: 14 }}>
                <Text style={[styles.label, { color: colors.text, marginBottom: 6 }]}>Net Size (Optional)</Text>
                <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                  <TextInput
                    style={[
                      styles.input,
                      {
                        flex: 1,
                        height: 42,
                        backgroundColor: colors.input,
                        borderColor: colors.border,
                        color: isDark ? '#F8FAFC' : colors.text,
                        fontSize: 14,
                        marginBottom: 0,
                      },
                    ]}
                    placeholder="e.g. 500"
                    placeholderTextColor={isDark ? '#94A3B8' : '#64748B'}
                    keyboardType="numeric"
                    value={formData.content_quantity !== undefined && formData.content_quantity !== null ? String(formData.content_quantity) : ''}
                    onChangeText={(t) => setFormData((prev) => ({ ...prev, content_quantity: t, pack_quantity: t }))}
                    accessibilityLabel="Net Size Quantity"
                  />
                  <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                    {NET_SIZE_PILLS.map((pill) => {
                      const isSelected = isPillSelected(formData.content_unit, pill);
                      return (
                        <TouchableOpacity
                          key={pill}
                          style={[
                            styles.modalCatPill,
                            {
                              height: 38,
                              paddingHorizontal: 9,
                              justifyContent: 'center',
                              alignItems: 'center',
                              backgroundColor: colors.card,
                              borderColor: colors.border,
                            },
                            isSelected && { backgroundColor: colors.primary, borderColor: colors.primary },
                          ]}
                          onPress={() => setFormData((prev) => ({ ...prev, content_unit: isSelected ? '' : pill }))}
                          activeOpacity={0.7}
                          accessibilityRole="button"
                          accessibilityLabel={`Select net size ${pill}`}
                        >
                          <Text
                            style={[
                              styles.modalCatText,
                              { fontSize: 12, color: colors.textSecondary },
                              isSelected && { color: colors.onPrimary, fontWeight: '700' },
                            ]}
                          >
                            {pill}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              </View>
            )}

            {/* Flat Variants Section */}
            <View style={{ marginBottom: 14 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: formData.variants && formData.variants.length > 0 ? 10 : 0 }}>
                <Text style={[styles.label, { color: colors.text, fontSize: 15, fontWeight: '800', marginBottom: 0 }]}>Variants</Text>
                <TouchableOpacity
                  style={{ backgroundColor: colors.primary, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8 }}
                  onPress={handleAddVariantRow}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel="Add Variant"
                >
                  <Text style={{ color: colors.onPrimary, fontWeight: '700', fontSize: 13 }}>+ Add Variant</Text>
                </TouchableOpacity>
              </View>

              {formData.variants && formData.variants.length > 0 && (
                formData.variants.map((variant, idx) => (
                  <View key={variant.id || idx} style={{ marginTop: 10, padding: 12, borderRadius: 12, backgroundColor: colors.surfaceSubtle, borderWidth: 1, borderColor: colors.border }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                      <Text style={{ fontSize: 13, fontWeight: '800', color: colors.primary }}>Variant #{idx + 1}</Text>
                      <TouchableOpacity onPress={() => handleRemoveVariantRow(idx)}>
                        <Text style={{ fontSize: 13, color: '#EF4444', fontWeight: '800' }}>✕ Remove</Text>
                      </TouchableOpacity>
                    </View>

                    {/* Row 1: Variant Label */}
                    <View style={{ marginBottom: 8 }}>
                      <Text style={[styles.label, { fontSize: 11, color: colors.text, marginBottom: 2 }]}>Variant Label (Optional)</Text>
                      <TextInput
                        style={[styles.input, { height: 40, backgroundColor: colors.input, borderColor: colors.border, color: colors.text, fontSize: 13, marginBottom: 0 }]}
                        placeholder="e.g. Small, 500ml, 1kg Bag"
                        placeholderTextColor={colors.textSecondary}
                        value={variant.variant_name}
                        onChangeText={(t) => handleUpdateVariantRow(idx, 'variant_name', t)}
                      />
                    </View>

                    {/* Row 2: Net Size & Unit */}
                    <View style={{ marginBottom: 8 }}>
                      <View style={{ flexDirection: 'row', gap: 10, marginBottom: 6 }}>
                        <View style={{ flex: 1.2 }}>
                          <Text style={[styles.label, { fontSize: 11, color: colors.text, marginBottom: 2 }]}>Net Size (Optional)</Text>
                          <TextInput
                            style={[styles.input, { height: 40, backgroundColor: colors.input, borderColor: colors.border, color: colors.text, fontSize: 13, marginBottom: 0 }]}
                            placeholder="e.g. 500, 1.5, 10"
                            placeholderTextColor={colors.textSecondary}
                            keyboardType="numeric"
                            value={variant.content_quantity !== undefined && variant.content_quantity !== ''
                              ? String(variant.content_quantity)
                              : (variant.pack_quantity !== undefined && variant.pack_quantity !== '' ? String(variant.pack_quantity) : (variant.packSize || ''))}
                            onChangeText={(t) => {
                              handleUpdateVariantRow(idx, 'content_quantity', t);
                              handleUpdateVariantRow(idx, 'pack_quantity', t);
                              handleUpdateVariantRow(idx, 'packSize', t);
                            }}
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.label, { fontSize: 11, color: colors.text, marginBottom: 2 }]}>Inherited Unit</Text>
                          <View style={[styles.input, { height: 40, backgroundColor: colors.card, borderColor: colors.border, justifyContent: 'center', alignItems: 'center', marginBottom: 0 }]}>
                            <Text style={{ fontSize: 13, fontWeight: '800', color: colors.primary }}>{formData.unit || 'Piece'}</Text>
                          </View>
                        </View>
                      </View>

                      {/* Variant Net Size Pills */}
                      <Text style={[styles.label, { fontSize: 10, color: colors.textSecondary, marginBottom: 4 }]}>Net Unit:</Text>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        {NET_SIZE_PILLS.map((pill) => {
                          const isSelected = isPillSelected(variant.content_unit, pill);
                          return (
                            <TouchableOpacity
                              key={pill}
                              style={[
                                styles.modalCatPill,
                                { height: 32, paddingHorizontal: 8, justifyContent: 'center', backgroundColor: colors.card, borderColor: colors.border },
                                isSelected && { backgroundColor: colors.primary, borderColor: colors.primary },
                              ]}
                              onPress={() => handleUpdateVariantRow(idx, 'content_unit', isSelected ? '' : pill)}
                              activeOpacity={0.7}
                            >
                              <Text
                                style={[
                                  styles.modalCatText,
                                  { fontSize: 11, color: colors.textSecondary },
                                  isSelected && { color: colors.onPrimary, fontWeight: '700' },
                                ]}
                              >
                                {pill}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>

                    {/* Row 3: Cost Price & Sale Price */}
                    <View style={{ flexDirection: 'row', gap: 10, marginBottom: 8 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.label, { fontSize: 11, color: colors.text, marginBottom: 2 }]}>Purchase Cost</Text>
                        <TextInput
                          style={[styles.input, { height: 40, backgroundColor: colors.input, borderColor: colors.border, color: colors.text, fontSize: 13, marginBottom: 0 }]}
                          placeholder="0.00"
                          placeholderTextColor={colors.textSecondary}
                          keyboardType="numeric"
                          value={variant.cost_price}
                          onChangeText={(t) => handleUpdateVariantRow(idx, 'cost_price', t)}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.label, { fontSize: 11, color: colors.text, marginBottom: 2 }]}>Sale Price *</Text>
                        <TextInput
                          style={[styles.input, { height: 40, backgroundColor: colors.input, borderColor: colors.border, color: colors.text, fontSize: 13, marginBottom: 0 }]}
                          placeholder="0.00"
                          placeholderTextColor={colors.textSecondary}
                          keyboardType="numeric"
                          value={variant.sale_price}
                          onChangeText={(t) => handleUpdateVariantRow(idx, 'sale_price', t)}
                        />
                      </View>
                    </View>

                    {/* Row 4: Opening Stock & Low-Stock Alert Threshold */}
                    <View style={{ flexDirection: 'row', gap: 10, marginBottom: 8 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.label, { fontSize: 11, color: colors.text, marginBottom: 2 }]}>Opening Stock</Text>
                        <TextInput
                          style={[styles.input, { height: 40, backgroundColor: colors.input, borderColor: colors.border, color: colors.text, fontSize: 13, marginBottom: 0 }]}
                          placeholder="0"
                          placeholderTextColor={colors.textSecondary}
                          keyboardType="numeric"
                          value={variant.stock}
                          onChangeText={(t) => handleUpdateVariantRow(idx, 'stock', t)}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.label, { fontSize: 11, color: colors.text, marginBottom: 2 }]}>Low-Stock Alert</Text>
                        <TextInput
                          style={[styles.input, { height: 40, backgroundColor: colors.input, borderColor: colors.border, color: colors.text, fontSize: 13, marginBottom: 0 }]}
                          placeholder="5"
                          placeholderTextColor={colors.textSecondary}
                          keyboardType="numeric"
                          value={variant.min_stock !== undefined ? String(variant.min_stock) : '5'}
                          onChangeText={(t) => handleUpdateVariantRow(idx, 'min_stock', t)}
                        />
                      </View>
                    </View>

                    {/* Row 5: SKU & Description */}
                    <View style={{ flexDirection: 'row', gap: 10 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.label, { fontSize: 11, color: colors.text, marginBottom: 2 }]}>SKU / Barcode</Text>
                        <TextInput
                          style={[styles.input, { height: 40, backgroundColor: colors.input, borderColor: colors.border, color: colors.text, fontSize: 13, marginBottom: 0 }]}
                          placeholder="Auto-generated"
                          placeholderTextColor={colors.textSecondary}
                          value={variant.sku}
                          onChangeText={(t) => handleUpdateVariantRow(idx, 'sku', t)}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.label, { fontSize: 11, color: colors.text, marginBottom: 2 }]}>Description</Text>
                        <TextInput
                          style={[styles.input, { height: 40, backgroundColor: colors.input, borderColor: colors.border, color: colors.text, fontSize: 13, marginBottom: 0 }]}
                          placeholder="Notes"
                          placeholderTextColor={colors.textSecondary}
                          value={variant.description}
                          onChangeText={(t) => handleUpdateVariantRow(idx, 'description', t)}
                        />
                      </View>
                    </View>
                  </View>
                ))
              )}
            </View>

            {formData.variants && formData.variants.length > 0 ? (
              <View style={{ padding: 10, borderRadius: 8, backgroundColor: colors.surfaceSubtle, marginBottom: 12 }}>
                <Text style={{ fontSize: 12, color: colors.textSecondary, fontStyle: 'italic' }}>
                  ℹ️ Stock and prices are managed independently for each of the {formData.variants.length} variants configured above.
                </Text>
              </View>
            ) : (
              <>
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
                    {
                      backgroundColor: colors.input,
                      borderColor: addFormErrors.sale_price ? '#EF4444' : colors.border,
                      color: colors.text,
                    },
                  ]}
                  placeholder="0.00"
                  placeholderTextColor={colors.textSecondary}
                  keyboardType="numeric"
                  value={formData.sale_price}
                  onChangeText={(t) => {
                    setFormData((prev) => ({ ...prev, sale_price: t }));
                    if (addFormErrors.sale_price) setAddFormErrors((prev) => ({ ...prev, sale_price: '' }));
                  }}
                />
                <InlineFieldValidation error={addFormErrors.sale_price} />
              </>
            )}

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
          </KeyboardAwareForm>
        </View>
      </Modal>

      {/* Edit Product Modal */}
      <Modal
        visible={isEditModalOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={handleRequestCloseEditModal}
      >
        <View style={[styles.modalContainer, { backgroundColor: colors.surface }]}>
          <KeyboardAwareForm
            contentContainerStyle={[styles.modalScrollContent, { paddingBottom: (insets?.bottom || 0) + 40 }]}
            testID="edit-product-form"
          >
            <View style={styles.modalHeader}>
              <View>
                <Text style={[styles.modalTitle, { color: colors.text }]}>Edit Product</Text>
                <Text style={[styles.modalSubtitle, { color: colors.textSecondary }]}>
                  Update catalog information and prices.
                </Text>
              </View>
              <TouchableOpacity
                onPress={handleRequestCloseEditModal}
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
                { backgroundColor: colors.input, borderColor: editFormErrors.name ? '#EF4444' : colors.border, color: colors.text },
              ]}
              placeholder="e.g. Panadol 500mg"
              placeholderTextColor={colors.textSecondary}
              value={editFormData.name}
              onChangeText={(t) => {
                setEditFormData((prev) => ({ ...prev, name: t }));
                if (editFormErrors.name) setEditFormErrors((prev) => ({ ...prev, name: '' }));
              }}
            />
            <InlineFieldValidation error={editFormErrors.name} />

            <Text style={[styles.label, { color: colors.text }]}>Brand</Text>
            <TextInput
              style={[
                styles.input,
                { backgroundColor: colors.input, borderColor: colors.border, color: colors.text },
              ]}
              placeholder="e.g. GSK, Nestle, Guard"
              placeholderTextColor={colors.textSecondary}
              value={editFormData.brand || ''}
              onChangeText={(t) => setEditFormData((prev) => ({ ...prev, brand: t }))}
              maxLength={100}
            />

            <Text style={[styles.label, { color: colors.text }]}>Short Description</Text>
            <TextInput
              style={[
                styles.input,
                { backgroundColor: colors.input, borderColor: colors.border, color: colors.text },
              ]}
              placeholder="e.g. Paracetamol pain reliever, pack of 10"
              placeholderTextColor={colors.textSecondary}
              value={editFormData.description || ''}
              onChangeText={(t) => {
                const words = t.trim().split(/\s+/).filter(Boolean);
                if (words.length <= 30) {
                  setEditFormData((prev) => ({ ...prev, description: t }));
                }
              }}
              maxLength={255}
            />

            {/* 2-Level Category Chip Selector (Checkpoint 4) */}
            <CategoryChipSelector
              categories={categories}
              selectedCategoryId={editFormData.category_id}
              onSelectCategory={(catId) => setEditFormData((prev) => ({ ...prev, category_id: String(catId) }))}
              onAddNewCategory={() => setIsAddCategoryModalOpen(true)}
            />

            {/* Unit Selection */}
            <Text style={[styles.label, { color: colors.text, marginTop: 4 }]}>Unit *</Text>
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
                    onPress={() => {
                      const eligible = isNetSizeEligible(u);
                      setEditFormData((prev) => ({
                        ...prev,
                        unit: u,
                        content_quantity: eligible ? prev.content_quantity : '',
                        content_unit: eligible ? prev.content_unit : '',
                      }));
                    }}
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

            {/* Smart Conditional Net Size (Optional) Row */}
            {(!editingProduct?.variants || editingProduct.variants.length === 0) && isNetSizeEligible(editFormData.unit) && (
              <View style={{ marginBottom: 14 }}>
                <Text style={[styles.label, { color: colors.text, marginBottom: 6 }]}>Net Size (Optional)</Text>
                <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                  <TextInput
                    style={[
                      styles.input,
                      {
                        flex: 1,
                        height: 42,
                        backgroundColor: colors.input,
                        borderColor: colors.border,
                        color: isDark ? '#F8FAFC' : colors.text,
                        fontSize: 14,
                        marginBottom: 0,
                      },
                    ]}
                    placeholder="e.g. 500"
                    placeholderTextColor={isDark ? '#94A3B8' : '#64748B'}
                    keyboardType="numeric"
                    value={editFormData.content_quantity !== undefined && editFormData.content_quantity !== null ? String(editFormData.content_quantity) : ''}
                    onChangeText={(t) => setEditFormData((prev) => ({ ...prev, content_quantity: t, pack_quantity: t }))}
                    accessibilityLabel="Edit Net Size Quantity"
                  />
                  <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                    {NET_SIZE_PILLS.map((pill) => {
                      const isSelected = isPillSelected(editFormData.content_unit, pill);
                      return (
                        <TouchableOpacity
                          key={pill}
                          style={[
                            styles.modalCatPill,
                            {
                              height: 38,
                              paddingHorizontal: 9,
                              justifyContent: 'center',
                              alignItems: 'center',
                              backgroundColor: colors.card,
                              borderColor: colors.border,
                            },
                            isSelected && { backgroundColor: colors.primary, borderColor: colors.primary },
                          ]}
                          onPress={() => setEditFormData((prev) => ({ ...prev, content_unit: isSelected ? '' : pill }))}
                          activeOpacity={0.7}
                          accessibilityRole="button"
                          accessibilityLabel={`Select edit net size ${pill}`}
                        >
                          <Text
                            style={[
                              styles.modalCatText,
                              { fontSize: 12, color: colors.textSecondary },
                              isSelected && { color: colors.onPrimary, fontWeight: '700' },
                            ]}
                          >
                            {pill}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              </View>
            )}

            {/* Barcode / SKU Input */}
            <Text style={[styles.label, { color: colors.text }]}>Barcode / SKU (Optional)</Text>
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
                { backgroundColor: colors.input, borderColor: editFormErrors.sale_price ? '#EF4444' : colors.border, color: colors.text },
              ]}
              placeholder="0.00"
              placeholderTextColor={colors.textSecondary}
              keyboardType="numeric"
              value={editFormData.sale_price}
              onChangeText={(t) => {
                setEditFormData((prev) => ({ ...prev, sale_price: t }));
                if (editFormErrors.sale_price) setEditFormErrors((prev) => ({ ...prev, sale_price: '' }));
              }}
            />
            <InlineFieldValidation error={editFormErrors.sale_price} />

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

            {/* Existing Variants List in Edit Modal */}
            {editingProduct?.variants && editingProduct.variants.length > 0 && (
              <View style={{ marginTop: 14, marginBottom: 14, padding: 12, borderRadius: 12, backgroundColor: colors.surfaceSubtle, borderWidth: 1, borderColor: colors.border }}>
                <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text, marginBottom: 4 }}>
                  Current Variants ({editingProduct.variants.length} pack sizes)
                </Text>
                {editingProduct.variants.map((v, i) => (
                  <View key={v.id || i} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                    <View style={{ flex: 1, paddingRight: 8 }}>
                      <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                        {v.variant_name || v.name}
                      </Text>
                      <Text style={{ fontSize: 11, color: colors.textSecondary }}>
                        SKU: {v.sku} • Cost {formatMoney(v.cost_price)} • Sale {formatMoney(v.sale_price)}
                      </Text>
                    </View>
                    <Text style={{ fontSize: 13, fontWeight: '800', color: parseFloat(v.stock || 0) <= 0 ? '#DC2626' : colors.text }}>
                      {v.stock} {v.unit}
                    </Text>
                  </View>
                ))}
              </View>
            )}

            {/* Add New Variant to this Product */}
            <View style={{ marginTop: 6, marginBottom: 14, padding: 12, borderRadius: 12, backgroundColor: colors.surfaceSubtle, borderWidth: 1, borderColor: colors.border }}>
              <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text, marginBottom: 8 }}>
                + Add Another Pack Size / Variant
              </Text>

              {/* Row 1 (Full Width): Variant Label (Optional) */}
              <View style={{ marginBottom: 10 }}>
                <Text style={[styles.label, { fontSize: 12, fontWeight: '700', color: colors.text, marginBottom: 4 }]}>
                  Variant Label (Optional)
                </Text>
                <TextInput
                  style={[
                    styles.input,
                    {
                      minHeight: 46,
                      paddingHorizontal: 12,
                      paddingVertical: 10,
                      fontSize: 14,
                      textAlignVertical: 'center',
                      backgroundColor: colors.input,
                      borderColor: colors.border,
                      color: isDark ? '#F8FAFC' : colors.text,
                    },
                  ]}
                  placeholder="e.g. Small, 500ml, 1kg Bag"
                  placeholderTextColor={isDark ? '#94A3B8' : '#64748B'}
                  value={newVariantForm.variant_name}
                  onChangeText={(t) => setNewVariantForm((prev) => ({ ...prev, variant_name: t }))}
                />
              </View>

              {/* Row 2 (2 Columns, flex: 1 each, gap: 12): Net Size * on left + Inherited Unit on right */}
              <View style={{ flexDirection: 'row', gap: 12, marginBottom: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.label, { fontSize: 12, fontWeight: '700', color: colors.text, marginBottom: 4 }]}>
                    Net Size (Numeric) *
                  </Text>
                  <TextInput
                    style={[
                      styles.input,
                      {
                        minHeight: 46,
                        paddingHorizontal: 12,
                        paddingVertical: 10,
                        fontSize: 14,
                        textAlignVertical: 'center',
                        backgroundColor: colors.input,
                        borderColor: colors.border,
                        color: isDark ? '#F8FAFC' : colors.text,
                      },
                    ]}
                    placeholder="e.g. 500, 1.5"
                    placeholderTextColor={isDark ? '#94A3B8' : '#64748B'}
                    keyboardType="numeric"
                    value={newVariantForm.content_quantity !== undefined && newVariantForm.content_quantity !== ''
                      ? String(newVariantForm.content_quantity)
                      : (newVariantForm.pack_quantity !== undefined && newVariantForm.pack_quantity !== '' ? String(newVariantForm.pack_quantity) : (newVariantForm.packSize || ''))}
                    onChangeText={(t) => setNewVariantForm((prev) => ({ ...prev, content_quantity: t, pack_quantity: t, packSize: t }))}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.label, { fontSize: 12, fontWeight: '700', color: colors.text, marginBottom: 4 }]}>
                    Inherited Unit
                  </Text>
                  <View
                    style={[
                      styles.input,
                      {
                        minHeight: 46,
                        backgroundColor: colors.card,
                        borderColor: colors.border,
                        justifyContent: 'center',
                        alignItems: 'center',
                        paddingHorizontal: 12,
                      },
                    ]}
                  >
                    <Text style={{ fontSize: 14, fontWeight: '800', color: colors.primary }}>
                      {editingProduct?.unit || 'Piece'}
                    </Text>
                  </View>
                </View>
              </View>

              {/* Net Unit chips for new variant */}
              <View style={{ marginBottom: 10 }}>
                <Text style={[styles.label, { fontSize: 11, color: colors.textSecondary, marginBottom: 4 }]}>Net Unit:</Text>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {NET_SIZE_PILLS.map((pill) => {
                    const isSelected = isPillSelected(newVariantForm.content_unit, pill);
                    return (
                      <TouchableOpacity
                        key={pill}
                        style={[
                          styles.modalCatPill,
                          { paddingHorizontal: 9, paddingVertical: 5, height: 32, justifyContent: 'center', backgroundColor: colors.card, borderColor: colors.border },
                          isSelected && { backgroundColor: colors.primary, borderColor: colors.primary },
                        ]}
                        onPress={() => setNewVariantForm((prev) => ({ ...prev, content_unit: isSelected ? '' : pill }))}
                        activeOpacity={0.7}
                      >
                        <Text
                          style={[
                            styles.modalCatText,
                            { fontSize: 11, color: colors.textSecondary },
                            isSelected && { color: colors.onPrimary, fontWeight: '700' },
                          ]}
                        >
                          {pill}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              {/* Row 3 (2 Columns, flex: 1 each, gap: 12): Cost Price on left + Sale Price on right */}
              <View style={{ flexDirection: 'row', gap: 12, marginBottom: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.label, { fontSize: 12, fontWeight: '700', color: colors.text, marginBottom: 4 }]}>
                    Cost Price (Rs.)
                  </Text>
                  <TextInput
                    style={[
                      styles.input,
                      {
                        minHeight: 46,
                        paddingHorizontal: 12,
                        paddingVertical: 10,
                        fontSize: 14,
                        textAlignVertical: 'center',
                        backgroundColor: colors.input,
                        borderColor: colors.border,
                        color: isDark ? '#F8FAFC' : colors.text,
                      },
                    ]}
                    placeholder="0.00"
                    placeholderTextColor={isDark ? '#94A3B8' : '#64748B'}
                    keyboardType="numeric"
                    value={newVariantForm.cost_price}
                    onChangeText={(t) => setNewVariantForm((prev) => ({ ...prev, cost_price: t }))}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.label, { fontSize: 12, fontWeight: '700', color: colors.text, marginBottom: 4 }]}>
                    Sale Price (Rs.) *
                  </Text>
                  <TextInput
                    style={[
                      styles.input,
                      {
                        minHeight: 46,
                        paddingHorizontal: 12,
                        paddingVertical: 10,
                        fontSize: 14,
                        textAlignVertical: 'center',
                        backgroundColor: colors.input,
                        borderColor: colors.border,
                        color: isDark ? '#F8FAFC' : colors.text,
                      },
                    ]}
                    placeholder="0.00"
                    placeholderTextColor={isDark ? '#94A3B8' : '#64748B'}
                    keyboardType="numeric"
                    value={newVariantForm.sale_price}
                    onChangeText={(t) => setNewVariantForm((prev) => ({ ...prev, sale_price: t }))}
                  />
                </View>
              </View>

              {/* Row 4 (2 Columns): Opening Stock on left + Low-Stock Alert Threshold on right */}
              <View style={{ flexDirection: 'row', gap: 12, marginBottom: 12 }}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.label, { fontSize: 12, fontWeight: '700', color: colors.text, marginBottom: 4 }]}>
                    Opening Stock
                  </Text>
                  <TextInput
                    style={[
                      styles.input,
                      {
                        minHeight: 46,
                        paddingHorizontal: 12,
                        paddingVertical: 10,
                        fontSize: 14,
                        textAlignVertical: 'center',
                        backgroundColor: colors.input,
                        borderColor: colors.border,
                        color: isDark ? '#F8FAFC' : colors.text,
                      },
                    ]}
                    placeholder="0"
                    placeholderTextColor={isDark ? '#94A3B8' : '#64748B'}
                    keyboardType="numeric"
                    value={newVariantForm.stock}
                    onChangeText={(t) => setNewVariantForm((prev) => ({ ...prev, stock: t }))}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.label, { fontSize: 12, fontWeight: '700', color: colors.text, marginBottom: 4 }]}>
                    Low-Stock Alert
                  </Text>
                  <TextInput
                    style={[
                      styles.input,
                      {
                        minHeight: 46,
                        paddingHorizontal: 12,
                        paddingVertical: 10,
                        fontSize: 14,
                        textAlignVertical: 'center',
                        backgroundColor: colors.input,
                        borderColor: colors.border,
                        color: isDark ? '#F8FAFC' : colors.text,
                      },
                    ]}
                    placeholder="5"
                    placeholderTextColor={isDark ? '#94A3B8' : '#64748B'}
                    keyboardType="numeric"
                    value={newVariantForm.min_stock !== undefined ? String(newVariantForm.min_stock) : '5'}
                    onChangeText={(t) => setNewVariantForm((prev) => ({ ...prev, min_stock: t }))}
                  />
                </View>
              </View>

              {/* Button: + Save Variant to Product */}
              <TouchableOpacity
                style={{
                  minHeight: 48,
                  paddingVertical: 12,
                  paddingHorizontal: 16,
                  borderRadius: 12,
                  backgroundColor: colors.primary,
                  justifyContent: 'center',
                  alignItems: 'center',
                  marginTop: 4,
                }}
                onPress={handleAddNewVariantToProduct}
                disabled={isAddingVariant}
              >
                {isAddingVariant ? (
                  <ActivityIndicator color={colors.onPrimary} />
                ) : (
                  <Text style={{ fontSize: 15, fontWeight: '700', color: '#FFFFFF', includeFontPadding: false }}>
                    + Save Variant to Product
                  </Text>
                )}
              </TouchableOpacity>
            </View>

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

            {/* Permanent Delete Product (Section 1) */}
            <TouchableOpacity
              style={[styles.submitBtn, { backgroundColor: '#B91C1C', marginTop: 10 }]}
              onPress={() => setDeleteTargetProduct(editingProduct)}
            >
              <Text style={[styles.submitBtnText, { color: '#FFFFFF' }]}>🗑 Permanently Delete</Text>
            </TouchableOpacity>
          </KeyboardAwareForm>
        </View>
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
        familyVariants={receivingFamilyVariants}
        initialVariantId={receivingInitialVariantId}
        onClose={() => {
          setIsReceivingModalOpen(false);
          setReceivingProduct(null);
          setReceivingFamilyVariants(null);
          setReceivingInitialVariantId(null);
        }}
        onSuccess={() => fetchProducts()}
      />

      {/* Archive Confirmation Modal */}
      <ConfirmDialog
        visible={!!archiveTargetProduct}
        title="Archive Product"
        message={
          archiveTargetProduct
            ? `Are you sure you want to archive "${archiveTargetProduct.name}"? It will be removed from active inventory and register checkout, but its audit history will be preserved.`
            : ''
        }
        confirmLabel="Archive"
        variant="destructive"
        isConfirming={isArchiving}
        onConfirm={handleConfirmArchive}
        onCancel={() => setArchiveTargetProduct(null)}
      />

      {/* Permanent Delete Confirmation Modal (Section 1) */}
      <ConfirmDialog
        visible={!!deleteTargetProduct}
        title="Permanently Delete Product?"
        message={
          deleteTargetProduct
            ? `Are you sure you want to permanently delete "${deleteTargetProduct.name}"? This physical deletion can ONLY be completed if this product has no historical sales, returns, or stock movements. If historical records exist, deletion will be blocked and you must Archive it instead.`
            : ''
        }
        confirmLabel="Delete Permanently"
        variant="destructive"
        isConfirming={isDeleting}
        onConfirm={handleConfirmPermanentDelete}
        onCancel={() => setDeleteTargetProduct(null)}
      />

      {/* Unsaved Changes Confirmation Dialog */}
      <UnsavedChangesDialog
        visible={showUnsavedDialog}
        onDiscard={() => {
          setShowUnsavedDialog(false);
          if (unsavedTarget === 'add') {
            setIsAddModalOpen(false);
            setFormData(initialFormState);
            setAddFormErrors({});
          } else {
            setIsEditModalOpen(false);
            setEditingProduct(null);
            setEditFormErrors({});
          }
        }}
        onKeepEditing={() => setShowUnsavedDialog(false)}
      />

      {/* Undo Archive Snackbar */}
      {undoArchiveProduct && (
        <UndoSnackbar
          message={`"${undoArchiveProduct.name}" archived`}
          onUndo={() => {
            const target = undoArchiveProduct;
            setUndoArchiveProduct(null);
            handleRestoreProduct(target);
          }}
          onDismiss={() => setUndoArchiveProduct(null)}
        />
      )}

      {/* Session Expired Re-authentication Sheet (A5) */}
      <SessionExpiredSheet
        visible={sessionExpired}
        username={cashier?.username || ''}
        onLogin={async (u, p) => {
          await login(u, p);
          setSessionExpired(false);
          fetchProducts();
        }}
        onDismiss={() => setSessionExpired(false)}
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
  // Anti-Squish 2-Row Vertical Card Layout
  antiSquishCard: {
    flexDirection: 'column',
    padding: 14,
    gap: 12,
    marginHorizontal: 16,
    marginBottom: 10,
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  cardRowTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  cardLeftInfoBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  productIconBadge: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  productInfoTextBlock: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  productTitleText: {
    fontSize: 15,
    fontWeight: '700',
  },
  productMetaText: {
    fontSize: 12,
    marginTop: 2,
  },
  statusPillBadge: {
    alignSelf: 'flex-start',
    flexShrink: 0,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
  },
  statusPillBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  cardDivider: {
    height: 1,
    opacity: 0.5,
  },
  cardRowBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  actionButtonsRow: {
    flex: 1,
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  actionPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    minHeight: 30,
  },
  actionPillBtnText: {
    fontSize: 11,
    fontWeight: '700',
  },
  stepperContainer: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 10,
    overflow: 'hidden',
    height: 34,
  },
  stepperTouchBtn: {
    width: 32,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperTouchBtnText: {
    fontSize: 16,
    fontWeight: '800',
  },
  stepperQtyText: {
    minWidth: 28,
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '800',
    paddingHorizontal: 2,
  },
  variantHeaderActionsRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  variantCountPill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    flexShrink: 0,
  },
  variantCountPillText: {
    fontSize: 11,
    fontWeight: '800',
  },
  iconActionBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  variantSubRowsContainer: {
    borderTopWidth: 1,
    marginHorizontal: -14,
    marginBottom: -14,
    paddingHorizontal: 14,
    paddingBottom: 14,
    paddingTop: 4,
  },
  variantSubRowCard: {
    paddingVertical: 10,
    gap: 8,
  },
  variantSubRowLeft: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  variantTitleText: {
    fontSize: 13,
    fontWeight: '700',
    flexShrink: 1,
  },
  miniUnitTag: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 4,
    borderWidth: 1,
  },
  miniUnitTagText: {
    fontSize: 10,
    fontWeight: '700',
  },
  variantMetaText: {
    fontSize: 11,
    marginTop: 2,
  },
  // Legacy / Shared styles
  productCard: {
    marginHorizontal: 16,
    marginBottom: 10,
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
    padding: 12,
  },
  cardTopRowLegacy: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  cardIconBox: {
    width: 42,
    height: 42,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  cardMainInfo: {
    flex: 1,
  },
  cardTitleAndBadge: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  productCardTitle: {
    fontSize: 15,
    fontWeight: '700',
    flex: 1,
    lineHeight: 20,
  },
  cardTagsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  brandPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  brandPillText: {
    fontSize: 11,
    fontWeight: '600',
  },
  skuPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  skuPillText: {
    fontSize: 11,
    fontWeight: '600',
  },
  stockBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  stockBadgeText: {
    fontSize: 11,
    fontWeight: '800',
  },
  cardMiddleSection: {
    marginTop: 8,
  },
  categoryBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 6,
  },
  categoryChip: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 6,
  },
  categoryChipText: {
    fontSize: 11,
    fontWeight: '600',
  },
  unitChip: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 6,
    borderWidth: 1,
  },
  unitChipText: {
    fontSize: 11,
    fontWeight: '700',
  },
  cardDescription: {
    fontSize: 11,
    fontStyle: 'italic',
    marginBottom: 4,
  },
  pricingStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: 1,
    paddingVertical: 6,
    paddingHorizontal: 10,
    marginTop: 4,
  },
  priceColumn: {
    flex: 1,
    alignItems: 'center',
  },
  priceColLabel: {
    fontSize: 10,
    fontWeight: '500',
    marginBottom: 1,
  },
  priceColValue: {
    fontSize: 12,
    fontWeight: '700',
  },
  priceColDivider: {
    width: 1,
    height: 22,
    marginHorizontal: 4,
  },
  cardActionToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    marginTop: 10,
    paddingTop: 10,
  },
  actionBtnsLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    minHeight: 32,
  },
  actionButtonLabel: {
    fontSize: 11,
    fontWeight: '700',
  },
  expandToggleBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  expandToggleText: {
    fontSize: 12,
    fontWeight: '700',
  },
  variantSubCard: {
    paddingVertical: 8,
  },
  variantTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  variantNameText: {
    fontSize: 13,
    fontWeight: '700',
    flexShrink: 1,
  },
  variantActionsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  stepperTouch: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 10,
    overflow: 'hidden',
    height: 34,
  },
  stepTouchBtn: {
    width: 32,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepTouchBtnText: {
    fontSize: 16,
    fontWeight: '800',
  },
  stepTouchQty: {
    minWidth: 28,
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '800',
    paddingHorizontal: 2,
  },
  itemCard: {
    marginHorizontal: 16,
    marginBottom: 8,
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  standardProductRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 12,
  },
  variantHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
  },
  variantHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    flexShrink: 1,
    marginRight: 8,
  },
  variantHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  expandChevronBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emeraldPill: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  emeraldPillText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#047857',
  },
  variantListContainer: {
    borderTopWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  variantSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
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
  paginationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 16,
    marginTop: 8,
  },
  pageBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  pageBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  pageIndicatorText: {
    fontSize: 13,
    fontWeight: '600',
  },
});
