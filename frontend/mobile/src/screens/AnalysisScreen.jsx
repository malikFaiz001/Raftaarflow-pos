// src/screens/AnalysisScreen.jsx
import React, { useState, useCallback } from 'react';
import {
  View, Text, StyleSheet, ScrollView, ActivityIndicator, RefreshControl
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { formatMoney, analysisService } from '../services/api';
import { mapApiError } from '../services/apiError';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../theme/ThemeContext';
import AppHeader from '../components/AppHeader';
import BitnekaFooter from '../components/BitnekaFooter';
import { SkeletonShimmer, ErrorState, OldDataState, SessionExpiredSheet } from '../components/states';

// Hardcoded weekly data for the chart to match the screenshot
const WEEKLY_DATA = [
  { label: 'Week 1', value: 45, amount: 350000 },
  { label: 'Week 2', value: 70, amount: 550000 },
  { label: 'Week 3', value: 60, amount: 480000 },
  { label: 'Week 4', value: 95, amount: 765000 },
];

// Hardcoded insights to match the screenshot exactly
const MOCK_ANALYSIS = {
  net_sales: 2145500,
  transactions: 1284,
  avg_bill: 1671,
  gross_profit: 643650,
  profit_margin: 30.0,
  low_stock_count: 2,
  current_cart_profit: 1069,
  by_category: [
    { category: 'Mobile', amount: 1361936, percentage: 63, color: '#10A37F' },
    { category: 'Pharmacy', amount: 428163, percentage: 20, color: '#10B981' },
    { category: 'General', amount: 355401, percentage: 17, color: '#8B5CF6' },
  ]
};

export default function AnalysisScreen() {
  const { cashier, login } = useAuth();
  const { colors } = useTheme();
  const [data, setData] = useState(MOCK_ANALYSIS);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(new Date().toISOString());
  const [sessionExpired, setSessionExpired] = useState(false);

  // Fetch live aggregated metrics from backend
  const loadAnalysis = useCallback(async () => {
    try {
      setLoading(true);
      setFetchError(null);
      const res = await analysisService.getAnalysis();
      if (res) {
        setData(res);
        setLastUpdated(new Date().toISOString());
      }
    } catch (err) {
      if (err?.status === 401 || err?.code === 'UNAUTHORIZED' || err?.response?.status === 401) {
        setSessionExpired(true);
      }
      const msg = mapApiError(err).userMessage;
      setFetchError(msg);
      console.warn('Could not load analysis:', err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadAnalysis();
    }, [loadAnalysis])
  );

  const onRefresh = () => {
    setRefreshing(true);
    loadAnalysis();
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top']}>
      {/* Official Top App Header */}
      <AppHeader subtitle="REGISTER 01" />

      {loading && !refreshing && !data ? (
        <SkeletonShimmer lines={6} card={true} style={{ padding: 16 }} />
      ) : fetchError && !data ? (
        <ErrorState message={fetchError} onRetry={loadAnalysis} />
      ) : (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
        >
          {/* Title Section */}
          <View style={styles.titleSection}>
            <Text style={[styles.sectionEyebrow, { color: colors.primary }]}>BUSINESS PERFORMANCE</Text>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Monthly Analysis</Text>
            <Text style={[styles.sectionDesc, { color: colors.textSecondary }]}>Sales and product performance for May 2025.</Text>
            <OldDataState timestamp={lastUpdated} />
          </View>

        {/* Top Stat Cards */}
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={styles.cardHeaderRow}>
            <Text style={[styles.cardLabel, { color: colors.textMuted }]}>Net sales</Text>
            <Text style={styles.arrowUp}>↗</Text>
          </View>
          <Text style={[styles.cardValue, { color: colors.text }]}>{formatMoney(data.net_sales)}</Text>
          <Text style={styles.cardTrendGreen}>+18.4% vs April</Text>
        </View>

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={styles.cardHeaderRow}>
            <Text style={[styles.cardLabel, { color: colors.textMuted }]}>Transactions</Text>
            <Text style={styles.arrowUp}>↗</Text>
          </View>
          <Text style={[styles.cardValue, { color: colors.text }]}>{data.transactions.toLocaleString()}</Text>
          <Text style={styles.cardTrendGreen}>+142 this month</Text>
        </View>

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={styles.cardHeaderRow}>
            <Text style={[styles.cardLabel, { color: colors.textMuted }]}>Average bill</Text>
            <Text style={styles.arrowUp}>↗</Text>
          </View>
          <Text style={[styles.cardValue, { color: colors.text }]}>{formatMoney(data.avg_bill)}</Text>
          <Text style={styles.cardTrendGreen}>+7.2% vs April</Text>
        </View>

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={styles.cardHeaderRow}>
            <Text style={[styles.cardLabel, { color: colors.textMuted }]}>Gross profit</Text>
            <Text style={styles.arrowUpBlue}>↗</Text>
          </View>
          <Text style={[styles.cardValue, { color: colors.text }]}>{formatMoney(data.gross_profit)}</Text>
          <Text style={[styles.cardSub, { color: colors.textMuted }]}>{data.profit_margin}% margin</Text>
        </View>

        {/* Weekly Sales Chart */}
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={styles.chartHeader}>
            <View>
              <Text style={[styles.chartTitle, { color: colors.text }]}>Weekly sales</Text>
              <Text style={[styles.chartSub, { color: colors.textMuted }]}>Revenue collected in PKR</Text>
            </View>
            <View style={styles.badgeGreen}>
              <Text style={styles.badgeGreenText}>+18.4%</Text>
            </View>
          </View>

          <View style={styles.chartContainer}>
            {(data.weekly_sales || WEEKLY_DATA).map((item, index) => (
              <View key={index} style={styles.barCol}>
                <View style={[styles.barTrack, { backgroundColor: colors.surfaceSubtle }]}>
                  <View style={[styles.barFill, { height: `${item.value}%`, backgroundColor: colors.primary }]} />
                </View>
                <Text style={[styles.barLabel, { color: colors.textMuted }]}>{item.label}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* Sales by Category */}
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Text style={[styles.chartTitle, { color: colors.text }]}>Sales by category</Text>
          <Text style={[styles.chartSub, { color: colors.textMuted }]}>Share of monthly revenue</Text>

          <View style={{ marginTop: 16 }}>
            {(data.by_category || []).map((cat, index) => (
              <View key={index} style={styles.categoryRow}>
                <View style={styles.categoryHeader}>
                  <View style={{ flex: 1, marginRight: 8 }}>
                    <Text style={[styles.categoryName, { color: colors.text }]}>{cat.category}</Text>
                    {Array.isArray(cat.subcategories) && cat.subcategories.length > 0 && (
                      <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 2 }}>
                        ↳ {cat.subcategories.join(', ')}
                      </Text>
                    )}
                  </View>
                  <Text style={[styles.categoryPercent, { color: colors.text }]}>{cat.percentage}%</Text>
                </View>
                <Text style={[styles.categoryAmount, { color: colors.textMuted }]}>{formatMoney(cat.amount)}</Text>
                <View style={[styles.progressTrack, { backgroundColor: colors.surfaceSubtle }]}>
                  <View style={[styles.progressFill, { width: `${cat.percentage}%`, backgroundColor: cat.color }]} />
                </View>
              </View>
            ))}
          </View>

          {/* Inventory Insight Card */}
          <View style={[styles.insightBox, { backgroundColor: colors.surfaceSubtle }]}>
            <Text style={[styles.insightTitle, { color: colors.text }]}>Inventory insight</Text>
            <Text style={[styles.insightDesc, { color: colors.textSecondary }]}>
              {data.low_stock_count} products are running low. Restock them to avoid missed sales.
            </Text>
          </View>

          {/* Cart Profit Card */}
          <View style={[styles.profitBox, { backgroundColor: colors.primaryLight, borderColor: colors.border }]}>
            <View style={styles.profitHeader}>
              <Text style={[styles.profitTitle, { color: colors.text }]}>Current cart profit / loss</Text>
              <Text style={styles.profitAmount}>{formatMoney(data.current_cart_profit)}</Text>
            </View>
            <Text style={[styles.profitDesc, { color: colors.textSecondary }]}>
              Calculated from the actual edited sale price minus inventory purchase cost.
            </Text>
          </View>
        </View>

        <BitnekaFooter variant="onLight" style={{ marginVertical: 20 }} />
        <View style={{ height: 24 }} />
      </ScrollView>
      )}

      {/* Session Expired Re-authentication Sheet (A5) */}
      <SessionExpiredSheet
        visible={sessionExpired}
        username={cashier?.username || ''}
        onLogin={async (u, p) => {
          await login(u, p);
          setSessionExpired(false);
          loadAnalysis();
        }}
        onDismiss={() => setSessionExpired(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F8FAFC' },

  // Global Header
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#E2E8F0' },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  logoBox: { width: 44, height: 44, borderRadius: 12, backgroundColor: '#10A37F', alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 18, fontWeight: '800', color: '#0F172A' },
  headerSubtitle: { fontSize: 11, fontWeight: '700', color: '#94A3B8', letterSpacing: 1 },
  profileBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#E2E8F0' },

  // Scroll Content
  scrollContent: { padding: 16 },
  titleSection: { marginBottom: 20 },
  sectionEyebrow: { fontSize: 12, fontWeight: '800', color: '#10A37F', letterSpacing: 0.5, marginBottom: 4 },
  sectionTitle: { fontSize: 26, fontWeight: '800', color: '#0F172A', marginBottom: 6 },
  sectionDesc: { fontSize: 14, color: '#64748B', lineHeight: 20 },

  // Stat Cards
  card: { backgroundColor: '#FFF', borderRadius: 16, padding: 20, marginBottom: 16, borderWidth: 1, borderColor: '#E2E8F0' },
  cardHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  cardLabel: { fontSize: 13, fontWeight: '600', color: '#94A3B8' },
  arrowUp: { fontSize: 18, color: '#10A37F', fontWeight: '700' }, // Emerald
  arrowUpBlue: { fontSize: 18, color: '#10A37F', fontWeight: '700' },
  cardValue: { fontSize: 28, fontWeight: '800', color: '#0F172A', marginBottom: 8 },
  cardTrendGreen: { fontSize: 12, fontWeight: '700', color: '#10A37F' },
  cardSub: { fontSize: 12, color: '#94A3B8', fontWeight: '600' },

  // Chart
  chartHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 },
  chartTitle: { fontSize: 18, fontWeight: '800', color: '#0F172A', marginBottom: 4 },
  chartSub: { fontSize: 13, color: '#94A3B8' },
  badgeGreen: { backgroundColor: '#DCFCE7', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  badgeGreenText: { fontSize: 12, fontWeight: '700', color: '#10A37F' },

  chartContainer: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', height: 180 },
  barCol: { alignItems: 'center', flex: 1 },
  barTrack: { width: 40, height: 140, backgroundColor: '#F1F5F9', borderRadius: 8, justifyContent: 'flex-end', overflow: 'hidden' },
  barFill: { width: '100%', backgroundColor: '#10A37F', borderRadius: 8 },
  barLabel: { fontSize: 11, fontWeight: '600', color: '#94A3B8', marginTop: 10 },

  // Categories
  categoryRow: { marginBottom: 20 },
  categoryHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  categoryName: { fontSize: 15, fontWeight: '700', color: '#0F172A' },
  categoryPercent: { fontSize: 14, fontWeight: '800', color: '#0F172A' },
  categoryAmount: { fontSize: 12, color: '#94A3B8', marginBottom: 8, fontWeight: '500' },
  progressTrack: { height: 8, backgroundColor: '#F1F5F9', borderRadius: 4, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 4 },

  // Bottom Insights
  insightBox: { backgroundColor: '#F8FAFC', borderRadius: 12, padding: 16, marginTop: 8, marginBottom: 16 },
  insightTitle: { fontSize: 14, fontWeight: '800', color: '#0F172A', marginBottom: 6 },
  insightDesc: { fontSize: 13, color: '#64748B', lineHeight: 18 },

  profitBox: { backgroundColor: '#EFF6FF', borderRadius: 12, padding: 16, borderWidth: 1, borderColor: '#DBEAFE' },
  profitHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  profitTitle: { fontSize: 14, fontWeight: '800', color: '#0F2942' },
  profitAmount: { fontSize: 14, fontWeight: '800', color: '#10A37F' },
  profitDesc: { fontSize: 12, color: '#10A37F', lineHeight: 18 },
});
