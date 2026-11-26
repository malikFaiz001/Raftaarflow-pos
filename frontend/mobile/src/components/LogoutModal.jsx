/**
 * LogoutModal: Custom confirmation modal for ending cashier shift and logging out.
 *
 * Props:
 * - visible: boolean
 * - onConfirm: () => void
 * - onCancel: () => void
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { offlineDb } from '../services/offlineDb';
import AnimatedDoorButton from './AnimatedDoorButton';

/**
 * LogoutModal: Custom confirmation modal for ending cashier shift and logging out.
 *
 * Props:
 * - visible: boolean
 * - onConfirm: () => void
 * - onCancel: () => void
 */
export default function LogoutModal({ visible, onConfirm, onCancel }) {
  const { isDark } = useTheme();
  const animation = useRef(new Animated.Value(0)).current;
  const [pendingCount, setPendingCount] = useState(0);

  useEffect(() => {
    if (visible) {
      const meta = offlineDb.getMetadata();
      setPendingCount(meta?.pendingCount || 0);

      Animated.timing(animation, {
        toValue: 1,
        duration: 200,
        useNativeDriver: true,
      }).start();
    } else {
      animation.setValue(0);
    }
  }, [visible, animation]);

  if (!visible) return null;

  const cardBackground = isDark ? '#112031' : '#FFFFFF';
  const titleColor = isDark ? '#FFFFFF' : '#0F2942';
  const messageColor = isDark ? '#94A3B8' : '#64748B';
  const cancelBg = isDark ? '#1E293B' : '#F1F5F9';
  const cancelTextColor = isDark ? '#E2E8F0' : '#1E293B';

  const hasWarning = pendingCount > 0;

  return (
    <Modal
      transparent
      visible={visible}
      animationType="none"
      onRequestClose={onCancel}
      statusBarTranslucent
    >
      <View style={styles.backdrop}>
        <Animated.View
          style={[
            styles.card,
            {
              backgroundColor: cardBackground,
              opacity: animation,
              transform: [
                {
                  scale: animation.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.92, 1],
                  }),
                },
              ],
            },
          ]}
        >
          {/* Centered Circular Icon Container */}
          <View
            style={[
              styles.iconCircle,
              { backgroundColor: hasWarning ? (isDark ? '#422006' : '#FEF3C7') : (isDark ? '#3D1D20' : '#FEE2E2') },
            ]}
          >
            <Text style={styles.iconText}>{hasWarning ? '⚠️' : '🚪'}</Text>
          </View>

          {/* Title */}
          <Text style={[styles.title, { color: titleColor }]}>Log Out</Text>

          {/* Message */}
          <Text style={[styles.message, { color: messageColor }]}>
            Are you sure you want to log out of your store account?
          </Text>

          {/* Unsynced Outbox Warning */}
          {hasWarning && (
            <View style={[styles.warningBox, { backgroundColor: isDark ? '#2E1D10' : '#FFFBEB', borderColor: isDark ? '#78350F' : '#FDE68A' }]}>
              <Text style={[styles.warningText, { color: isDark ? '#FBBF24' : '#B45309' }]}>
                Notice: {pendingCount} offline transaction{pendingCount > 1 ? 's are' : ' is'} waiting to sync. They remain safely stored on this device.
              </Text>
            </View>
          )}

          {/* Side-by-Side Action Buttons */}
          <View style={styles.buttonRow}>
            <TouchableOpacity
              style={[styles.cancelBtn, { backgroundColor: cancelBg }]}
              onPress={onCancel}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Cancel"
            >
              <Text style={[styles.cancelBtnText, { color: cancelTextColor }]}>Cancel</Text>
            </TouchableOpacity>

            <AnimatedDoorButton
              mode="logout"
              label="Log Out"
              onPress={onConfirm}
              backgroundColor="#EF4444"
              color="#FFFFFF"
              style={styles.logoutBtn}
              textStyle={styles.logoutBtnText}
              accessibilityLabel="Log Out"
              testID="logout-confirm-btn"
            />
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  card: {
    width: '85%',
    maxWidth: 400,
    borderRadius: 24,
    padding: 24,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 16,
    elevation: 10,
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#FEE2E2',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  iconText: {
    fontSize: 28,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    textAlign: 'center',
  },
  message: {
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    marginTop: 8,
    marginBottom: 24,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 12,
    width: '100%',
  },
  warningBox: {
    width: '100%',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 20,
  },
  warningText: {
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
    fontWeight: '600',
  },
  cancelBtn: {
    flex: 1,
    height: 50,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cancelBtnText: {
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'center',
  },
  logoutBtn: {
    flex: 1,
    height: 50,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  logoutBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
    textAlign: 'center',
  },
});
