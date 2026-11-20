// src/screens/RegistrationScreen.jsx
import React, { useCallback, useState } from 'react';
import {
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  ScrollView,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../theme/ThemeContext';
import { mapApiError } from '../services/apiError';
import RaftarFlowLogo from '../components/RaftarFlowLogo';

export default function RegistrationScreen() {
  const { register } = useAuth();
  const { colors } = useTheme();
  const navigation = useNavigation();

  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [shopName, setShopName] = useState('');
  const [logoUrl, setLogoUrl] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirmPasswordVisible, setConfirmPasswordVisible] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const timerRef = React.useRef(null);

  React.useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const togglePasswordVisibility = () => setPasswordVisible((visible) => !visible);
  const toggleConfirmPasswordVisibility = () =>
    setConfirmPasswordVisible((visible) => !visible);

  const validateForm = useCallback(() => {
    const trimmedName = name.trim();
    const trimmedUsername = username.trim();

    if (!trimmedName) {
      setErrorMessage('Please enter your full name.');
      return false;
    }
    if (!trimmedUsername) {
      setErrorMessage('Please enter a username.');
      return false;
    }
    if (trimmedUsername.includes(' ')) {
      setErrorMessage('Username cannot contain spaces.');
      return false;
    }
    if (!password) {
      setErrorMessage('Please enter a password.');
      return false;
    }
    if (password.length < 8) {
      setErrorMessage('Password must be at least 8 characters.');
      return false;
    }
    if (!confirmPassword) {
      setErrorMessage('Please confirm your password.');
      return false;
    }
    if (password !== confirmPassword) {
      setErrorMessage('Passwords do not match.');
      return false;
    }
    setErrorMessage('');
    return true;
  }, [name, username, password, confirmPassword]);

  const handleRegister = async () => {
    if (!validateForm()) return;

    setSubmitting(true);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      await register({
        name: name.trim(),
        username: username.trim().toLowerCase(),
        password,
        confirmPassword,
        shopName: shopName.trim() || undefined,
        logoUrl: logoUrl.trim() || undefined,
      });

      setSuccessMessage('Account created successfully! Redirecting to sign in...');
      timerRef.current = setTimeout(() => {
        navigation.navigate('Login', {
          registeredUsername: username.trim().toLowerCase(),
          successMessage: 'Account created! Please sign in with your password.',
        });
      }, 1000);
    } catch (err) {
      const { userMessage } = mapApiError(err);
      setErrorMessage(userMessage);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.keyboardView}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {/* Header */}
          <View style={styles.brandContainer}>
            <View style={styles.logoBadgeContainer}>
              <RaftarFlowLogo size={72} variant="icon" showBackground={false} />
            </View>
            <Text style={[styles.brandTitle, { color: colors.text }]}>Raftar Flow</Text>
            <Text style={[styles.brandSubtitle, { color: colors.primary }]}>CREATE YOUR ACCOUNT</Text>
          </View>

          {/* Form Card */}
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[styles.cardHeader, { color: colors.text }]}>Create Your Account</Text>
            <Text style={[styles.cardDesc, { color: colors.textSecondary }]}>
              Set up your shop and start selling with fast, secure checkout.
            </Text>

            {/* Your Name (Required) */}
            <Text style={[styles.label, { color: colors.text }]}>Your Name *</Text>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: colors.input,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
              placeholder="e.g. Muhammad Bilal"
              placeholderTextColor={colors.textSecondary}
              autoCapitalize="words"
              value={name}
              onChangeText={setName}
              editable={!submitting}
              accessibilityLabel="Your Name"
            />

            {/* Username (Required, unique) */}
            <Text style={[styles.label, { color: colors.text }]}>Username *</Text>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: colors.input,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
              placeholder="e.g. bilal_shop"
              placeholderTextColor={colors.textSecondary}
              autoCapitalize="none"
              autoCorrect={false}
              value={username}
              onChangeText={setUsername}
              editable={!submitting}
              accessibilityLabel="Username"
            />

            {/* Password (Required) */}
            <Text style={[styles.label, { color: colors.text }]}>Password (min 8 characters) *</Text>
            <View
              style={[
                styles.passwordInputContainer,
                { backgroundColor: colors.input, borderColor: colors.border },
              ]}
            >
              <TextInput
                style={[styles.passwordInput, { color: colors.text }]}
                placeholder="••••••••"
                placeholderTextColor={colors.textSecondary}
                secureTextEntry={!passwordVisible}
                value={password}
                onChangeText={setPassword}
                editable={!submitting}
                accessibilityLabel="Password"
              />
              <TouchableOpacity
                onPress={togglePasswordVisibility}
                style={styles.passwordToggle}
                accessibilityLabel={passwordVisible ? 'Hide password' : 'Show password'}
                accessibilityRole="button"
                accessibilityState={{ expanded: passwordVisible }}
                hitSlop={8}
                disabled={submitting}
              >
                <Text style={styles.passwordToggleText}>{passwordVisible ? '🙈' : '👁'}</Text>
              </TouchableOpacity>
            </View>

            {/* Confirm Password (Required) */}
            <Text style={[styles.label, { color: colors.text }]}>Confirm Password *</Text>
            <View
              style={[
                styles.passwordInputContainer,
                { backgroundColor: colors.input, borderColor: colors.border },
              ]}
            >
              <TextInput
                style={[styles.passwordInput, { color: colors.text }]}
                placeholder="••••••••"
                placeholderTextColor={colors.textSecondary}
                secureTextEntry={!confirmPasswordVisible}
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                editable={!submitting}
                accessibilityLabel="Confirm password"
              />
              <TouchableOpacity
                onPress={toggleConfirmPasswordVisibility}
                style={styles.passwordToggle}
                accessibilityLabel={confirmPasswordVisible ? 'Hide password' : 'Show password'}
                accessibilityRole="button"
                accessibilityState={{ expanded: confirmPasswordVisible }}
                hitSlop={8}
                disabled={submitting}
              >
                <Text style={styles.passwordToggleText}>{confirmPasswordVisible ? '🙈' : '👁'}</Text>
              </TouchableOpacity>
            </View>

            {/* Shop Name (Optional) */}
            <Text style={[styles.label, { color: colors.text }]}>Shop Name (Optional)</Text>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: colors.input,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
              placeholder="e.g. Bilal General Store"
              placeholderTextColor={colors.textSecondary}
              value={shopName}
              onChangeText={setShopName}
              editable={!submitting}
              accessibilityLabel="Shop Name"
            />

            {/* Shop Logo URL (Optional) */}
            <Text style={[styles.label, { color: colors.text }]}>Shop Logo URL / Image Link (Optional)</Text>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: colors.input,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
              placeholder="e.g. https://example.com/logo.png"
              placeholderTextColor={colors.textSecondary}
              autoCapitalize="none"
              value={logoUrl}
              onChangeText={setLogoUrl}
              editable={!submitting}
              accessibilityLabel="Shop Logo"
            />

            {/* Error Banner */}
            {!!errorMessage && (
              <View style={[styles.errorBanner, { backgroundColor: '#FEF2F2', borderColor: '#FECACA' }]}>
                <Text style={styles.errorIcon}>⚠️</Text>
                <Text style={styles.errorText}>{errorMessage}</Text>
              </View>
            )}

            {/* Success Banner */}
            {!!successMessage && (
              <View style={[styles.successBanner, { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' }]}>
                <Text style={styles.successIcon}>✓</Text>
                <Text style={styles.successText}>{successMessage}</Text>
              </View>
            )}

            {/* Submit Button */}
            <TouchableOpacity
              style={[
                styles.submitBtn,
                { backgroundColor: colors.primary },
                submitting && styles.submitBtnDisabled,
              ]}
              onPress={handleRegister}
              disabled={submitting}
              accessibilityLabel="Create Account"
            >
              {submitting ? (
                <ActivityIndicator color={colors.onPrimary} />
              ) : (
                <Text style={[styles.submitBtnText, { color: colors.onPrimary }]}>Create Account →</Text>
              )}
            </TouchableOpacity>

            {/* Link back to Sign In */}
            <TouchableOpacity
              onPress={() => navigation.navigate('Login')}
              style={styles.signInLink}
              disabled={submitting}
              accessibilityLabel="Already have an account? Sign In"
            >
              <Text style={[styles.signInLinkText, { color: colors.primary }]}>
                Already have an account? Sign In
              </Text>
            </TouchableOpacity>
          </View>

          {/* Footer Info */}
          <View style={styles.footer}>
            <Text style={[styles.footerText, { color: colors.textSecondary }]}>
              Raftaar Flow POS • Simple retail for Pakistani shops
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 24,
  },
  brandContainer: {
    alignItems: 'center',
    marginBottom: 24,
  },
  logoBadgeContainer: {
    marginBottom: 10,
  },
  brandTitle: {
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  brandSubtitle: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.5,
    marginTop: 4,
  },
  card: {
    borderRadius: 20,
    padding: 24,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
  },
  cardHeader: {
    fontSize: 22,
    fontWeight: '800',
    marginBottom: 6,
  },
  cardDesc: {
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 20,
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 8,
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 15,
    marginBottom: 16,
    backgroundColor: '#FFFFFF',
    borderColor: '#E2E8F0',
  },
  passwordInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    marginBottom: 16,
  },
  passwordInput: {
    flex: 1,
    paddingLeft: 16,
    paddingVertical: 14,
    fontSize: 15,
  },
  passwordToggle: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    justifyContent: 'center',
  },
  passwordToggleText: {
    fontSize: 18,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 14,
    gap: 8,
  },
  errorIcon: {
    fontSize: 16,
  },
  errorText: {
    color: '#DC2626',
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  successBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 14,
    gap: 8,
  },
  successIcon: {
    color: '#059669',
    fontSize: 16,
    fontWeight: '700',
  },
  successText: {
    color: '#059669',
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  submitBtn: {
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 8,
  },
  submitBtnDisabled: {
    opacity: 0.7,
  },
  submitBtnText: {
    fontSize: 16,
    fontWeight: '700',
  },
  signInLink: {
    alignItems: 'center',
    marginTop: 16,
    paddingVertical: 8,
  },
  signInLinkText: {
    fontSize: 14,
    fontWeight: '600',
  },
  footer: {
    alignItems: 'center',
    marginTop: 28,
  },
  footerText: {
    fontSize: 12,
    fontWeight: '500',
  },
});
