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
  const LIMIT = 20;

  // Selected sale for detail modal
  const [saleDetail, setSaleDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailModalVisible, setDetailModalVisible] = useState(false);
  const [returnModalVisible, setReturnModalVisible] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const fetchSales = useCallback(async (reset = false) => {
    try {
      setFetchError(null);
      const currentOffset = reset ? 0 : offset;
      const params = { limit: LIMIT, offset: currentOffset };
      if (searchQuery.trim()) {
        params.sale_number = searchQuery.trim();
      }
      const data = await salesService.getSales(params);
      if (reset) {
        setSales(data);
        setOffset(data.length);
      } else {
        setSales((prev) => [...prev, ...data]);
        setOffset((prev) => prev + data.length);
      }
      setHasMore(data.length === LIMIT);
    } catch (err) {
      if (err?.status === 401 || err?.code === 'UNAUTHORIZED' || err?.response?.status === 401) {
        setSessionExpired(true);
      }
      const msg = mapApiError(err).userMessage;
      setFetchError(msg);
      Toast.show({ type: 'error', text1: 'Sales History Error', text2: msg });
    } finally {
      setLoading(false);
      setRefreshing(false);
      setLoadingMore(false);
    }
  }, [offset, searchQuery]);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      fetchSales(true);
    }, [fetchSales])
  );

  const onRefresh = () => {
    setRefreshing(true);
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
      const detail = await salesService.getSaleDetail(saleId);
      setSaleDetail(detail);
    } catch (err) {
      Toast.show({ type: 'error', text1: 'Error', text2: mapApiError(err).userMessage });
      setDetailModalVisible(false);
    } finally {
      setLoadingDetail(false);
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
          <Text style={[styles.saleNumberText, { color: colors.text }]}>{item.sale_number}</Text>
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
      <AppHeader subtitle="SALES HISTORY" />
      <SyncStatusBar />

      {/* Receipt Search Filter */}
      <View style={[styles.searchContainer, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <TextInput
          style={[styles.searchInput, { color: colors.text }]}
          placeholder="Search receipt # (e.g. SALE-20261120-001)"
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
              query={searchQuery}
              onClear={() => {
                setSearchQuery('');
                setLoading(true);
                fetchSales(true);
              }}
            />
          ) : (
            <EmptyState
              title="No Sales Yet"
              message="Completed cashier checkouts will appear here."
            />
          )
        ) : (
          <FlatList
            data={sales}
            keyExtractor={(item) => String(item.id)}
            renderItem={renderSaleItem}
            contentContainerStyle={styles.listContainer}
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
                  <View>
                    <Text style={[styles.modalSaleNumber, { color: colors.text }]}>
                      {saleDetail.sale_number}
                    </Text>
                    <Text style={[styles.modalDate, { color: colors.textSecondary }]}>
                      {formatDate(saleDetail.created_at)}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={[styles.closeBtn, { backgroundColor: colors.surfaceMuted }]}
                    onPress={() => setDetailModalVisible(false)}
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
                </View>

                {/* Return Action */}
                <TouchableOpacity
                  style={[styles.returnActionBtn, { backgroundColor: '#DC2626' }]}
                  onPress={() => {
                    setDetailModalVisible(false);
                    setReturnModalVisible(true);
                  }}
                >
                  <Text style={styles.returnActionBtnText}>Process Return / Refund</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.doneBtn, { backgroundColor: colors.primary }]}
                  onPress={() => setDetailModalVisible(false)}
                >
                  <Text style={[styles.doneBtnText, { color: colors.onPrimary }]}>Close Receipt</Text>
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
});
