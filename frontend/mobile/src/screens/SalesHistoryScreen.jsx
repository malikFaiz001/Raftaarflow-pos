// src/screens/SalesHistoryScreen.jsx
import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Modal,
  ScrollView,
  Platform,
} from 'react-native';
import Toast from 'react-native-toast-message';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { salesService, formatMoney, api, csvExportService } from '../services/api';
import { mapApiError } from '../services/apiError';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../theme/ThemeContext';
import AppHeader from '../components/AppHeader';
import { SyncStatusBar } from '../components/SyncStatusBar';
import { ReturnModal } from '../components/ReturnModal';
import BitnekaFooter from '../components/BitnekaFooter';
import { offlineDb } from '../services/offlineDb';
import { printOrShareReceipt } from '../services/receiptService';
import {
  EmptyState,
  NoResultsState,
  SkeletonShimmer,
  ErrorState,
  SessionExpiredSheet,
} from '../components/states';

export default function SalesHistoryScreen() {
  const { cashier, login } = useAuth();
  const { colors } = useTheme();
  const [sessionExpired, setSessionExpired] = useState(false);
  const [sales, setSales] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [offset, setOffset] = useState(0);
  const [fetchError, setFetchError] = useState(null);
  const [isPrinting, setIsPrinting] = useState(false);
  const [shopSettings, setShopSettings] = useState({
    shop_name: 'NORTHSTAR RETAIL',
    shop_address: '85 Main Boulevard, Lahore',
    phone_number: '+92 300 123 4567',
    tax_info: 'NTN 2048849-1',
    logo_url: '',
  });
  const LIMIT = 20;

  // Selected sale for detail modal
  const [saleDetail, setSaleDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailModalVisible, setDetailModalVisible] = useState(false);
  const [returnModalVisible, setReturnModalVisible] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const fetchShopSettings = useCallback(async () => {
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
    } catch (_) {}
  }, []);

  const getOfflineSales = useCallback((query = '') => {
    try {
      const outbox = offlineDb.getAllOutbox() || [];
      const trimmedQ = query.trim().toLowerCase();
      return outbox
        .filter((item) => item.action_type === 'CHECKOUT' && item.payload)
        .map((item) => {
          const idempKey = item.payload.idempotency_key || item.idempotency_key || item.queue_id;
          const saleNumber = `OFFLINE-${idempKey.slice(0, 8).toUpperCase()}`;
          return {
            id: `offline_${item.queue_id}`,
            queue_id: item.queue_id,
            sale_number: saleNumber,
            total_amount: item.payload.total_amount,
            items_count: item.payload.items_count || (item.payload.items ? item.payload.items.length : 0),
            cash_received: item.payload.cash_received,
            change_due: item.payload.change_due,
            payment_method: item.payload.payment_method || 'cash',
            status: 'queued_offline',
            created_at: item.created_at || new Date().toISOString(),
            cashier_reference: cashier?.name || cashier?.username || 'Cashier',
            shop_name: shopSettings.shop_name || cashier?.shop_name || 'Raftar Flow Retail',
            items: (item.payload.items || []).map((it, idx) => ({
              id: `off_it_${idx}`,
              item_name: it.item_name,
              quantity: it.quantity,
              unit_sale_price_snapshot: it.unit_sale_price,
              line_total: (Number(it.quantity) * Number(it.unit_sale_price)).toFixed(2),
              bill_description: it.bill_description,
              is_custom: it.is_custom,
            })),
          };
        })
        .filter((s) => !trimmedQ || s.sale_number.toLowerCase().includes(trimmedQ));
    } catch (_) {
      return [];
    }
  }, [cashier, shopSettings]);

  const fetchSales = useCallback(async (reset = false, customOffset = null) => {
    const offlineList = getOfflineSales(searchQuery);
    try {
      setFetchError(null);
      const currentOffset = reset ? 0 : (customOffset !== null ? customOffset : offset);
      const params = { limit: LIMIT, offset: currentOffset };
      if (searchQuery.trim()) {
        params.sale_number = searchQuery.trim();
      }
      const data = await salesService.getSales(params);
      const salesArray = Array.isArray(data) ? data : (data?.items || data?.sales || []);
      if (reset) {
        // Merge offline pending sales at top of list
        const combined = [...offlineList, ...salesArray];
        setSales(combined);
        setOffset(salesArray.length);
      } else {
        setSales((prev) => [...prev, ...salesArray]);
        setOffset((prev) => prev + salesArray.length);
      }
      setHasMore(salesArray.length === LIMIT);
    } catch (err) {
      const isOffline =
        !err?.status ||
        err?.status === 0 ||
        err?.code === 'ECONNABORTED' ||
        err?.message === 'Network Error';

      if (isOffline && offlineList.length > 0) {
        setSales(offlineList);
        setHasMore(false);
        setFetchError(null);
      } else {
        if (err?.status === 401 || err?.code === 'UNAUTHORIZED' || err?.response?.status === 401) {
          setSessionExpired(true);
        }
        const msg = mapApiError(err).userMessage;
        setFetchError(msg);
        Toast.show({ type: 'error', text1: 'Sales History Error', text2: msg });
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
      setLoadingMore(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery, getOfflineSales]);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      fetchShopSettings();
      fetchSales(true);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
  );

  const onRefresh = () => {
    setRefreshing(true);
    fetchShopSettings();
    fetchSales(true);
  };

  const onLoadMore = () => {
    if (!loading && !loadingMore && hasMore) {
      setLoadingMore(true);
      fetchSales(false);
    }
  };

  const handleOpenDetail = async (saleId) => {
    setDetailModalVisible(true);
    setLoadingDetail(true);
    try {
      if (String(saleId).startsWith('offline_')) {
        const offSale = sales.find((s) => String(s.id) === String(saleId));
        if (offSale) {
          setSaleDetail(offSale);
          return;
        }
      }
      const detail = await salesService.getSaleDetail(saleId);
      setSaleDetail(detail);
    } catch (err) {
      Toast.show({ type: 'error', text1: 'Error', text2: mapApiError(err).userMessage });
      setDetailModalVisible(false);
    } finally {
      setLoadingDetail(false);
    }
  };

  const handlePrintBill = async () => {
    if (!saleDetail || isPrinting) return;
    setIsPrinting(true);
    try {
      await printOrShareReceipt(saleDetail, shopSettings);
    } catch (printErr) {
      console.warn('Printing error on reprint:', printErr);
      Toast.show({
        type: 'info',
        text1: 'Print Notice',
        text2: 'Could not launch printer dialog or PDF preview.',
      });
    } finally {
      setIsPrinting(false);
    }
  };

  const handleExportCsv = async () => {
    try {
      Toast.show({ type: 'info', text1: 'Exporting...', text2: 'Preparing sales CSV export.' });
      const dateStr = new Date().toISOString().split('T')[0];
      const filename = `RaftaarFlow_Sales_${dateStr}.csv`;
      const { savedLocation, share } = await csvExportService.exportAndSaveCsv('/sales/export/csv', filename);
      if (savedLocation) {
        Toast.show({
          type: 'success',
          text1: 'Sales CSV Saved',
          text2: `Saved to ${savedLocation}`,
          visibilityTime: 4000,
        });
      } else {
        Toast.show({
          type: 'success',
          text1: 'Sales CSV Ready',
          text2: 'Select app to save or share CSV.',
        });
        await share();
      }
    } catch (err) {
      Toast.show({ type: 'error', text1: 'Export Failed', text2: mapApiError(err).userMessage });
    }
  };

  const formatDate = (dateStr) => {
    if (!dateStr) return 'N/A';
    try {
      const d = new Date(dateStr);
      return (
        d.toLocaleDateString('en-GB', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        }) +
        ' ' +
        d.toLocaleTimeString('en-US', {
          hour: '2-digit',
          minute: '2-digit',
        })
      );
    } catch (_) {
      return dateStr;
    }
  };

  const renderSaleItem = ({ item }) => (
    <TouchableOpacity
      style={[
        styles.saleCard,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
        },
      ]}
      onPress={() => handleOpenDetail(item.id)}
      activeOpacity={0.7}
    >
      <View style={styles.cardHeaderRow}>
        <View style={styles.saleNumberContainer}>
          <Text style={[styles.saleNumberText, { color: colors.text }]}>
            {item.sale_number?.startsWith('Bill #') ? item.sale_number : `Bill #${item.sale_number}`}
          </Text>
          <Text style={[styles.saleDateText, { color: colors.textSecondary }]}>
            {formatDate(item.created_at)}
          </Text>
        </View>
        <View style={[styles.statusBadge, { backgroundColor: colors.accentMuted }]}>
          <Text style={[styles.statusText, { color: colors.accent }]}>
            {item.status.toUpperCase()}
          </Text>
        </View>
      </View>

      <View style={[styles.cardDivider, { backgroundColor: colors.border }]} />

      <View style={styles.cardFooterRow}>
        <View>
          <Text style={[styles.cashierMeta, { color: colors.text }]}>
            👤 {item.cashier_reference || (cashier ? cashier.name : 'Cashier')}
          </Text>
          <Text style={[styles.itemsMeta, { color: colors.textSecondary }]}>
            {item.items_count} items • {item.payment_method.toUpperCase()}
          </Text>
        </View>
        <Text style={[styles.saleAmount, { color: colors.primary }]}>
          {formatMoney(item.total_amount)}
        </Text>
      </View>
    </TouchableOpacity>
  );

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top']}>
      {/* Official Top App Header */}
      <AppHeader subtitle="BILLS & SALES" />
      <SyncStatusBar />

      {/* Receipt Search Filter */}
      <View style={[styles.searchContainer, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <TextInput
          style={[styles.searchInput, { color: colors.text }]}
          placeholder="Search by bill number..."
          placeholderTextColor="#94A3B8"
          value={searchQuery}
          onChangeText={(text) => {
            setSearchQuery(text);
          }}
          onSubmitEditing={() => {
            setLoading(true);
            fetchSales(true);
          }}
          returnKeyType="search"
          testID="sales-search-input"
          accessibilityLabel="Search by bill number"
        />
        {searchQuery.trim() ? (
          <TouchableOpacity
            style={[styles.clearSearchBtn, { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' }]}
            onPress={() => {
              setSearchQuery('');
              setLoading(true);
              fetchSales(true);
            }}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Text style={{ color: colors.textSecondary, fontWeight: '700' }}>✕</Text>
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity
          style={[styles.exportBtn, { backgroundColor: colors.surfaceMuted, borderColor: colors.border }]}
          onPress={handleExportCsv}
          accessibilityLabel="Export Sales CSV"
        >
          <Text style={{ fontSize: 13, fontWeight: '700', color: colors.primary }}>📥 CSV</Text>
        </TouchableOpacity>
      </View>

      {/* Main List */}
      <View style={styles.content}>
        {loading && !refreshing ? (
          <SkeletonShimmer lines={5} card={true} style={{ padding: 16 }} />
        ) : fetchError ? (
          <ErrorState message={fetchError} onRetry={() => fetchSales(true)} />
        ) : sales.length === 0 ? (
          searchQuery.trim() ? (
            <NoResultsState
              title="No sale found"
              query={searchQuery}
              onClear={() => {
                setSearchQuery('');
                setLoading(true);
                fetchSales(true);
              }}
            />
          ) : (
            <EmptyState
              title="No Bills Yet"
              message="Completed sales and bills will appear here."
            />
          )
        ) : (
          <FlatList
            data={sales}
            keyExtractor={(item) => String(item.id)}
            renderItem={renderSaleItem}
            contentContainerStyle={styles.listContainer}
            initialNumToRender={10}
            maxToRenderPerBatch={10}
            windowSize={7}
            removeClippedSubviews={Platform.OS === 'android'}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} />
            }
            onEndReached={onLoadMore}
            onEndReachedThreshold={0.3}
            ListFooterComponent={
              <View style={{ paddingVertical: 12 }}>
                {loadingMore ? <ActivityIndicator style={{ marginVertical: 16 }} color={colors.primary} /> : null}
                <BitnekaFooter variant="onLight" style={{ marginVertical: 12 }} />
              </View>
            }
          />
        )}
      </View>

      {/* Sale Detail Modal */}
      <Modal
        visible={detailModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setDetailModalVisible(false)}
      >
        <View style={[styles.modalOverlay, { backgroundColor: colors.overlay }]}>
          <View style={[styles.modalContent, { backgroundColor: colors.surface }]}>
            {loadingDetail || !saleDetail ? (
              <View style={{ padding: 24 }}>
                <SkeletonShimmer lines={4} />
              </View>
            ) : (
              <ScrollView showsVerticalScrollIndicator={false}>
                {/* Modal Header */}
                <View style={styles.modalHeader}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={[styles.modalSaleNumber, { color: colors.text }]}>
                      {saleDetail.sale_number?.startsWith('Bill #') ? saleDetail.sale_number : `Bill #${saleDetail.sale_number}`}
                    </Text>
                    <Text style={[styles.modalDate, { color: colors.textSecondary }]}>
                      {formatDate(saleDetail.created_at)}
                    </Text>
                    <Text style={[styles.modalShopName, { color: colors.primary }]}>
                      🏪 {saleDetail.shop_name || shopSettings.shop_name || cashier?.shop_name || 'Raftar Flow Retail'}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={[styles.closeBtn, { backgroundColor: colors.surfaceMuted }]}
                    onPress={() => setDetailModalVisible(false)}
                    accessibilityLabel="Close receipt"
                    accessibilityRole="button"
                  >
                    <Text style={[styles.closeBtnText, { color: colors.textSecondary }]}>✕</Text>
                  </TouchableOpacity>
                </View>

                {/* Metadata Row */}
                <View style={[styles.metaBox, { backgroundColor: colors.surfaceMuted, borderColor: colors.border }]}>
                  <View style={styles.metaRow}>
                    <Text style={[styles.metaLabel, { color: colors.textSecondary }]}>Cashier</Text>
                    <Text style={[styles.metaVal, { color: colors.text }]}>
                      {saleDetail.cashier_reference || 'N/A'}
                    </Text>
                  </View>
                  <View style={styles.metaRow}>
                    <Text style={[styles.metaLabel, { color: colors.textSecondary }]}>Payment Method</Text>
                    <Text style={[styles.metaVal, { color: colors.text }]}>
                      {saleDetail.payment_method.toUpperCase()}
                    </Text>
                  </View>
                  <View style={styles.metaRow}>
                    <Text style={[styles.metaLabel, { color: colors.textSecondary }]}>Status</Text>
                    <Text style={[styles.metaVal, { color: colors.accent, fontWeight: '700' }]}>
                      {saleDetail.status.toUpperCase()}
                    </Text>
                  </View>
                </View>

                <Text style={[styles.itemsSectionTitle, { color: colors.text }]}>
                  Purchased Items ({saleDetail.items_count})
                </Text>

                {/* Itemized Line Items */}
                {saleDetail.items?.map((it, idx) => (
                  <View
                    key={it.id || idx}
                    style={[styles.lineItemRow, { borderBottomColor: colors.border }]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.lineItemName, { color: colors.text }]}>
                        {it.item_name} {it.variant_name_snapshot ? `(${it.variant_name_snapshot})` : ''}
                      </Text>
                      <Text style={[styles.lineItemSub, { color: colors.textSecondary }]}>
                        {it.quantity} × {formatMoney(it.unit_sale_price_snapshot)}
                        {it.category_name_snapshot ? ` • ${it.category_name_snapshot}` : ''}
                        {it.is_custom ? ' (Custom)' : ''}
                      </Text>
                      {it.bill_description ? (
                        <Text style={[styles.lineItemSub, { color: '#0284C7', fontStyle: 'italic', marginTop: 2 }]}>
                          Note: {it.bill_description}
                        </Text>
                      ) : null}
                    </View>
                    <Text style={[styles.lineItemTotal, { color: colors.text }]}>
                      {formatMoney(it.line_total)}
                    </Text>
                  </View>
                ))}

                <View style={[styles.summaryBox, { borderTopColor: colors.border }]}>
                  <View style={styles.summaryRow}>
                    <Text style={[styles.summaryTotalLabel, { color: colors.text }]}>Total Paid (Cash)</Text>
                    <Text style={[styles.summaryTotalVal, { color: colors.primary }]}>
                      {formatMoney(saleDetail.total_amount)}
                    </Text>
                  </View>
                  {saleDetail.cash_received ? (
                    <View style={[styles.summaryRow, { marginTop: 6 }]}>
                      <Text style={[styles.metaLabel, { color: colors.textSecondary }]}>Cash Tendered</Text>
                      <Text style={[styles.metaVal, { color: colors.text }]}>
                        {formatMoney(saleDetail.cash_received)}
                      </Text>
                    </View>
                  ) : null}
                  {saleDetail.change_due ? (
                    <View style={[styles.summaryRow, { marginTop: 6 }]}>
                      <Text style={[styles.metaLabel, { color: colors.textSecondary }]}>Change Returned</Text>
                      <Text style={[styles.metaVal, { color: '#059669', fontWeight: '700' }]}>
                        {formatMoney(saleDetail.change_due)}
                      </Text>
                    </View>
                  ) : null}
                </View>

                {/* Print Bill Action (PART G: Reprint from sales history) */}
                <TouchableOpacity
                  style={[styles.printBillBtn, { backgroundColor: '#10A37F' }]}
                  onPress={handlePrintBill}
                  disabled={isPrinting}
                  activeOpacity={0.8}
                  testID="reprint-bill-btn"
                  accessibilityLabel="Print Bill"
                  accessibilityRole="button"
                >
                  {isPrinting ? (
                    <ActivityIndicator color="#FFFFFF" size="small" />
                  ) : (
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
                      <Text style={{ fontSize: 16, marginRight: 6, color: '#FFFFFF' }}>🖨️</Text>
                      <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 15 }}>Print Bill</Text>
                    </View>
                  )}
                </TouchableOpacity>

                {/* Return Action */}
                <TouchableOpacity
                  style={[styles.returnActionBtn, { backgroundColor: '#DC2626' }]}
                  onPress={() => {
                    setDetailModalVisible(false);
                    setReturnModalVisible(true);
                  }}
                  accessibilityLabel="Process Return / Refund"
                  accessibilityRole="button"
                >
                  <Text style={styles.returnActionBtnText}>Process Return / Refund</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.doneBtn, { backgroundColor: colors.surfaceMuted, borderWidth: 1, borderColor: colors.border }]}
                  onPress={() => setDetailModalVisible(false)}
                  accessibilityLabel="Close Receipt"
                  accessibilityRole="button"
                >
                  <Text style={[styles.doneBtnText, { color: colors.text }]}>Close Receipt</Text>
                </TouchableOpacity>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* Return & Refund Modal */}
      <ReturnModal
        visible={returnModalVisible}
        sale={saleDetail}
        onClose={() => setReturnModalVisible(false)}
        onSuccess={() => {
          setReturnModalVisible(false);
          fetchSales(true);
        }}
      />

      {/* Session Expired Re-authentication Sheet (A5) */}
      <SessionExpiredSheet
        visible={sessionExpired}
        username={cashier?.username || ''}
        onLogin={async (u, p) => {
          await login(u, p);
          setSessionExpired(false);
          fetchSales(true);
        }}
        onDismiss={() => setSessionExpired(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  logoBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: 18, fontWeight: '800' },
  headerSubtitle: { fontSize: 11, fontWeight: '700', letterSpacing: 1 },
  cashierBadge: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
  },
  cashierBadgeText: { fontSize: 12, fontWeight: '700' },
  content: { flex: 1 },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  loadingText: { marginTop: 12, fontSize: 14 },
  emptyIcon: { fontSize: 48, marginBottom: 12 },
  emptyTitle: { fontSize: 20, fontWeight: '800', marginBottom: 6 },
  emptySubtitle: { fontSize: 14, textAlign: 'center' },
  listContainer: { padding: 16, gap: 12 },
  saleCard: {
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  saleNumberContainer: { flex: 1 },
  saleNumberText: { fontSize: 15, fontWeight: '800', marginBottom: 2 },
  saleDateText: { fontSize: 12 },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
  statusText: { fontSize: 10, fontWeight: '800' },
  cardDivider: { height: 1, marginVertical: 12 },
  cardFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
  },
  cashierMeta: { fontSize: 12, fontWeight: '600', marginBottom: 2 },
  itemsMeta: { fontSize: 11 },
  saleAmount: { fontSize: 18, fontWeight: '800' },
  modalOverlay: { flex: 1, justifyContent: 'flex-end' },
  modalContent: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    maxHeight: '85%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 16,
  },
  modalSaleNumber: { fontSize: 20, fontWeight: '800' },
  modalDate: { fontSize: 12, marginTop: 2 },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtnText: { fontSize: 16, fontWeight: '700' },
  metaBox: {
    borderRadius: 12,
    padding: 12,
    marginBottom: 20,
    borderWidth: 1,
  },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
  metaLabel: { fontSize: 13 },
  metaVal: { fontSize: 13, fontWeight: '600' },
  itemsSectionTitle: { fontSize: 15, fontWeight: '700', marginBottom: 12 },
  lineItemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  lineItemName: { fontSize: 14, fontWeight: '700' },
  lineItemSub: { fontSize: 12, marginTop: 2 },
  lineItemTotal: { fontSize: 14, fontWeight: '700' },
  summaryBox: {
    marginTop: 20,
    paddingTop: 16,
    borderTopWidth: 2,
    marginBottom: 20,
  },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  summaryTotalLabel: { fontSize: 16, fontWeight: '700' },
  summaryTotalVal: { fontSize: 20, fontWeight: '800' },
  doneBtn: {
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
    marginBottom: 10,
  },
  doneBtnText: { fontSize: 16, fontWeight: '700' },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginTop: 12,
    marginBottom: 4,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 10,
    fontSize: 14,
  },
  clearSearchBtn: {
    padding: 6,
  },
  exportBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    marginLeft: 8,
  },
  returnActionBtn: {
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    marginBottom: 10,
  },
  returnActionBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  printBillBtn: {
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  modalShopName: {
    fontSize: 13,
    fontWeight: '600',
    marginTop: 2,
  },
});
