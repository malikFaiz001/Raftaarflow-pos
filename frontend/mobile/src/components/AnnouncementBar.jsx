// src/components/AnnouncementBar.jsx
import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useTheme } from '../theme/ThemeContext';

export default function AnnouncementBar({
  message = 'Raftar Flow POS · PKR',
  icon = '',
  dismissible = true,
  onPress,
}) {
  const { colors } = useTheme();
  const [dismissed, setDismissed] = useState(false);

  if (dismissed || !message) {
    return null;
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.surfaceSubtle || '#F1F5F9' }]}>
      <TouchableOpacity
        activeOpacity={onPress ? 0.7 : 1}
        onPress={onPress}
        style={styles.content}
        disabled={!onPress}
      >
        {!!icon && <Text style={styles.icon}>{icon}</Text>}
        <Text
          numberOfLines={1}
          ellipsizeMode="tail"
          style={[styles.text, { color: colors.textSecondary || '#475569' }]}
        >
          {message}
        </Text>
      </TouchableOpacity>
      {dismissible && (
        <TouchableOpacity
          onPress={() => setDismissed(true)}
          style={styles.closeButton}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel="Dismiss announcement"
        >
          <Text style={[styles.closeIcon, { color: colors.textSecondary || '#64748B' }]}>✕</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginTop: 6,
    marginBottom: 4,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(0, 0, 0, 0.05)',
  },
  content: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  icon: {
    fontSize: 13,
    marginRight: 6,
  },
  text: {
    fontSize: 12,
    fontWeight: '500',
    flex: 1,
  },
  closeButton: {
    marginLeft: 8,
    padding: 2,
  },
  closeIcon: {
    fontSize: 11,
    fontWeight: '700',
  },
});
