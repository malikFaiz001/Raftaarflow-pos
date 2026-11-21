// src/components/states/SavingState.jsx
import React from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';

export default function SavingState({
  message = 'Saving changes...',
  fullscreen = false,
  testID = 'saving-state',
}) {
  const { colors } = useTheme();

  const content = (
    <View style={styles.content} testID={testID}>
      <ActivityIndicator size="large" color={colors.primary || '#0284C7'} />
      <Text style={[styles.text, { color: colors.text || '#0F172A' }]}>{message}</Text>
    </View>
  );

  if (fullscreen) {
    return (
      <View style={styles.overlay}>
        <View style={[styles.card, { backgroundColor: colors.card || '#FFFFFF' }]}>
          {content}
        </View>
      </View>
    );
  }

  return content;
}

const styles = StyleSheet.create({
  content: {
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    fontSize: 14,
    fontWeight: '600',
    marginTop: 12,
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 9999,
  },
  card: {
    borderRadius: 20,
    padding: 12,
    minWidth: 160,
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
  },
});
