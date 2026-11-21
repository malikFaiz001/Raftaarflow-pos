// src/components/states/SyncOfflineState.jsx
import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';

export default function SyncOfflineState({
  isOnline = true,
  pendingCount = 0,
  isSyncing = false,
  onSyncNow = null,
  testID = 'sync-offline-state',
}) {
  const { colors, isDark } = useTheme();

  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: !isOnline
            ? (isDark ? '#422006' : '#FEF3C7')
            : pendingCount > 0
            ? (isDark ? '#1E293B' : '#E0F2FE')
            : (isDark ? '#064E3B' : '#ECFDF5'),
          borderColor: !isOnline
            ? '#F59E0B'
            : pendingCount > 0
            ? colors.primary
            : '#10B981',
        },
      ]}
      testID={testID}
    >
      <View style={styles.left}>
        <Text style={styles.statusDot}>{!isOnline ? '🟠' : pendingCount > 0 ? '🔄' : '🟢'}</Text>
        <View>
          <Text style={[styles.title, { color: colors.text || '#0F172A' }]}>
            {!isOnline
              ? 'Offline Mode'
              : pendingCount > 0
              ? `${pendingCount} item${pendingCount > 1 ? 's' : ''} in outbox`
              : 'All data synchronized'}
          </Text>
          <Text style={[styles.sub, { color: colors.textSecondary || '#64748B' }]}>
            {!isOnline
              ? 'Transactions queued locally'
              : pendingCount > 0
              ? 'Ready to sync to cloud'
              : 'System fully updated'}
          </Text>
        </View>
      </View>

      {pendingCount > 0 && onSyncNow ? (
        <TouchableOpacity
          style={[styles.syncBtn, { backgroundColor: colors.primary || '#0284C7' }]}
          onPress={onSyncNow}
          disabled={isSyncing}
          testID="sync-offline-now-btn"
        >
          {isSyncing ? (
            <ActivityIndicator color="#FFFFFF" size="small" />
          ) : (
            <Text style={styles.syncBtnText}>Sync Now</Text>
          )}
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    marginHorizontal: 16,
    marginVertical: 6,
  },
  left: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  statusDot: {
    fontSize: 16,
  },
  title: {
    fontSize: 13,
    fontWeight: '700',
  },
  sub: {
    fontSize: 11,
    marginTop: 1,
  },
  syncBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  syncBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
});
