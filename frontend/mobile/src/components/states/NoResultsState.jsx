// src/components/states/NoResultsState.jsx
import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';

export default function NoResultsState({
  title = 'No results found',
  query = '',
  onClear = null,
  testID = 'no-results-state',
}) {
  const { colors, isDark } = useTheme();

  return (
    <View style={styles.container} testID={testID}>
      <Text style={styles.icon}>🔍</Text>
      <Text style={[styles.title, { color: colors.text || '#0F172A' }]}>
        {title}
      </Text>
      <Text style={[styles.message, { color: colors.textSecondary || '#64748B' }]}>
        {query ? `No items matching "${query}".` : 'Try checking your search spelling or filters.'}
      </Text>
      {onClear ? (
        <TouchableOpacity
          style={[styles.clearBtn, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9', borderColor: colors.border }]}
          onPress={onClear}
          activeOpacity={0.7}
          testID="no-results-clear"
        >
          <Text style={[styles.clearText, { color: colors.primary || '#0284C7' }]}>
            Clear Search
          </Text>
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
  icon: {
    fontSize: 36,
    marginBottom: 12,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 6,
    textAlign: 'center',
  },
  message: {
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 16,
    maxWidth: 280,
  },
  clearBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  clearText: {
    fontSize: 13,
    fontWeight: '700',
  },
});
