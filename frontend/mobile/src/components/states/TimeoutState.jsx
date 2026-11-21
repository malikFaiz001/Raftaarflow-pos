// src/components/states/TimeoutState.jsx
import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';

export default function TimeoutState({
  idempotencyKey = null,
  isChecking = false,
  onCheckStatus,
  onKeepWaiting,
  testID = 'timeout-state',
}) {
  const { colors, isDark } = useTheme();

  return (
    <View style={styles.container} testID={testID}>
      <View style={[styles.iconCircle, { backgroundColor: isDark ? '#422006' : '#FEF3C7' }]}>
        <Text style={styles.icon}>⏱️</Text>
      </View>
      <Text style={[styles.title, { color: colors.text || '#0F172A' }]}>
        Request Timed Out
      </Text>
      <Text style={[styles.message, { color: colors.textSecondary || '#64748B' }]}>
        The server took longer than expected to respond. To prevent duplicate charges, we will check the sale status using your transaction key.
      </Text>
      {idempotencyKey ? (
        <View style={[styles.keyBadge, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }]}>
          <Text style={[styles.keyText, { color: colors.textMuted || '#94A3B8' }]}>
            Key: {idempotencyKey.slice(0, 8)}...{idempotencyKey.slice(-6)}
          </Text>
        </View>
      ) : null}

      <View style={styles.actions}>
        <TouchableOpacity
          style={[styles.btn, { backgroundColor: colors.primary || '#0284C7' }]}
          onPress={onCheckStatus}
          disabled={isChecking}
          activeOpacity={0.8}
          testID="timeout-check-status-btn"
        >
          {isChecking ? (
            <ActivityIndicator color="#FFFFFF" size="small" />
          ) : (
            <Text style={styles.btnText}>Check Sale Status</Text>
          )}
        </TouchableOpacity>

        {onKeepWaiting ? (
          <TouchableOpacity
            style={[styles.secondaryBtn, { borderColor: colors.border }]}
            onPress={onKeepWaiting}
            disabled={isChecking}
            testID="timeout-wait-btn"
          >
            <Text style={[styles.secondaryBtnText, { color: colors.text }]}>
              Wait in Outbox
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  icon: {
    fontSize: 28,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 8,
  },
  message: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginBottom: 16,
    maxWidth: 300,
  },
  keyBadge: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 8,
    marginBottom: 20,
  },
  keyText: {
    fontSize: 12,
    fontFamily: 'monospace',
  },
  actions: {
    width: '100%',
    gap: 10,
  },
  btn: {
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  btnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  secondaryBtn: {
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
});
