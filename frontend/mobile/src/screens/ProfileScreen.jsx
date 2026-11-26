// src/screens/ProfileScreen.jsx
import React, { useState, useCallback } from 'react';
import {
  View, Text, StyleSheet, TextInput, TouchableOpacity,
  ActivityIndicator, Platform, Image, ScrollView, KeyboardAvoidingView
} from 'react-native';
import Toast from 'react-native-toast-message';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { api, formatMoney, csvExportService } from '../services/api';
import { mapApiError } from '../services/apiError';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../theme/ThemeContext';
import ThemeSelector from '../components/ThemeSelector';
import AppHeader from '../components/AppHeader';
import RaftarFlowLogo from '../components/RaftarFlowLogo';
import LogoutModal from '../components/LogoutModal';
import AnimatedDoorButton from '../components/AnimatedDoorButton';
import BitnekaFooter from '../components/BitnekaFooter';

const PROFILE_AVATAR = require('../../assets/profile-avatar-3d.png');

function useSafeInsets() {
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    return useSafeAreaInsets();
  } catch (_) {
    return { top: 0, bottom: 0, left: 0, right: 0 };
  }
}

export default function ProfileScreen({ navigation }) {
  const insets = useSafeInsets();
  const { cashier, logout } = useAuth();
  const { colors } = useTheme();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [isLogoutModalVisible, setLogoutModalVisible] = useState(false);
  const [retentionStatus, setRetentionStatus] = useState(null);
  const [formData, setFormData] = useState({
    shop_name: '',
    phone_number: '',
    shop_address: '',
    tax_info: '',
    timezone: 'Asia/Karachi',
    logo_url: '',
    retention_days: '90',
    warning_notice_days: '15',
  });

  // Fetch settings when screen is focused
  useFocusEffect(
    useCallback(() => {
      fetchSettings();
    }, [])
  );

  const fetchSettings = async () => {
    try {
      const { data } = await api.get('/settings');
      setFormData({
        shop_name: data.shop_name || '',
        phone_number: data.phone_number || '',
        shop_address: data.shop_address || '',
        tax_info: data.tax_info || '',
        timezone: data.timezone || 'Asia/Karachi',
        logo_url: data.logo_url || '',
        retention_days: '90',
        warning_notice_days: String(data.warning_notice_days || 15),
      });

      try {
        const retRes = await api.get('/settings/retention');
        setRetentionStatus(retRes.data);
      } catch (_) { }
    } catch (e) {
      console.log('No settings found or error:', e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleAcknowledgeWarning = async () => {
    try {
      await api.post('/settings/retention/acknowledge');
      setRetentionStatus(prev => prev ? { ...prev, warning_active: false } : null);
      Toast.show({ type: 'success', text1: 'Acknowledged', text2: 'Retention notice acknowledged.' });
    } catch (e) {
      Toast.show({ type: 'error', text1: 'Error', text2: mapApiError(e).userMessage });
    }
  };

  const handleExportCsv = async (type) => {
    try {
      Toast.show({ type: 'info', text1: 'Exporting...', text2: `Preparing ${type} CSV export.` });
      const endpoint = type === 'products' ? '/products/export/csv' : (type === 'returns' ? '/returns/export/csv' : '/sales/export/csv');
      const dateStr = new Date().toISOString().split('T')[0];
      const filename = `RaftaarFlow_${type.charAt(0).toUpperCase() + type.slice(1)}_${dateStr}.csv`;
      const { savedLocation, share } = await csvExportService.exportAndSaveCsv(endpoint, filename);
      if (savedLocation) {
        Toast.show({
          type: 'success',
          text1: 'CSV Export Saved',
          text2: `Saved to ${savedLocation}`,
          visibilityTime: 4000,
        });
      } else {
        Toast.show({
          type: 'success',
          text1: 'CSV Generated',
          text2: 'Select app to save or share CSV.',
        });
        await share();
      }
    } catch (e) {
      Toast.show({ type: 'error', text1: 'Export Failed', text2: mapApiError(e).userMessage });
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await api.put('/settings', {
        shop_name: formData.shop_name,
        phone_number: formData.phone_number,
        shop_address: formData.shop_address,
        tax_info: formData.tax_info,
        timezone: formData.timezone,
        retention_days: 90,
        warning_notice_days: parseInt(formData.warning_notice_days, 10) || 15,
      });
      Toast.show({ type: 'success', text1: 'Success', text2: 'Receipt settings saved successfully!' });
    } catch (e) {
      Toast.show({ type: 'error', text1: 'Error', text2: mapApiError(e).userMessage });
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = () => {
    setLogoutModalVisible(true);
  };

  const confirmLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
      setLogoutModalVisible(false);
    } catch (err) {
      console.warn('Logout error:', err.message);
    } finally {
      setLoggingOut(false);
    }
  };

  const handleChange = (key, value) => {
    setFormData(prev => ({ ...prev, [key]: value }));
  };

  if (loading) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top']}>
        <AppHeader subtitle="REGISTER 01" />
        <ActivityIndicator style={{ marginTop: 40 }} color={colors.primary} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top']}>
      <AppHeader subtitle="REGISTER 01" />

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={[
            styles.scrollContent,
            { flexGrow: 1, paddingBottom: (insets?.bottom || 0) + 100 },
          ]}
          keyboardShouldPersistTaps="handled"
          nestedScrollEnabled={true}
          scrollEnabled={true}
          showsVerticalScrollIndicator={true}
          testID="profile-settings-form"
        >

          {/* Title Section */}
          <View style={styles.titleSection}>
            {navigation?.canGoBack?.() ? (
              <TouchableOpacity
                onPress={() => navigation.goBack()}
                style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10, alignSelf: 'flex-start', paddingVertical: 4 }}
                accessibilityRole="button"
                accessibilityLabel="Go back"
              >
                <Text style={{ fontSize: 16, color: colors.primary, fontWeight: '700' }}>← Back</Text>
              </TouchableOpacity>
            ) : null}
            <Text style={[styles.sectionEyebrow, { color: colors.primary }]}>STORE & BUSINESS</Text>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Store & Settings</Text>
            <Text style={[styles.sectionDesc, { color: colors.textSecondary }]}>
              Manage your store account and receipt configuration.
            </Text>
          </View>

          <ThemeSelector />

          {/* Cashier Account Card */}
          <View style={[styles.cashierCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={styles.cashierCardTop}>
              <View style={styles.cashierAvatarRing}>
                <Image
                  source={PROFILE_AVATAR}
                  style={styles.cashierAvatarImage}
                  resizeMode="cover"
                  accessibilityLabel="Profile Avatar"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.cashierName, { color: colors.text }]}>{cashier?.name || 'Store Owner'}</Text>
                <Text style={[styles.cashierUsername, { color: colors.textMuted }]}>@{cashier?.username || 'owner'}</Text>
              </View>
            </View>

            <AnimatedDoorButton
              mode="logout"
              label="Log Out"
              onPress={handleLogout}
              loading={loggingOut}
              disabled={loggingOut}
              backgroundColor={colors.dangerLight}
              color={colors.danger}
              style={[styles.logoutBtn, { borderColor: colors.dangerLight }]}
              textStyle={[styles.logoutBtnText, { color: colors.danger }]}
              accessibilityLabel="Log Out"
              testID="profile-logout-btn"
            />
          </View>

        {/* Retention 5-day warning banner */}
        {retentionStatus?.warning_active && (
          <View style={[styles.warningBanner, { backgroundColor: '#FEF3C7', borderColor: '#F59E0B' }]}>
            <Text style={{ fontSize: 18, marginRight: 8 }}>⚠️</Text>
            <View style={{ flex: 1 }}>
              <Text style={[styles.warningTitle, { color: '#92400E' }]}>Data Retention Notice</Text>
              <Text style={[styles.warningText, { color: '#78350F' }]}>
                Records older than {retentionStatus.retention_days} days ({retentionStatus.eligible_sales_count || 0} sales) will become eligible for retention cleanup. You can export a CSV backup anytime.
              </Text>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                <TouchableOpacity
                  style={[styles.warningBtn, { backgroundColor: '#F59E0B' }]}
                  onPress={handleAcknowledgeWarning}
                >
                  <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>Acknowledge</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.warningBtn, { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#D97706' }]}
                  onPress={() => handleExportCsv('sales')}
                >
                  <Text style={{ color: '#92400E', fontSize: 12, fontWeight: '700' }}>Export Sales CSV</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        )}

            {/* Form Card */}
            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              <Text style={[styles.cardTitle, { color: colors.text }]}>Shop information</Text>

              <Text style={[styles.label, { color: colors.text }]}>Shop Name</Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder, color: colors.text }]}
                value={formData.shop_name}
                onChangeText={t => handleChange('shop_name', t)}
                placeholder="e.g. Northstar Retail"
                placeholderTextColor={colors.textMuted}
              />

              <Text style={[styles.label, { color: colors.text }]}>Phone Number</Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder, color: colors.text }]}
                value={formData.phone_number}
                onChangeText={t => handleChange('phone_number', t)}
                placeholder="e.g. +92 300 123 4567"
                placeholderTextColor={colors.textMuted}
                keyboardType="phone-pad"
              />

              <Text style={[styles.label, { color: colors.text }]}>Shop Address</Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder, color: colors.text }]}
                value={formData.shop_address}
                onChangeText={t => handleChange('shop_address', t)}
                placeholder="e.g. 85 Main Boulevard, Lahore"
                placeholderTextColor={colors.textMuted}
              />

              <Text style={[styles.label, { color: colors.text }]}>Tax / VAT Info</Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder, color: colors.text }]}
                value={formData.tax_info}
                onChangeText={t => handleChange('tax_info', t)}
                placeholder="e.g. NTN 2048849-1"
                placeholderTextColor={colors.textMuted}
              />

              <Text style={[styles.label, { color: colors.text }]}>Deletion Warning Notice (Days Before)</Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder, color: colors.text }]}
                value={formData.warning_notice_days}
                onChangeText={t => handleChange('warning_notice_days', t)}
                placeholder="15"
                placeholderTextColor={colors.textMuted}
                keyboardType="number-pad"
                testID="warning-notice-days-input"
              />
              <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: -8, marginBottom: 16 }}>
                Choose how many days before the 3-month data cleanup you want to be notified.
              </Text>

              {/* Save Button */}
              <TouchableOpacity
                style={[styles.saveBtn, { backgroundColor: colors.primary }, saving && { opacity: 0.7 }]}
                onPress={handleSave}
                disabled={saving}>
                <Text style={styles.saveBtnText}>{saving ? 'Saving...' : 'Save Settings'}</Text>
              </TouchableOpacity>

              <View style={[styles.divider, { backgroundColor: colors.border }]} />

              {/* Logo Upload UI (Mocked) */}
              <Text style={[styles.label, { color: colors.text }]}>Company Logo</Text>
              <TouchableOpacity style={[styles.uploadBox, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]}>
                <View style={[styles.uploadIconCircle, { backgroundColor: colors.surfaceMuted }]}>
                  <Text style={{ fontSize: 20, color: colors.primary }}>⬆️</Text>
                </View>
                <Text style={[styles.uploadTitle, { color: colors.text }]}>Upload Company Logo</Text>
                <Text style={[styles.uploadSub, { color: colors.textMuted }]}>Prints on every bill · PNG or JPG</Text>
              </TouchableOpacity>
            </View>

            {/* CSV Export & Financial Data Backup Card */}
            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              <Text style={[styles.cardTitle, { color: colors.text }]}>Data Export & Financial Backup</Text>
              <Text style={[styles.uploadSub, { color: colors.textMuted, marginBottom: 14 }]}>
                Export clean, tenant-scoped CSV spreadsheets with spreadsheet formula injection protection.
              </Text>

              <View style={{ gap: 10 }}>
                <TouchableOpacity
                  style={[styles.exportBtn, { borderColor: colors.border, backgroundColor: colors.surfaceSubtle }]}
                  onPress={() => handleExportCsv('sales')}
                >
                  <Text style={{ fontSize: 18 }}>📊</Text>
                  <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text style={[styles.exportBtnTitle, { color: colors.text }]}>Export Sales Transactions</Text>
                    <Text style={[styles.exportBtnSub, { color: colors.textMuted }]}>CSV receipt ledger with amounts & lines</Text>
                  </View>
                  <Text style={{ color: colors.primary, fontWeight: '700' }}>Export ›</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.exportBtn, { borderColor: colors.border, backgroundColor: colors.surfaceSubtle }]}
                  onPress={() => handleExportCsv('products')}
                >
                  <Text style={{ fontSize: 18 }}>📦</Text>
                  <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text style={[styles.exportBtnTitle, { color: colors.text }]}>Export Catalog & Inventory</Text>
                    <Text style={[styles.exportBtnSub, { color: colors.textMuted }]}>All products, pack variants & stock levels</Text>
                  </View>
                  <Text style={{ color: colors.primary, fontWeight: '700' }}>Export ›</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.exportBtn, { borderColor: colors.border, backgroundColor: colors.surfaceSubtle }]}
                  onPress={() => handleExportCsv('returns')}
                >
                  <Text style={{ fontSize: 18 }}>↩️</Text>
                  <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text style={[styles.exportBtnTitle, { color: colors.text }]}>Export Returns & Refunds</Text>
                    <Text style={[styles.exportBtnSub, { color: colors.textMuted }]}>Refund audit trail and items returned</Text>
                  </View>
                  <Text style={{ color: colors.primary, fontWeight: '700' }}>Export ›</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Live Preview Section */}
            <View style={styles.previewHeader}>
              <Text style={[styles.previewTitle, { color: colors.text }]}>Live bill preview</Text>
              <View style={[styles.liveBadge, { backgroundColor: colors.successLight }]}>
                <Text style={[styles.liveText, { color: colors.success }]}>LIVE</Text>
              </View>
            </View>

            {/* Receipt Paper */}
            <View style={[styles.receiptContainer, { backgroundColor: colors.surfaceSubtle }]}>
              <View style={styles.receiptPaper}>
                {formData.logo_url ? (
                  <View style={styles.receiptLogoBox}>
                    <Image
                      source={{ uri: `${(api.defaults.baseURL || '').replace(/\/api\/v1\/?$/, '')}${formData.logo_url}` }}
                      style={{ width: 44, height: 44, borderRadius: 8 }}
                      resizeMode="contain"
                    />
                  </View>
                ) : null}

                <Text style={styles.receiptShopName}>
                  {formData.shop_name.toUpperCase() || 'NORTHSTAR RETAIL'}
                </Text>
                <Text style={styles.receiptText}>{formData.shop_address || '85 Main Boulevard, Lahore'}</Text>
                <Text style={styles.receiptText}>{formData.phone_number || '+92 300 123 4567'}</Text>
                <Text style={styles.receiptText}>{formData.tax_info || 'NTN 2048849-1'}</Text>

                <View style={styles.dashedLine} />

                <View style={styles.receiptRow}>
                  <Text style={styles.receiptItemName}>Sample item × 1</Text>
                  <Text style={styles.receiptItemPrice}>{formatMoney(1200)}</Text>
                </View>

                <View style={styles.receiptRow}>
                  <Text style={styles.receiptItemName}>Another item × 2</Text>
                  <Text style={styles.receiptItemPrice}>{formatMoney(1800)}</Text>
                </View>

                <View style={styles.dashedLine} />

                <View style={styles.receiptTotalRow}>
                  <Text style={styles.receiptTotalText}>TOTAL</Text>
                  <Text style={styles.receiptTotalAmount}>{formatMoney(3000)}</Text>
                </View>

                <View style={styles.dashedLine} />

                <Text style={styles.receiptFooter}>WWW.BITNEKA.COM</Text>
                <Text style={styles.receiptSubFooter}>Product by Bitneka Technologies</Text>
                <Text style={styles.receiptSubFooter}>Cell: +923330200750</Text>
              </View>
            </View>

            {/* Global Attribution */}
            <BitnekaFooter variant="onLight" style={{ marginTop: 24, marginBottom: 8 }} />

            <View style={{ height: 40 }} />
          </ScrollView>
      </KeyboardAvoidingView>
      <LogoutModal
        visible={isLogoutModalVisible}
        onConfirm={confirmLogout}
        onCancel={() => setLogoutModalVisible(false)}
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
  closeHeaderBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center' },

  // Main Content
  scrollContent: { padding: 16 },
  titleSection: { marginBottom: 20 },
  sectionEyebrow: { fontSize: 12, fontWeight: '800', color: '#10A37F', letterSpacing: 0.5, marginBottom: 4 },
  sectionTitle: { fontSize: 26, fontWeight: '800', color: '#0F172A', marginBottom: 6 },
  sectionDesc: { fontSize: 14, color: '#64748B', lineHeight: 20 },

  // Cashier Card
  cashierCard: { backgroundColor: '#FFF', borderRadius: 16, padding: 16, marginBottom: 20, borderWidth: 1, borderColor: '#D1FAE5', shadowColor: '#10A37F', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 1 },
  cashierCardTop: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  cashierAvatarRing: {
    width: 60,
    height: 60,
    borderRadius: 30,
    borderWidth: 2,
    borderColor: '#10A37F',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
  },
  cashierAvatarImage: {
    width: 56,
    height: 56,
    borderRadius: 28,
  },
  cashierName: { fontSize: 16, fontWeight: '800', color: '#0F172A' },
  cashierUsername: { fontSize: 13, color: '#64748B' },
  activeShiftBadge: { backgroundColor: '#DCFCE7', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
  activeShiftText: { fontSize: 10, fontWeight: '800', color: '#16A34A' },
  logoutBtn: { backgroundColor: '#FEE2E2', borderWidth: 1, borderColor: '#FECACA', paddingVertical: 12, borderRadius: 10, alignItems: 'center' },
  logoutBtnText: { color: '#DC2626', fontSize: 14, fontWeight: '700' },

  // Form Card
  card: { backgroundColor: '#FFF', borderRadius: 16, padding: 20, marginBottom: 20, borderWidth: 1, borderColor: '#E2E8F0' },
  cardTitle: { fontSize: 16, fontWeight: '800', color: '#0F172A', marginBottom: 16 },
  label: { fontSize: 13, fontWeight: '700', color: '#0F172A', marginBottom: 8 },
  input: { backgroundColor: '#FFF', borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 12, paddingHorizontal: 16, paddingVertical: 14, fontSize: 15, color: '#0F172A', marginBottom: 16 },

  saveBtn: { backgroundColor: '#10A37F', paddingVertical: 16, borderRadius: 12, alignItems: 'center', marginBottom: 20 },
  saveBtnText: { color: '#FFF', fontSize: 16, fontWeight: '700' },

  divider: { height: 1, backgroundColor: '#E2E8F0', marginBottom: 20 },

  // Upload Box
  uploadBox: { borderWidth: 2, borderColor: '#E2E8F0', borderStyle: 'dashed', borderRadius: 16, padding: 24, alignItems: 'center', backgroundColor: '#F8FAFC' },
  uploadIconCircle: { width: 50, height: 50, borderRadius: 25, backgroundColor: '#EFF6FF', alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  uploadTitle: { fontSize: 15, fontWeight: '700', color: '#0F172A', marginBottom: 4 },
  uploadSub: { fontSize: 12, color: '#94A3B8' },

  // Preview Header
  previewHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, paddingHorizontal: 4 },
  previewTitle: { fontSize: 18, fontWeight: '800', color: '#0F172A' },
  liveBadge: { backgroundColor: '#DCFCE7', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  liveText: { fontSize: 12, fontWeight: '800', color: '#16A34A', letterSpacing: 0.5 },

  // Receipt Container
  receiptContainer: { backgroundColor: '#F1F5F9', borderRadius: 16, padding: 16, alignItems: 'center' },
  receiptPaper: { backgroundColor: '#FFF', width: '100%', padding: 24, borderRadius: 8, alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 2 },

  receiptLogoBox: { alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  receiptShopName: { fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace', fontSize: 16, fontWeight: '700', color: '#0F172A', marginBottom: 8, textAlign: 'center' },
  receiptText: { fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace', fontSize: 12, color: '#64748B', marginBottom: 4, textAlign: 'center' },

  dashedLine: { width: '100%', borderBottomWidth: 1, borderStyle: 'dashed', borderBottomColor: '#CBD5E1', marginVertical: 20 },

  receiptRow: { flexDirection: 'row', justifyContent: 'space-between', width: '100%', marginBottom: 12 },
  receiptItemName: { fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace', fontSize: 13, color: '#64748B' },
  receiptItemPrice: { fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace', fontSize: 13, color: '#64748B' },

  receiptTotalRow: { flexDirection: 'row', justifyContent: 'space-between', width: '100%', alignItems: 'center' },
  receiptTotalText: { fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace', fontSize: 16, fontWeight: '700', color: '#0F172A' },
  receiptTotalAmount: { fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace', fontSize: 18, fontWeight: '700', color: '#0F172A' },

  receiptFooter: { fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace', fontSize: 11, color: '#0F172A', fontWeight: '600', marginTop: 4, textAlign: 'center' },
  receiptSubFooter: { fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace', fontSize: 9, color: '#64748B', fontWeight: '500', marginTop: 2, textAlign: 'center' },
  warningBanner: {
    flexDirection: 'row',
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 20,
    alignItems: 'flex-start',
  },
  warningTitle: { fontSize: 14, fontWeight: '700', marginBottom: 2 },
  warningText: { fontSize: 12, lineHeight: 16 },
  warningBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  exportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
  exportBtnTitle: { fontSize: 14, fontWeight: '700' },
  exportBtnSub: { fontSize: 11, marginTop: 2 },
});
