// src/components/ConfirmDialog.jsx
import React, { useEffect, useRef } from 'react';
import {
  ActivityIndicator,
  Animated,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useTheme } from '../theme/ThemeContext';

export default function ConfirmDialog({
  visible = false,
  title = 'Confirm Action',
  message = 'Are you sure you want to proceed?',
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'primary', // 'destructive' | 'warning' | 'success' | 'primary'
  icon = null,
  isConfirming = false,
  onConfirm,
  onCancel,
  testID = 'confirm-dialog',
}) {
  const { colors, isDark } = useTheme();
  const scaleAnim = useRef(new Animated.Value(0.9)).current;
  const opacityAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      Animated.parallel([
        Animated.spring(scaleAnim, {
          toValue: 1,
          tension: 65,
          friction: 7,
          useNativeDriver: true,
        }),
        Animated.timing(opacityAnim, {
          toValue: 1,
          duration: 150,
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      scaleAnim.setValue(0.9);
      opacityAnim.setValue(0);
    }
  }, [visible, scaleAnim, opacityAnim]);

  if (!visible) return null;

  // Icon and badge styling based on dialog variant
  let badgeBg = isDark ? '#1E293B' : '#E0F2FE';
  let badgeTextColor = colors.primary || '#0284C7';
  let confirmBtnBg = colors.primary || '#0284C7';
  let defaultIcon = 'ℹ️';

  if (variant === 'destructive') {
    badgeBg = isDark ? '#451A1A' : '#FEE2E2';
    badgeTextColor = '#DC2626';
    confirmBtnBg = '#DC2626';
    defaultIcon = '🗑️';
  } else if (variant === 'warning') {
    badgeBg = isDark ? '#422006' : '#FEF3C7';
    badgeTextColor = '#D97706';
    confirmBtnBg = '#D97706';
    defaultIcon = '⚠️';
  } else if (variant === 'success') {
    badgeBg = isDark ? '#064E3B' : '#ECFDF5';
    badgeTextColor = '#059669';
    confirmBtnBg = '#059669';
    defaultIcon = '✓';
  }

  const renderedIcon = icon || defaultIcon;

  return (
    <Modal
      animationType="none"
      transparent
      visible={visible}
      onRequestClose={isConfirming ? undefined : onCancel}
      statusBarTranslucent
      testID={testID}
    >
      <View style={styles.backdrop}>
        <Animated.View
          style={[
            styles.card,
            {
              backgroundColor: colors.card || '#FFFFFF',
              opacity: opacityAnim,
              transform: [{ scale: scaleAnim }],
            },
          ]}
        >
          {/* Circular Icon Badge */}
          <View style={[styles.iconBadge, { backgroundColor: badgeBg }]}>
            <Text style={[styles.badgeText, { color: badgeTextColor }]}>
              {renderedIcon}
            </Text>
          </View>

          {/* Title & Message */}
          <Text style={[styles.title, { color: colors.text || '#0F172A' }]}>
            {title}
          </Text>
          <Text style={[styles.message, { color: colors.textSecondary || '#64748B' }]}>
            {message}
          </Text>

          {/* Action Buttons */}
          <View style={styles.actions}>
            <TouchableOpacity
              style={[
                styles.button,
                styles.cancelButton,
                { backgroundColor: isDark ? '#1E293B' : '#F1F5F9' },
              ]}
              onPress={onCancel}
              disabled={isConfirming}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={cancelLabel}
              testID="confirm-dialog-cancel"
            >
              <Text
                style={[
                  styles.cancelLabel,
                  { color: colors.text || '#0F172A' },
                ]}
              >
                {cancelLabel}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.button,
                styles.confirmButton,
                { backgroundColor: confirmBtnBg },
              ]}
              onPress={onConfirm}
              disabled={isConfirming}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={confirmLabel}
              testID="confirm-dialog-confirm"
            >
              {isConfirming ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <Text style={styles.confirmLabel}>{confirmLabel}</Text>
              )}
            </TouchableOpacity>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 340,
    borderRadius: 24,
    padding: 24,
    alignItems: 'center',
    elevation: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 16,
  },
  iconBadge: {
    width: 52,
    height: 52,
    borderRadius: 26,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  badgeText: {
    fontSize: 22,
    fontWeight: '700',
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
    marginBottom: 24,
  },
  actions: {
    flexDirection: 'row',
    gap: 12,
    width: '100%',
  },
  button: {
    flex: 1,
    minHeight: 48,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  cancelButton: {},
  cancelLabel: {
    fontSize: 15,
    fontWeight: '600',
  },
  confirmButton: {},
  confirmLabel: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
});
