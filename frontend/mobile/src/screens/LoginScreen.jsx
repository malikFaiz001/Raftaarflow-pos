// src/screens/LoginScreen.jsx
import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Image,
  StatusBar,
} from 'react-native';
import Toast from 'react-native-toast-message';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../theme/ThemeContext';
import { mapApiError } from '../services/apiError';
import BrandBottomWave from '../components/BrandBottomWave';
import BitnekaFooter from '../components/BitnekaFooter';
import { TooManyAttemptsState, InlineFieldValidation } from '../components/states';

export default function LoginScreen() {
  const { login } = useAuth();
  const { colors, isDark } = useTheme();
  const navigation = useNavigation();
  const route = useRoute();

  const [username, setUsername] = useState(route.params?.registeredUsername || '');
  const [password, setPassword] = useState('');
  const [usernameError, setUsernameError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [lockoutSeconds, setLockoutSeconds] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [infoMessage, setInfoMessage] = useState(route.params?.successMessage || '');

  React.useEffect(() => {
    if (route.params?.registeredUsername) {
      setUsername(route.params.registeredUsername);
    }
    if (route.params?.successMessage) {
      setInfoMessage(route.params.successMessage);
    }
  }, [route.params?.registeredUsername, route.params?.successMessage]);

  const togglePasswordVisibility = () => setPasswordVisible((visible) => !visible);

  const handleLogin = async () => {
    let hasError = false;
    const trimmedUsername = username.trim().toLowerCase();
    if (!trimmedUsername) {
      setUsernameError('Username is required.');
      hasError = true;
    } else {
      setUsernameError('');
    }

    if (!password) {
      setPasswordError('Password is required.');
      hasError = true;
    } else {
      setPasswordError('');
    }

    if (hasError) {
      setErrorMessage('Please enter both your username and password.');
      return;
    }

    setSubmitting(true);
    setErrorMessage('');
    try {
      await login(trimmedUsername, password, rememberMe);
    } catch (err) {
      const { userMessage, status, retryAfterSeconds } = mapApiError(err);
      if (status === 429 || (retryAfterSeconds && retryAfterSeconds > 0)) {
        setLockoutSeconds(retryAfterSeconds || 900);
      }
      setErrorMessage(userMessage);
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = () => {
    Toast.show({
      type: 'info',
      text1: 'Forgot Password',
      text2: 'Please contact your system administrator to reset your credentials.',
    });
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: isDark ? colors.background : '#FFFFFF' }]}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />

      {/* Two-Tone Sweeping Wave with Global Bitneka Attribution (Rendered FIRST behind form) */}
      <BrandBottomWave
        height={190}
        pointerEvents="none"
        containerStyle={styles.waveBehind}
      >
        <BitnekaFooter variant="onDark" />
      </BrandBottomWave>

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={[styles.keyboardView, { zIndex: 1, elevation: 1 }]}
      >
        <ScrollView
          contentContainerStyle={[styles.scrollContent, { flexGrow: 1, paddingBottom: 190 }]}
          keyboardShouldPersistTaps="handled"
        >
          {/* Brand Header: Seamless Logo with zero sticker framing */}
          <View style={styles.brandContainer}>
            <Image
              source={require('../../assets/raftar-flow-logo.png')}
              style={styles.logoImage}
              resizeMode="contain"
              accessibilityLabel="Raftar Flow"
            />
          </View>

          {/* Login Card */}
          <View style={[styles.card, { backgroundColor: isDark ? colors.surface : '#FFFFFF', borderColor: isDark ? colors.border : '#E2E8F0' }]}>
            <Text style={[styles.cardHeader, { color: isDark ? colors.text : '#0F2942' }]}>Sign in to your shift</Text>
            <Text style={[styles.cardDesc, { color: isDark ? colors.textSecondary : '#64748B' }]}>
              Enter your individual cashier credentials to begin transactions.
            </Text>

            <Text style={[styles.label, { color: isDark ? colors.text : '#0F2942' }]}>Username</Text>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: isDark ? colors.input : '#F8FAFC',
                  borderColor: usernameError ? '#EF4444' : (isDark ? colors.border : '#CBD5E1'),
                  color: isDark ? colors.text : '#0F2942',
                },
              ]}
              placeholder="e.g. cashier_alice"
              placeholderTextColor={isDark ? colors.textMuted : '#94A3B8'}
              autoCapitalize="none"
              autoCorrect={false}
              value={username}
              onChangeText={(val) => {
                setUsername(val);
                if (usernameError) setUsernameError('');
              }}
              editable={!submitting && lockoutSeconds === 0}
            />
            <InlineFieldValidation error={usernameError} />

            <Text style={[styles.label, { color: isDark ? colors.text : '#0F2942' }]}>Password</Text>
            <View
              style={[
                styles.passwordInputContainer,
                {
                  backgroundColor: isDark ? colors.input : '#F8FAFC',
                  borderColor: passwordError ? '#EF4444' : (isDark ? colors.border : '#CBD5E1'),
                },
              ]}
            >
              <TextInput
                style={[styles.passwordInput, { color: isDark ? colors.text : '#0F2942' }]}
                placeholder="••••••••"
                placeholderTextColor={isDark ? colors.textMuted : '#94A3B8'}
                secureTextEntry={!passwordVisible}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="password"
                textContentType="password"
                value={password}
                onChangeText={(val) => {
                  setPassword(val);
                  if (passwordError) setPasswordError('');
                }}
                editable={!submitting && lockoutSeconds === 0}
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
            <InlineFieldValidation error={passwordError} />
            {/* Remember Me row */}
            <View style={styles.rememberMeRow}>
              <TouchableOpacity
                onPress={() => setRememberMe((prev) => !prev)}
                style={[
                  styles.rememberMeCheckbox,
                  {
                    borderColor: rememberMe ? (colors.primary || '#10A37F') : (isDark ? colors.border : '#CBD5E1'),
                    backgroundColor: rememberMe ? (colors.primary || '#10A37F') : (isDark ? colors.surface : '#FFFFFF'),
                  },
                ]}
                accessibilityLabel={rememberMe ? 'Remember me checked' : 'Remember me unchecked'}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: rememberMe }}
              >
                {rememberMe && <Text style={{ color: '#FFFFFF', fontSize: 14 }}>✓</Text>}
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setRememberMe((prev) => !prev)}
                style={styles.rememberMeLabelContainer}
              >
                <Text style={[styles.rememberMeLabel, { color: isDark ? colors.text : '#0F2942' }]}>
                  Remember me
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleForgotPassword}
                style={styles.forgotPasswordContainer}
                accessibilityLabel="Forgot password"
              >
                <Text style={[styles.forgotPasswordText, { color: colors.primary || '#10A37F' }]}>
                  Forgot Password?
                </Text>
              </TouchableOpacity>
            </View>

            {!!infoMessage && (
              <View style={[styles.successBanner, { backgroundColor: isDark ? '#064E3B' : '#ECFDF5', borderColor: isDark ? '#059669' : '#A7F3D0' }]}>
                <Text style={styles.successIcon}>✓</Text>
                <Text style={[styles.successText, { color: isDark ? '#6EE7B7' : '#059669' }]}>{infoMessage}</Text>
              </View>
            )}

            {!!errorMessage && (
              <View style={[styles.errorBanner, { backgroundColor: isDark ? '#451A1A' : '#FEF2F2', borderColor: isDark ? '#DC2626' : '#FECACA' }]}>
                <Text style={styles.errorIcon}>⚠️</Text>
                <Text style={[styles.errorText, { color: isDark ? '#FCA5A5' : '#DC2626' }]}>{errorMessage}</Text>
              </View>
            )}

            {lockoutSeconds > 0 ? (
              <TooManyAttemptsState
                secondsRemaining={lockoutSeconds}
                onCooldownFinish={() => setLockoutSeconds(0)}
              />
            ) : null}

            <TouchableOpacity
              style={[
                styles.loginBtn,
                { backgroundColor: colors.primary || '#10A37F' },
                (submitting || lockoutSeconds > 0) && styles.loginBtnDisabled,
              ]}
              onPress={handleLogin}
              disabled={submitting || lockoutSeconds > 0}
            >
              {submitting ? (
                <ActivityIndicator color={colors.onPrimary || '#FFFFFF'} />
              ) : (
                <Text style={[styles.loginBtnText, { color: colors.onPrimary || '#FFFFFF' }]}>Start Shift →</Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => navigation.navigate('Registration')}
              style={styles.registerLink}
              disabled={submitting}
              accessibilityLabel="Create account"
            >
              <Text style={styles.registerLinkText}>
                <Text style={{ color: isDark ? colors.textSecondary : '#0F2942' }}>New cashier? </Text>
                <Text style={{ color: colors.primary || '#10A37F', fontWeight: '700' }}>Create your account →</Text>
              </Text>
            </TouchableOpacity>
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
  waveBehind: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    zIndex: 0,
    elevation: 0,
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    padding: 24,
    paddingBottom: 48,
  },
  brandContainer: {
    alignItems: 'center',
    marginBottom: 20,
    marginTop: 8,
  },
  logoImage: {
    width: 210,
    height: 75,
    alignSelf: 'center',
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
    elevation: 4,
  },
  cardHeader: {
    fontSize: 20,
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
    flex: 1,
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
  loginBtn: {
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 8,
  },
  loginBtnDisabled: {
    opacity: 0.7,
  },
  loginBtnText: {
    fontSize: 16,
    fontWeight: '700',
  },
  registerLink: {
    alignItems: 'center',
    marginTop: 16,
    paddingVertical: 8,
  },
  registerLinkText: {
    fontSize: 14,
    fontWeight: '600',
  },
  footer: {
    alignItems: 'center',
    marginTop: 32,
  },
  footerText: {
    fontSize: 12,
    fontWeight: '500',
  },
  rememberMeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
    paddingHorizontal: 4,
  },
  rememberMeCheckbox: {
    width: 20,
    height: 20,
    borderWidth: 2,
    borderRadius: 4,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
  },
  rememberMeLabelContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  rememberMeLabel: {
    fontSize: 14,
    fontWeight: '600',
  },
  forgotPasswordContainer: {
    paddingVertical: 8,
    paddingHorizontal: 4,
  },
  forgotPasswordText: {
    fontSize: 14,
    fontWeight: '600',
  },
});
