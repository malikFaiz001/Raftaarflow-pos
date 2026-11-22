// src/components/states/UnsavedChangesDialog.jsx
import React from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
} from 'react-native';
import { useTheme } from '../../theme/ThemeContext';

export default function UnsavedChangesDialog({
  visible = false,
  title = 'Unsaved Changes',
  message = 'You have unsaved changes. What would you like to do before leaving?',
  onDiscard,
  onKeepEditing,
  onSaveDraft = null,
  testID = 'unsaved-changes-dialog',
}) {
  const { colors, isDark } = useTheme();

  if (!visible) return null;

  return (
    <Modal
      transparent
      animationType="fade"
      visible={visible}
      onRequestClose={onKeepEditing}
      statusBarTranslucent
      testID={testID}
    >
      <View style={styles.backdrop}>
        <View style={[styles.card, { backgroundColor: colors.card || '#FFFFFF' }]}>
          <View style={[styles.iconCircle, { backgroundColor: isDark ? '#422006' : '#FEF3C7' }]}>
            <Text style={styles.icon}>⚠️</Text>
          </View>

          <Text style={[styles.title, { color: colors.text || '#0F172A' }]}>{title}</Text>
          <Text style={[styles.message, { color: colors.textSecondary || '#64748B' }]}>{message}</Text>

          <View style={styles.actions}>
            {onSaveDraft ? (
              <TouchableOpacity
                style={[styles.btn, styles.saveDraftBtn, { backgroundColor: colors.primary || '#0284C7' }]}
                onPress={onSaveDraft}
                activeOpacity={0.8}
                testID="unsaved-save-draft"
              >
                <Text style={styles.saveDraftText}>Save as Draft</Text>
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              style={[styles.btn, styles.keepEditingBtn, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }]}
              onPress={onKeepEditing}
              activeOpacity={0.7}
              testID="unsaved-keep-editing"
            >
              <Text style={[styles.keepEditingText, { color: colors.text || '#0F172A' }]}>Keep Editing</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.btn, styles.discardBtn]}
              onPress={onDiscard}
              activeOpacity={0.7}
              testID="unsaved-discard"
            >
              <Text style={styles.discardText}>Discard Changes</Text>
            </TouchableOpacity>
          </View>
        </View>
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
  iconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  icon: {
    fontSize: 24,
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
  },
  actions: {
    width: '100%',
    gap: 8,
  },
  btn: {
    height: 46,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    width: '100%',
  },
  saveDraftBtn: {},
  saveDraftText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  keepEditingBtn: {},
  keepEditingText: {
    fontSize: 14,
    fontWeight: '600',
  },
  discardBtn: {
    backgroundColor: 'transparent',
  },
  discardText: {
    color: '#DC2626',
    fontSize: 14,
    fontWeight: '600',
  },
});
