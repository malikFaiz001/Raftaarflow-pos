// src/components/SyncStatusBar.jsx
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { syncWorker } from '../services/syncWorker';
import { offlineDb } from '../services/offlineDb';
import { useTheme } from '../theme/ThemeContext';

export const SyncStatusBar = () => {
  const { colors } = useTheme();
  const [syncState, setSyncState] = useState({
    isOnline: true,
    syncInProgress: false,
    pendingCount: 0,
    failedCount: 0,
    lastError: null,
  });

  useEffect(() => {
    const unsubscribe = syncWorker.subscribe((state) => {
      setSyncState(state);
    });
    return () => unsubscribe();
  }, []);

  const handleSyncPress = () => {
    syncWorker.syncNow();
  };

  const handleRetryFailed = async () => {
    await offlineDb.resetFailedItemsToPending();
    syncWorker.syncNow();
  };

  // If online and zero pending and zero failed, keep it minimal or hidden
  if (syncState.isOnline && syncState.pendingCount === 0 && (!syncState.failedCount || syncState.failedCount === 0) && !syncState.syncInProgress) {
    return null;
  }

  const isOffline = !syncState.isOnline;
  const isSyncing = syncState.syncInProgress;
  const hasFailed = (syncState.failedCount || 0) > 0;

  let bannerBg = colors.card || '#1E293B';
  let bannerTextColor = '#FFFFFF';
  let statusText = '';
  let buttonText = 'Sync Now';
  let onButtonPress = handleSyncPress;

  if (isSyncing) {
    bannerBg = '#2563EB'; // Blue
    statusText = `Syncing ${syncState.pendingCount} pending transaction${syncState.pendingCount === 1 ? '' : 's'}...`;
  } else if (hasFailed) {
    bannerBg = '#B91C1C'; // Red / Needs attention
    statusText = `Sync partial: ${syncState.pendingCount} synced, ${syncState.failedCount} need${syncState.failedCount === 1 ? 's' : ''} attention`;
    buttonText = 'Retry Failed';
    onButtonPress = handleRetryFailed;
  } else if (isOffline) {
    bannerBg = '#D97706'; // Amber / Orange
    statusText = `Offline Mode • Reconnecting with backoff • ${syncState.pendingCount} queued`;
  } else if (syncState.pendingCount > 0) {
    bannerBg = '#4F46E5'; // Indigo
    statusText = `${syncState.pendingCount} transaction${syncState.pendingCount === 1 ? '' : 's'} awaiting sync`;
  }

  return (
    <View style={[styles.container, { backgroundColor: bannerBg }]} testID="sync-status-bar">
      <View style={styles.textRow}>
        {isSyncing && <ActivityIndicator size="small" color="#FFFFFF" style={styles.spinner} />}
        <Text style={[styles.statusText, { color: bannerTextColor }]}>
          {statusText}
        </Text>
      </View>

      {!isSyncing && (syncState.pendingCount > 0 || hasFailed) && (
        <TouchableOpacity
          style={styles.syncButton}
          onPress={onButtonPress}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={buttonText}
          testID="sync-status-bar-action-btn"
        >
          <Text style={styles.syncButtonText}>{buttonText}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 999,
  },
  textRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  spinner: {
    marginRight: 8,
  },
  statusText: {
    fontSize: 13,
    fontWeight: '600',
  },
  syncButton: {
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    marginLeft: 8,
  },
  syncButtonText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
});
