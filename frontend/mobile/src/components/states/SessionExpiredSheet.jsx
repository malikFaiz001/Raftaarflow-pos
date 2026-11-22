// src/components/states/SessionExpiredSheet.jsx
import React, { useState } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { useTheme } from '../../theme/ThemeContext';

export default function SessionExpiredSheet({
  visible = false,
  username = '',
  onLogin,
  onDismiss,
  testID = 'session-expired-sheet',
}) {
  const { colors, isDark } = useTheme();
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  if (!visible) return null;

  const handleSubmit = async () => {
    if (!password) {
      setErrorMsg('Please enter your password.');
      return;
    }
    setErrorMsg('');
    setIsSubmitting(true);
    try {
      await onLogin(username, password);
      setPassword('');
    } catch (err) {
      setErrorMsg(err?.message || 'Login failed. Please verify your password.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      transparent
      animationType="fade"
      visible={visible}
      onRequestClose={onDismiss}
      statusBarTranslucent
      testID={testID}
    >
      <View style={styles.backdrop}>
        <View style={[styles.card, { backgroundColor: colors.card || '#FFFFFF' }]}>
          <View style={[styles.iconCircle, { backgroundColor: isDark ? '#422006' : '#FEF3C7' }]}>
            <Text style={styles.icon}>🔒</Text>
          </View>

          <Text style={[styles.title, { color: colors.text || '#0F172A' }]}>
            Session Expired
          </Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary || '#64748B' }]}>
            Please re-enter your password to continue. Your active cart and draft items are preserved.
          </Text>

          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>Cashier Username</Text>
            <TextInput
              style={[
                styles.input,
                { backgroundColor: isDark ? '#1E293B' : '#F1F5F9', color: colors.text, opacity: 0.7 },
              ]}
              value={username}
              editable={false}
              testID="session-expired-username"
            />
          </View>

          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>Password</Text>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
                  borderColor: errorMsg ? '#DC2626' : colors.border,
                  color: colors.text,
                },
              ]}
              placeholder="Enter password"
              placeholderTextColor={colors.textMuted || '#94A3B8'}
              secureTextEntry
              value={password}
              onChangeText={(t) => {
                setPassword(t);
                if (errorMsg) setErrorMsg('');
              }}
              onSubmitEditing={handleSubmit}
              autoFocus
              testID="session-expired-password"
            />
          </View>

          {errorMsg ? (
            <Text style={styles.errorText} testID="session-expired-error">{errorMsg}</Text>
          ) : null}

          <TouchableOpacity
            style={[styles.loginBtn, { backgroundColor: colors.primary || '#0284C7' }]}
            onPress={handleSubmit}
            disabled={isSubmitting}
            activeOpacity={0.8}
            testID="session-expired-submit"
          >
            {isSubmitting ? (
              <ActivityIndicator color="#FFFFFF" size="small" />
            ) : (
              <Text style={styles.loginBtnText}>Unlock Session</Text>
            )}
          </TouchableOpacity>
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
    maxWidth: 360,
    borderRadius: 24,
    padding: 24,
    elevation: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 16,
  },
  iconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 16,
  },
  icon: {
    fontSize: 24,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
    marginBottom: 20,
  },
  fieldGroup: {
    marginBottom: 14,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
  },
  input: {
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 14,
  },
  errorText: {
    color: '#DC2626',
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 12,
    textAlign: 'center',
  },
  loginBtn: {
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  loginBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
});
