// src/components/states/ErrorState.jsx
import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';

export default function ErrorState({
  title = 'Something went wrong',
  message = 'An unexpected error occurred. Please try again.',
  isOffline = false,
  onRetry = null,
  testID = 'error-state',
}) {
  const { colors, isDark } = useTheme();

  return (
    <View style={styles.container} testID={testID}>
      <View style={[styles.iconCircle, { backgroundColor: isDark ? '#451A1A' : '#FEE2E2' }]}>
        <Text style={styles.icon}>{isOffline ? '📡' : '⚠️'}</Text>
      </View>
      <Text style={[styles.title, { color: colors.text || '#0F172A' }]}>
        {isOffline ? 'Offline Mode Active' : title}
      </Text>
      <Text style={[styles.message, { color: colors.textSecondary || '#64748B' }]}>
        {isOffline
          ? 'Network is currently unavailable. Cached items remain viewable and offline actions will queue.'
          : message}
      </Text>
      {onRetry ? (
        <TouchableOpacity
          style={[styles.retryBtn, { backgroundColor: colors.primary || '#0284C7' }]}
          onPress={onRetry}
          activeOpacity={0.8}
          testID="error-state-retry"
        >
          <Text style={styles.retryText}>Try Again</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 32,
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
    marginBottom: 20,
    maxWidth: 290,
  },
  retryBtn: {
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 12,
  },
  retryText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
});
