// src/components/CashDrawerModal.jsx
import React, { useState, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Platform,
  ScrollView,
  KeyboardAvoidingView,
} from 'react-native';
import Toast from 'react-native-toast-message';
import { cashSessionService } from '../services/api';
import { generateUUID } from '../utils/uuid';
import { useTheme } from '../theme/ThemeContext';
import KeyboardAwareForm from './KeyboardAwareForm';
import ConfirmDialog from './ConfirmDialog';

const formatPKR = (amount) => {
  const num = Number(amount) || 0;
  return `PKR ${num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

export const CashDrawerModal = ({ visible, onClose, onSessionUpdated }) => {
  const { colors } = useTheme();
  const [currentSession, setCurrentSession] = useState(null);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState('status'); // 'status' | 'open' | 'movement' | 'close'
  const [discrepancyConfirmVisible, setDiscrepancyConfirmVisible] = useState(false);
  const [pendingCloseCount, setPendingCloseCount] = useState(null);

  // Form states
  const [openingFloat, setOpeningFloat] = useState('');
  const [movementType, setMovementType] = useState('PAY_IN');
  const [movementAmount, setMovementAmount] = useState('');
  const [movementReason, setMovementReason] = useState('');
  const [closingCount, setClosingCount] = useState('');
  const [notes, setNotes] = useState('');

  // Live calculation values
  const openingFloatNum = Number(currentSession?.opening_float) || 0;
  const cashSalesTotalNum = Number(currentSession?.cash_sales_total) || 0;
  const payInTotalNum = Number(currentSession?.pay_in_total) || 0;
  const payOutTotalNum = Number(currentSession?.pay_out_total) || 0;

  // Expected Drawer Cash formula: Opening Float + Cash Sales + Pay In - Pay Out
  const calculatedExpectedCash = openingFloatNum + cashSalesTotalNum + payInTotalNum - payOutTotalNum;

  const backendExpected =
    currentSession?.expected_drawer_cash !== undefined && currentSession?.expected_drawer_cash !== null
      ? Number(currentSession.expected_drawer_cash)
      : (currentSession?.expected_cash !== undefined && currentSession?.expected_cash !== null
        ? Number(currentSession.expected_cash)
        : null);

  const expectedDrawerCash =
    backendExpected !== null && !isNaN(backendExpected) && backendExpected !== 0
      ? backendExpected
      : calculatedExpectedCash;

  // Live closing variance: Actual Counted Cash - Expected Drawer Cash
  const countedNum = parseFloat(closingCount);
  const hasCount = !isNaN(countedNum) && closingCount.trim() !== '';
  const closingVariance = hasCount ? countedNum - expectedDrawerCash : 0;

  const fetchCurrentSession = async () => {
    try {
      setLoading(true);
      const session = await cashSessionService.getCurrentSession();
      setCurrentSession(session);
      return session;
    } catch (err) {
      console.warn('[CashDrawerModal] fetch error:', err);
      return null;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (visible) {
      fetchCurrentSession().then((session) => {
        if (!session) {
          setActiveTab('open');
        } else {
          setActiveTab('status');
        }
      });
    }
  }, [visible]);

  const handleTabChange = async (tab) => {
    setActiveTab(tab);
    await fetchCurrentSession();
  };

  const handleOpenSession = async () => {
    const floatNum = parseFloat(openingFloat);
    if (isNaN(floatNum) || floatNum < 0) {
      Toast.show({ type: 'error', text1: 'Invalid Float', text2: 'Please enter a valid opening float (e.g. 1000.00).' });
      return;
    }

    try {
      setLoading(true);
      const session = await cashSessionService.openSession(floatNum.toFixed(2), notes.trim() || null);
      Toast.show({ type: 'success', text1: 'Session Opened', text2: `Cash session #${session.id} opened with ${formatPKR(floatNum)}.` });
      setCurrentSession(session);
      setActiveTab('status');
      onSessionUpdated?.(session);
    } catch (err) {
      const msg = err?.response?.data?.detail || err?.message || 'Failed to open cash session';
      Toast.show({ type: 'error', text1: 'Error', text2: msg });
    } finally {
      setLoading(false);
    }
  };

  const handleRecordMovement = async () => {
    const amountNum = parseFloat(movementAmount);
    if (isNaN(amountNum) || amountNum <= 0) {
      Toast.show({ type: 'error', text1: 'Invalid Amount', text2: 'Please enter an amount greater than 0.' });
      return;
    }
    if (!movementReason.trim()) {
      Toast.show({ type: 'error', text1: 'Reason Required', text2: 'Please provide an audit reason for the cash movement.' });
      return;
    }

    try {
      setLoading(true);
      const idempKey = generateUUID();
      await cashSessionService.recordMovement(
        currentSession.id,
        movementType,
        amountNum.toFixed(2),
        movementReason.trim(),
        idempKey
      );
      Toast.show({ type: 'success', text1: 'Success', text2: `Recorded ${movementType} of ${formatPKR(amountNum)}.` });
      setMovementAmount('');
      setMovementReason('');

      // Optimistic update of local session
      if (currentSession) {
        const updated = {
          ...currentSession,
          pay_in_total: movementType === 'PAY_IN' ? (Number(currentSession.pay_in_total) || 0) + amountNum : (Number(currentSession.pay_in_total) || 0),
          pay_out_total: movementType === 'PAY_OUT' ? (Number(currentSession.pay_out_total) || 0) + amountNum : (Number(currentSession.pay_out_total) || 0),
        };
        setCurrentSession(updated);
      }

      // Re-fetch latest from API
      const refreshed = await fetchCurrentSession();
      onSessionUpdated?.(refreshed);
    } catch (err) {
      const msg = err?.response?.data?.detail || err?.message || 'Failed to record movement';
      Toast.show({ type: 'error', text1: 'Error', text2: msg });
    } finally {
      setLoading(false);
    }
  };

  const executeCloseSession = async (countNum) => {
    try {
      setLoading(true);
      const closed = await cashSessionService.closeSession(
        currentSession.id,
        countNum.toFixed(2),
        notes.trim() || null
      );
      const diff = parseFloat(closed.closing_difference ?? closed.discrepancy ?? (countNum - expectedDrawerCash));
      let diffMsg = 'Exact match! Drawer balanced.';
      if (diff > 0.005) {
        diffMsg = `Overage: +${formatPKR(diff)}`;
      } else if (diff < -0.005) {
        diffMsg = `Shortage: -${formatPKR(Math.abs(diff))}`;
      }

      Toast.show({
        type: 'success',
        text1: 'Session Closed',
        text2: `Expected: ${formatPKR(expectedDrawerCash)} | Actual: ${formatPKR(countNum)} (${diffMsg})`,
      });
      setCurrentSession(null);
      setActiveTab('open');
      onSessionUpdated?.(null);
      onClose();
    } catch (err) {
      const msg = err?.response?.data?.detail || err?.message || 'Failed to close session';
      Toast.show({ type: 'error', text1: 'Error', text2: msg });
    } finally {
      setLoading(false);
    }
  };

  const handleCloseSession = async () => {
    const countNum = parseFloat(closingCount);
    if (isNaN(countNum) || countNum < 0) {
      Toast.show({ type: 'error', text1: 'Invalid Count', text2: 'Please enter the actual counted cash in the drawer.' });
      return;
    }
    const diff = Math.abs(countNum - expectedDrawerCash);
    if (diff > 0.01) {
      setPendingCloseCount(countNum);
      setDiscrepancyConfirmVisible(true);
      return;
    }
    await executeCloseSession(countNum);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <View style={styles.overlay}>
          <View style={[styles.modalBox, { backgroundColor: colors.card || '#FFFFFF' }]}>
            <Text style={[styles.title, { color: colors.text || '#0F172A' }]}>
              Cash Drawer Management
            </Text>

            {/* Tab Selector */}
            <View style={styles.tabBar}>
              {currentSession && (
                <TouchableOpacity
                  style={[styles.tab, activeTab === 'status' && styles.activeTab]}
                  onPress={() => handleTabChange('status')}
                >
                  <Text style={[styles.tabText, activeTab === 'status' && styles.activeTabText]}>
                    Status
                  </Text>
                </TouchableOpacity>
              )}
              {!currentSession && (
                <TouchableOpacity
                  style={[styles.tab, activeTab === 'open' && styles.activeTab]}
                  onPress={() => handleTabChange('open')}
                >
                  <Text style={[styles.tabText, activeTab === 'open' && styles.activeTabText]}>
                    Open Session
                  </Text>
                </TouchableOpacity>
              )}
              {currentSession && (
                <TouchableOpacity
                  style={[styles.tab, activeTab === 'movement' && styles.activeTab]}
                  onPress={() => handleTabChange('movement')}
                >
                  <Text style={[styles.tabText, activeTab === 'movement' && styles.activeTabText]}>
                    Pay In / Out
                  </Text>
                </TouchableOpacity>
              )}
              {currentSession && (
                <TouchableOpacity
                  style={[styles.tab, activeTab === 'close' && styles.activeTab]}
                  onPress={() => handleTabChange('close')}
                >
                  <Text style={[styles.tabText, activeTab === 'close' && styles.activeTabText]}>
                    Close Drawer
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingBottom: 40 }}
              testID="cash-drawer-form"
            >
            {loading ? (
              <ActivityIndicator size="large" color="#10A37F" style={{ marginVertical: 32 }} />
            ) : activeTab === 'status' && currentSession ? (
              <View style={styles.statusView}>
                <View style={styles.statRow}>
                  <Text style={styles.statLabel}>Session ID:</Text>
                  <Text style={styles.statValue}>#{currentSession.id}</Text>
                </View>
                <View style={styles.statRow}>
                  <Text style={styles.statLabel}>Opening Float:</Text>
                  <Text style={styles.statValue}>{formatPKR(openingFloatNum)}</Text>
                </View>
                <View style={styles.statRow}>
                  <Text style={styles.statLabel}>Cash Sales Total:</Text>
                  <Text style={[styles.statValue, { color: '#059669' }]}>
                    {formatPKR(cashSalesTotalNum)}
                  </Text>
                </View>
                <View style={styles.statRow}>
                  <Text style={styles.statLabel}>Pay In Total:</Text>
                  <Text style={styles.statValue}>{formatPKR(payInTotalNum)}</Text>
                </View>
                <View style={styles.statRow}>
                  <Text style={styles.statLabel}>Pay Out Total:</Text>
                  <Text style={styles.statValue}>{formatPKR(payOutTotalNum)}</Text>
                </View>
                <View style={[styles.statRow, styles.expectedRow]}>
                  <Text style={styles.expectedLabel}>Expected Drawer Cash:</Text>
                  <Text style={styles.expectedValue}>
                    {formatPKR(expectedDrawerCash)}
                  </Text>
                </View>
              </View>
            ) : activeTab === 'open' ? (
              <View>
                <View style={styles.formGroup}>
                  <Text style={styles.label}>Opening Float Cash (PKR) *</Text>
                  <TextInput
                    style={[styles.input, { borderColor: colors.border || '#CBD5E1', color: colors.text }]}
                    placeholder="e.g. 2000.00"
                    placeholderTextColor="#94A3B8"
                    keyboardType="decimal-pad"
                    value={openingFloat}
                    onChangeText={setOpeningFloat}
                  />
                </View>
                <View style={styles.formGroup}>
                  <Text style={styles.label}>Notes</Text>
                  <TextInput
                    style={[styles.input, { borderColor: colors.border || '#CBD5E1', color: colors.text }]}
                    placeholder="e.g. Morning shift start"
                    placeholderTextColor="#94A3B8"
                    value={notes}
                    onChangeText={setNotes}
                  />
                </View>
                <TouchableOpacity
                  style={[styles.primaryBtn, loading && { opacity: 0.6 }]}
                  onPress={handleOpenSession}
                  disabled={loading}
                >
                  <Text style={styles.primaryBtnText}>Open Cash Drawer</Text>
                </TouchableOpacity>
              </View>
            ) : activeTab === 'movement' ? (
              <View>
                <View style={styles.typeSelector}>
                  <TouchableOpacity
                    style={[styles.typeBtn, movementType === 'PAY_IN' && styles.typeBtnActive]}
                    onPress={() => setMovementType('PAY_IN')}
                  >
                    <Text style={[styles.typeBtnText, movementType === 'PAY_IN' && styles.typeBtnTextActive]}>
                      Pay In (+)
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.typeBtn, movementType === 'PAY_OUT' && styles.typeBtnActiveDanger]}
                    onPress={() => setMovementType('PAY_OUT')}
                  >
                    <Text style={[styles.typeBtnText, movementType === 'PAY_OUT' && styles.typeBtnTextActive]}>
                      Pay Out (-)
                    </Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.formGroup}>
                  <Text style={styles.label}>Amount (PKR) *</Text>
                  <TextInput
                    style={[styles.input, { borderColor: colors.border || '#CBD5E1', color: colors.text }]}
                    placeholder="e.g. 500.00"
                    placeholderTextColor="#94A3B8"
                    keyboardType="decimal-pad"
                    value={movementAmount}
                    onChangeText={setMovementAmount}
                  />
                </View>

                <View style={styles.formGroup}>
                  <Text style={styles.label}>Reason *</Text>
                  <TextInput
                    style={[styles.input, { borderColor: colors.border || '#CBD5E1', color: colors.text }]}
                    placeholder="e.g. Petty cash for tea, Vendor delivery"
                    placeholderTextColor="#94A3B8"
                    value={movementReason}
                    onChangeText={setMovementReason}
                  />
                </View>

                <TouchableOpacity
                  style={[styles.primaryBtn, loading && { opacity: 0.6 }]}
                  onPress={handleRecordMovement}
                  disabled={loading}
                >
                  <Text style={styles.primaryBtnText}>Record Movement</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View>
                <View style={styles.statRow}>
                  <Text style={styles.statLabel}>Expected Cash in Drawer:</Text>
                  <Text style={styles.statValue}>
                    {formatPKR(expectedDrawerCash)}
                  </Text>
                </View>

                <View style={styles.formGroup}>
                  <Text style={styles.label}>Actual Counted Cash (PKR) *</Text>
                  <TextInput
                    style={[styles.input, { borderColor: colors.border || '#CBD5E1', color: colors.text }]}
                    placeholder="e.g. 15450.00"
                    placeholderTextColor="#94A3B8"
                    keyboardType="decimal-pad"
                    value={closingCount}
                    onChangeText={setClosingCount}
                  />
                </View>

                {/* Live Variance Calculation (Green = Balanced, Red = Short, Amber = Overage) */}
                {hasCount && (
                  <View
                    style={[
                      styles.varianceBox,
                      Math.abs(closingVariance) < 0.005
                        ? styles.varianceBalanced
                        : closingVariance < 0
                          ? styles.varianceShort
                          : styles.varianceOver,
                    ]}
                  >
                    <Text style={styles.varianceLabel}>Variance / Difference:</Text>
                    <Text
                      style={[
                        styles.varianceValue,
                        Math.abs(closingVariance) < 0.005
                          ? { color: '#047857' }
                          : closingVariance < 0
                            ? { color: '#DC2626' }
                            : { color: '#D97706' },
                      ]}
                    >
                      {Math.abs(closingVariance) < 0.005
                        ? 'PKR 0.00 (Balanced ✓)'
                        : closingVariance < 0
                          ? `-PKR ${Math.abs(closingVariance).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (Short)`
                          : `+PKR ${closingVariance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (Overage)`}
                    </Text>
                  </View>
                )}

                <View style={styles.formGroup}>
                  <Text style={styles.label}>Closing Notes</Text>
                  <TextInput
                    style={[styles.input, { borderColor: colors.border || '#CBD5E1', color: colors.text }]}
                    placeholder="e.g. End of day balance"
                    placeholderTextColor="#94A3B8"
                    value={notes}
                    onChangeText={setNotes}
                  />
                </View>

                <TouchableOpacity
                  style={[styles.primaryBtn, { backgroundColor: '#DC2626' }, loading && { opacity: 0.6 }]}
                  onPress={handleCloseSession}
                  disabled={loading}
                >
                  <Text style={styles.primaryBtnText}>Reconcile & Close Drawer</Text>
                </TouchableOpacity>
              </View>
            )}
          </ScrollView>

          <TouchableOpacity
            style={[styles.closeBtn, { minHeight: 48, justifyContent: 'center' }]}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close cash drawer"
          >
            <Text style={styles.closeBtnText}>Done</Text>
          </TouchableOpacity>
        </View>
      </View>
    </KeyboardAvoidingView>

      <ConfirmDialog
        visible={discrepancyConfirmVisible}
        title="Reconcile Cash Discrepancy?"
        message={`Expected cash in drawer is ${formatPKR(expectedDrawerCash)}, but you counted ${formatPKR(pendingCloseCount)}.\n\nAre you sure you want to close this drawer session with this discrepancy recorded in audit history?`}
        confirmLabel="Confirm & Close"
        variant="warning"
        isConfirming={loading}
        onCancel={() => {
          setDiscrepancyConfirmVisible(false);
          setPendingCloseCount(null);
        }}
        onConfirm={async () => {
          const count = pendingCloseCount;
          setDiscrepancyConfirmVisible(false);
          if (count !== null) {
            await executeCloseSession(count);
          }
        }}
      />
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalBox: {
    width: '90%',
    maxWidth: 440,
    maxHeight: '85%',
    borderRadius: 20,
    padding: 20,
    elevation: 6,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 12,
  },
  tabBar: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    marginBottom: 16,
  },
  tab: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginRight: 8,
  },
  activeTab: {
    borderBottomWidth: 2,
    borderBottomColor: '#10A37F',
  },
  tabText: {
    fontSize: 14,
    color: '#64748B',
    fontWeight: '600',
  },
  activeTabText: {
    color: '#10A37F',
    fontWeight: '700',
  },
  contentArea: {
    width: '100%',
  },
  statRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  statLabel: {
    fontSize: 13,
    color: '#64748B',
  },
  statValue: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1E293B',
  },
  expectedRow: {
    backgroundColor: '#ECFDF5',
    padding: 10,
    borderRadius: 8,
    marginTop: 10,
  },
  expectedLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: '#065F46',
  },
  expectedValue: {
    fontSize: 15,
    fontWeight: '800',
    color: '#047857',
  },
  varianceBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 10,
    borderRadius: 8,
    marginTop: 6,
    marginBottom: 8,
    borderWidth: 1,
  },
  varianceBalanced: {
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
  },
  varianceShort: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  varianceOver: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  varianceLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  varianceValue: {
    fontSize: 13,
    fontWeight: '800',
  },
  formGroup: {
    marginBottom: 12,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 4,
    color: '#0F172A',
  },
  input: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 14,
  },
  typeSelector: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 12,
  },
  typeBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
  },
  typeBtnActive: {
    backgroundColor: '#10B981',
    borderColor: '#10B981',
  },
  typeBtnActiveDanger: {
    backgroundColor: '#EF4444',
    borderColor: '#EF4444',
  },
  typeBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
  },
  typeBtnTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  primaryBtn: {
    backgroundColor: '#10A37F',
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 12,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  closeBtn: {
    alignItems: 'center',
    paddingVertical: 10,
    marginTop: 12,
  },
  closeBtnText: {
    color: '#64748B',
    fontSize: 14,
    fontWeight: '600',
  },
});
