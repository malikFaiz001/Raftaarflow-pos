// src/screens/ProfileScreen.jsx
import React, { useState, useCallback } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TextInput, TouchableOpacity,
  ActivityIndicator, KeyboardAvoidingView, Platform, Image
} from 'react-native';
import Toast from 'react-native-toast-message';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { api, formatMoney } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../theme/ThemeContext';
import ThemeSelector from '../components/ThemeSelector';
import AppHeader from '../components/AppHeader';
import RaftarFlowLogo from '../components/RaftarFlowLogo';
import ConfirmationModal from '../components/ConfirmationModal';

export default function ProfileScreen({ navigation }) {
  const { cashier, logout } = useAuth();
  const { colors } = useTheme();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [isLogoutModalVisible, setLogoutModalVisible] = useState(false);
  const [formData, setFormData] = useState({
    shop_name: '',
    phone_number: '',
    shop_address: '',
    tax_info: '',
    timezone: 'Asia/Karachi',
    logo_url: '',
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
      });
    } catch (e) {
      console.log('No settings found or error:', e.message);
    } finally {
      setLoading(false);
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
      });
      Toast.show({ type: 'success', text1: 'Success', text2: 'Receipt settings saved successfully!' });
    } catch (e) {
      Toast.show({ type: 'error', text1: 'Error', text2: 'Could not save settings: ' + e.message });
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
        style={{ flex: 1 }}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled">

          {/* Title Section */}
          <View style={styles.titleSection}>
            <Text style={[styles.sectionEyebrow, { color: colors.primary }]}>CASHIER & BUSINESS</Text>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Shift & Settings</Text>
            <Text style={[styles.sectionDesc, { color: colors.textSecondary }]}>
              Manage active cashier session and store receipt configuration.
            </Text>
          </View>

          <ThemeSelector />

          {/* Cashier Account Card */}
          <View style={[styles.cashierCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={styles.cashierCardTop}>
              <View style={[styles.cashierAvatar, { backgroundColor: colors.surfaceSubtle }]}>
                <Text style={{ fontSize: 24 }}>👤</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.cashierName, { color: colors.text }]}>{cashier?.name || 'Active Cashier'}</Text>
                <Text style={[styles.cashierUsername, { color: colors.textMuted }]}>@{cashier?.username || 'cashier'}</Text>
              </View>
              <View style={[styles.activeShiftBadge, { backgroundColor: colors.successLight }]}>
                <Text style={[styles.activeShiftText, { color: colors.success }]}>ON SHIFT</Text>
              </View>
            </View>

            <TouchableOpacity
              style={[styles.logoutBtn, { backgroundColor: colors.dangerLight, borderColor: colors.dangerLight }, loggingOut && { opacity: 0.7 }]}
              onPress={handleLogout}
              disabled={loggingOut}>
              {loggingOut ? (
                <ActivityIndicator color={colors.danger} />
              ) : (
                <Text style={[styles.logoutBtnText, { color: colors.danger }]}>🚪 End Shift / Log Out</Text>
              )}
            </TouchableOpacity>
          </View>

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
              <View style={styles.receiptLogoBox}>
                {formData.logo_url ? (
                  <Image
                    source={{ uri: `${(api.defaults.baseURL || '').replace(/\/api\/v1\/?$/, '')}${formData.logo_url}` }}
                    style={{ width: 44, height: 44, borderRadius: 8 }}
                    resizeMode="contain"
                  />
                ) : (
                  <RaftarFlowLogo size={36} showBackground={true} backgroundColor="#0F2942" />
                )}
              </View>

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
            </View>
          </View>

          <View style={{ height: 40 }} />
        </ScrollView>
      </KeyboardAvoidingView>
      <ConfirmationModal
        visible={isLogoutModalVisible}
        title="End Cashier Shift"
        message="Are you sure you want to log out and end your shift?"
        confirmLabel="Log Out"
        variant="destructive"
        isConfirming={loggingOut}
        onCancel={() => setLogoutModalVisible(false)}
        onConfirm={confirmLogout}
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
  cashierAvatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#ECFDF5', alignItems: 'center', justifyContent: 'center' },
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

  receiptLogoBox: { width: 48, height: 48, backgroundColor: '#0F172A', borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  receiptShopName: { fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace', fontSize: 16, fontWeight: '700', color: '#0F172A', marginBottom: 8, textAlign: 'center' },
  receiptText: { fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace', fontSize: 12, color: '#64748B', marginBottom: 4, textAlign: 'center' },

  dashedLine: { width: '100%', borderBottomWidth: 1, borderStyle: 'dashed', borderBottomColor: '#CBD5E1', marginVertical: 20 },

  receiptRow: { flexDirection: 'row', justifyContent: 'space-between', width: '100%', marginBottom: 12 },
  receiptItemName: { fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace', fontSize: 13, color: '#64748B' },
  receiptItemPrice: { fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace', fontSize: 13, color: '#64748B' },

  receiptTotalRow: { flexDirection: 'row', justifyContent: 'space-between', width: '100%', alignItems: 'center' },
  receiptTotalText: { fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace', fontSize: 16, fontWeight: '700', color: '#0F172A' },
  receiptTotalAmount: { fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace', fontSize: 18, fontWeight: '700', color: '#0F172A' },

  receiptFooter: { fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace', fontSize: 11, color: '#0F172A', fontWeight: '600', marginTop: 4 }
});
