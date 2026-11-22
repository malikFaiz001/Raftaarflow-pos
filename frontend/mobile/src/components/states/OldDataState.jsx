// src/components/states/OldDataState.jsx
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';

export default function OldDataState({
  timestamp = null,
  testID = 'old-data-state',
}) {
  const { colors, isDark } = useTheme();

  const formattedTime = timestamp
    ? new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : 'Earlier today';

  return (
    <View
      style={[
        styles.badge,
        {
          backgroundColor: isDark ? '#1E293B' : '#F1F5F9',
          borderColor: colors.border || '#E2E8F0',
        },
      ]}
      testID={testID}
    >
      <Text style={styles.icon}>🕒</Text>
      <Text style={[styles.text, { color: colors.textSecondary || '#64748B' }]}>
        Showing offline snapshot · Last updated at {formattedTime}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    alignSelf: 'center',
    marginVertical: 6,
  },
  icon: {
    fontSize: 12,
  },
  text: {
    fontSize: 11,
    fontWeight: '600',
  },
});
