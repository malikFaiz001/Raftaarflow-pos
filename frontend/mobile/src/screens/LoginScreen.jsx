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
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../theme/ThemeContext';
import { mapApiError } from '../services/apiError';
import BrandBottomWave from '../components/BrandBottomWave';
import BitnekaFooter from '../components/BitnekaFooter';
import { TooManyAttemptsState, InlineFieldValidation } from '../components/states';

function useSafeInsets() {
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    return useSafeAreaInsets();
  } catch (_) {
    return { top: 0, bottom: 0, left: 0, right: 0 };
  }
}

export default function LoginScreen() {
  const { login } = useAuth();
  const { colors, isDark } = useTheme();
  const navigation = useNavigation();
  const route = useRoute();
  const insets = useSafeInsets();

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
          contentContainerStyle={[
            styles.scrollContent,
            { flexGrow: 1, paddingTop: insets.top + 24, paddingBottom: 190 },
          ]}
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

          {/* Login Card - Locked to High-Contrast Light Surface Colors */}
          <View style={[styles.card, { backgroundColor: '#FFFFFF', borderColor: '#E2E8F0' }]}>
            <Text style={[styles.cardHeader, { color: '#0F2942' }]}>Sign in to your store</Text>
            <Text style={[styles.cardDesc, { color: '#64748B' }]}>
              Sign in to manage your business, inventory, and sales.
            </Text>

            <Text style={[styles.label, { color: '#0F2942' }]}>Username</Text>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: '#F8FAFC',
                  borderColor: usernameError ? '#EF4444' : '#CBD5E1',
                  color: '#0F2942',
                },
              ]}
              placeholder="e.g. bilal_store"
              placeholderTextColor="#94A3B8"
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

            <Text style={[styles.label, { color: '#0F2942' }]}>Password</Text>
            <View
              style={[
                styles.passwordInputContainer,
                {
                  backgroundColor: '#F8FAFC',
                  borderColor: passwordError ? '#EF4444' : '#CBD5E1',
                },
              ]}
            >
              <TextInput
                style={[styles.passwordInput, { color: '#0F2942' }]}
                placeholder="••••••••"
                placeholderTextColor="#94A3B8"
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
                    borderColor: rememberMe ? '#10A37F' : '#CBD5E1',
                    backgroundColor: rememberMe ? '#10A37F' : '#FFFFFF',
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
                <Text style={[styles.rememberMeLabel, { color: '#0F2942' }]}>
                  Remember me
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleForgotPassword}
                style={styles.forgotPasswordContainer}
                accessibilityLabel="Forgot password"
              >
                <Text style={[styles.forgotPasswordText, { color: '#10A37F' }]}>
                  Forgot Password?
                </Text>
              </TouchableOpacity>
            </View>

            {!!infoMessage && (
              <View style={[styles.successBanner, { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' }]}>
                <Text style={styles.successIcon}>✓</Text>
                <Text style={[styles.successText, { color: '#059669' }]}>{infoMessage}</Text>
              </View>
            )}

            {!!errorMessage && (
              <View style={[styles.errorBanner, { backgroundColor: '#FEF2F2', borderColor: '#FECACA' }]}>
                <Text style={styles.errorIcon}>⚠️</Text>
                <Text style={[styles.errorText, { color: '#DC2626' }]}>{errorMessage}</Text>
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
                (submitting || lockoutSeconds > 0) && styles.loginBtnDisabled,
              ]}
              onPress={handleLogin}
              disabled={submitting || lockoutSeconds > 0}
              accessibilityRole="button"
              accessibilityLabel="Sign In"
              testID="login-submit-btn"
              activeOpacity={0.8}
            >
              {submitting ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <Text style={styles.loginBtnText}>Sign In →</Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => navigation.navigate('Registration')}
              style={styles.registerLink}
              disabled={submitting}
              accessibilityLabel="Create account"
            >
              <Text style={styles.registerLinkText}>
                <Text style={{ color: '#0F2942' }}>New to Raftar Flow? </Text>
                <Text style={{ color: '#10A37F', fontWeight: '700' }}>Register your business →</Text>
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
    width: 220,
    height: 80,
    marginBottom: 20,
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
    height: 52,
    borderRadius: 14,
    backgroundColor: '#10A37F',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.15,
        shadowRadius: 4,
      },
      android: {
        elevation: 3,
      },
    }),
  },
  loginBtnDisabled: {
    opacity: 0.6,
  },
  loginBtnText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.2,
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
