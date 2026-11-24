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
  Image,
  StatusBar,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../theme/ThemeContext';
import { mapApiError } from '../services/apiError';
import BrandBottomWave from '../components/BrandBottomWave';
import BitnekaFooter from '../components/BitnekaFooter';
import { pickImageFromDevice, formatFileSize } from '../services/imagePickerService';
import { InlineFieldValidation } from '../components/states';

export default function RegistrationScreen() {
  const { register } = useAuth();
  const { colors, isDark } = useTheme();
  const navigation = useNavigation();

  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [shopName, setShopName] = useState('');
  const [selectedImage, setSelectedImage] = useState(null);
  const [imageError, setImageError] = useState('');

  const [nameError, setNameError] = useState('');
  const [usernameError, setUsernameError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [confirmPasswordError, setConfirmPasswordError] = useState('');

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

  const handleSelectImage = async () => {
    try {
      setImageError('');
      const result = await pickImageFromDevice();
      if (!result.didCancel && result.uri) {
        setSelectedImage(result);
      }
    } catch (err) {
      setImageError(err.message || 'Failed to select image from device.');
    }
  };

  const handleRemoveImage = () => {
    setSelectedImage(null);
    setImageError('');
  };

  const validateForm = useCallback(() => {
    let isValid = true;
    const trimmedName = name.trim();
    const trimmedUsername = username.trim();

    if (!trimmedName) {
      setNameError('Full name is required.');
      isValid = false;
    } else {
      setNameError('');
    }

    if (!trimmedUsername) {
      setUsernameError('Username is required.');
      isValid = false;
    } else if (trimmedUsername.includes(' ')) {
      setUsernameError('Username cannot contain spaces.');
      isValid = false;
    } else {
      setUsernameError('');
    }

    if (!password) {
      setPasswordError('Password is required.');
      isValid = false;
    } else if (password.length < 8) {
      setPasswordError('Password must be at least 8 characters.');
      isValid = false;
    } else {
      setPasswordError('');
    }

    if (!confirmPassword) {
      setConfirmPasswordError('Please confirm your password.');
      isValid = false;
    } else if (password !== confirmPassword) {
      setConfirmPasswordError('Passwords do not match.');
      isValid = false;
    } else {
      setConfirmPasswordError('');
    }

    if (!isValid) {
      setErrorMessage('Please fix the errors indicated below.');
    } else {
      setErrorMessage('');
    }
    return isValid;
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
        logoUrl: undefined,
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
          {/* Header: Seamless Logo with zero sticker framing */}
          <View style={styles.brandContainer}>
            <Image
              source={require('../../assets/raftar-flow-logo.png')}
              style={styles.logoImage}
              resizeMode="contain"
              accessibilityLabel="Raftar Flow"
            />
          </View>

          {/* Form Card */}
          <View style={[styles.card, { backgroundColor: isDark ? colors.surface : '#FFFFFF', borderColor: isDark ? colors.border : '#E2E8F0' }]}>
            <Text style={[styles.cardHeader, { color: isDark ? colors.text : '#0F2942' }]}>Create Your Account</Text>
            <Text style={[styles.cardDesc, { color: isDark ? colors.textSecondary : '#64748B' }]}>
              Set up your shop and start selling with fast, secure checkout.
            </Text>

            {/* Your Name (Required) */}
            <Text style={[styles.label, { color: isDark ? colors.text : '#0F2942' }]}>Your Name *</Text>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: isDark ? colors.input : '#F8FAFC',
                  borderColor: nameError ? '#EF4444' : (isDark ? colors.border : '#CBD5E1'),
                  color: isDark ? colors.text : '#0F2942',
                },
              ]}
              placeholder="e.g. Muhammad Bilal"
              placeholderTextColor={isDark ? colors.textMuted : '#94A3B8'}
              autoCapitalize="words"
              value={name}
              onChangeText={(val) => {
                setName(val);
                if (nameError) setNameError('');
              }}
              editable={!submitting}
              accessibilityLabel="Your Name"
            />
            <InlineFieldValidation error={nameError} />

            {/* Username (Required, unique) */}
            <Text style={[styles.label, { color: isDark ? colors.text : '#0F2942' }]}>Username *</Text>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: isDark ? colors.input : '#F8FAFC',
                  borderColor: usernameError ? '#EF4444' : (isDark ? colors.border : '#CBD5E1'),
                  color: isDark ? colors.text : '#0F2942',
                },
              ]}
              placeholder="e.g. bilal_shop"
              placeholderTextColor={isDark ? colors.textMuted : '#94A3B8'}
              autoCapitalize="none"
              autoCorrect={false}
              value={username}
              onChangeText={(val) => {
                setUsername(val);
                if (usernameError) setUsernameError('');
              }}
              editable={!submitting}
              accessibilityLabel="Username"
            />
            <InlineFieldValidation error={usernameError} />

            {/* Password (Required) */}
            <Text style={[styles.label, { color: isDark ? colors.text : '#0F2942' }]}>Password (min 8 characters) *</Text>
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
                value={password}
                onChangeText={(val) => {
                  setPassword(val);
                  if (passwordError) setPasswordError('');
                }}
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
            <InlineFieldValidation error={passwordError} />

            {/* Confirm Password (Required) */}
            <Text style={[styles.label, { color: isDark ? colors.text : '#0F2942' }]}>Confirm Password *</Text>
            <View
              style={[
                styles.passwordInputContainer,
                {
                  backgroundColor: isDark ? colors.input : '#F8FAFC',
                  borderColor: confirmPasswordError ? '#EF4444' : (isDark ? colors.border : '#CBD5E1'),
                },
              ]}
            >
              <TextInput
                style={[styles.passwordInput, { color: isDark ? colors.text : '#0F2942' }]}
                placeholder="••••••••"
                placeholderTextColor={isDark ? colors.textMuted : '#94A3B8'}
                secureTextEntry={!confirmPasswordVisible}
                value={confirmPassword}
                onChangeText={(val) => {
                  setConfirmPassword(val);
                  if (confirmPasswordError) setConfirmPasswordError('');
                }}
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
            <InlineFieldValidation error={confirmPasswordError} />

            {/* Shop Name (Optional) */}
            <Text style={[styles.label, { color: isDark ? colors.text : '#0F2942' }]}>Shop Name (Optional)</Text>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: isDark ? colors.input : '#F8FAFC',
                  borderColor: isDark ? colors.border : '#CBD5E1',
                  color: isDark ? colors.text : '#0F2942',
                },
              ]}
              placeholder="e.g. Bilal General Store"
              placeholderTextColor={isDark ? colors.textMuted : '#94A3B8'}
              value={shopName}
              onChangeText={setShopName}
              editable={!submitting}
              accessibilityLabel="Shop Name"
            />

            {/* Shop Logo (Optional) */}
            <Text style={[styles.label, { color: isDark ? colors.text : '#0F2942' }]}>Shop Logo (Optional)</Text>

            {!selectedImage ? (
              <TouchableOpacity
                style={[
                  styles.imagePickerBtn,
                  {
                    backgroundColor: isDark ? colors.input : '#F8FAFC',
                    borderColor: imageError ? '#EF4444' : (isDark ? colors.border : '#CBD5E1'),
                  },
                ]}
                onPress={handleSelectImage}
                disabled={submitting}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Select Image"
              >
                <Text style={styles.imagePickerBtnIcon}>🖼️</Text>
                <Text style={[styles.imagePickerBtnText, { color: isDark ? colors.text : '#0F2942' }]}>
                  Select Image
                </Text>
              </TouchableOpacity>
            ) : (
              <View
                style={[
                  styles.imagePreviewCard,
                  {
                    backgroundColor: isDark ? colors.input : '#F8FAFC',
                    borderColor: isDark ? colors.border : '#CBD5E1',
                  },
                ]}
              >
                <Image
                  source={{ uri: selectedImage.uri }}
                  style={styles.imagePreviewThumb}
                  resizeMode="cover"
                  accessibilityLabel="Selected Shop Logo"
                />
                <View style={styles.imageDetailsCol}>
                  <Text
                    style={[styles.imageFileName, { color: isDark ? colors.text : '#0F2942' }]}
                    numberOfLines={1}
                  >
                    {selectedImage.fileName || 'Selected Logo'}
                  </Text>
                  <Text style={[styles.imageFileSize, { color: isDark ? colors.textSecondary : '#64748B' }]}>
                    {formatFileSize(selectedImage.fileSize)}
                  </Text>
                  <View style={styles.imageActionRow}>
                    <TouchableOpacity
                      onPress={handleSelectImage}
                      disabled={submitting}
                      accessibilityRole="button"
                      accessibilityLabel="Change Selected Image"
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <Text style={[styles.imageActionText, { color: '#10A37F' }]}>Change</Text>
                    </TouchableOpacity>
                    <Text style={{ color: isDark ? colors.border : '#CBD5E1', marginHorizontal: 8 }}>|</Text>
                    <TouchableOpacity
                      onPress={handleRemoveImage}
                      disabled={submitting}
                      accessibilityRole="button"
                      accessibilityLabel="Remove Selected Image"
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <Text style={[styles.imageActionText, { color: '#EF4444' }]}>Remove</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            )}
            <InlineFieldValidation error={imageError} />
            <Text style={[styles.imageHelperText, { color: isDark ? colors.textMuted : '#94A3B8' }]}>
              Supports JPEG, PNG, or WebP (max 5 MB). Shop branding can also be managed in Settings after sign in.
            </Text>

            {/* Error Banner */}
            {!!errorMessage && (
              <View style={[styles.errorBanner, { backgroundColor: isDark ? '#451A1A' : '#FEF2F2', borderColor: isDark ? '#DC2626' : '#FECACA' }]}>
                <Text style={styles.errorIcon}>⚠️</Text>
                <Text style={[styles.errorText, { color: isDark ? '#FCA5A5' : '#DC2626' }]}>{errorMessage}</Text>
              </View>
            )}

            {/* Success Banner */}
            {!!successMessage && (
              <View style={[styles.successBanner, { backgroundColor: isDark ? '#064E3B' : '#ECFDF5', borderColor: isDark ? '#059669' : '#A7F3D0' }]}>
                <Text style={styles.successIcon}>✓</Text>
                <Text style={[styles.successText, { color: isDark ? '#6EE7B7' : '#059669' }]}>{successMessage}</Text>
              </View>
            )}

            {/* Submit Button */}
            <TouchableOpacity
              style={[
                styles.submitBtn,
                { backgroundColor: colors.primary || '#10A37F' },
                submitting && styles.submitBtnDisabled,
              ]}
              onPress={handleRegister}
              disabled={submitting}
              accessibilityLabel="Create Account"
            >
              {submitting ? (
                <ActivityIndicator color={colors.onPrimary || '#FFFFFF'} />
              ) : (
                <Text style={[styles.submitBtnText, { color: colors.onPrimary || '#FFFFFF' }]}>Create Account →</Text>
              )}
            </TouchableOpacity>

            {/* Link back to Sign In */}
            <TouchableOpacity
              onPress={() => navigation.navigate('Login')}
              style={styles.signInLink}
              disabled={submitting}
              accessibilityLabel="Already have an account? Sign In"
            >
              <Text style={styles.signInLinkText}>
                <Text style={{ color: isDark ? colors.textSecondary : '#0F2942' }}>Already have an account? </Text>
                <Text style={{ color: colors.primary || '#10A37F', fontWeight: '700' }}>Sign In →</Text>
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
    paddingBottom: 64,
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
  imagePickerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    marginBottom: 6,
    gap: 8,
  },
  imagePickerBtnIcon: {
    fontSize: 20,
  },
  imagePickerBtnText: {
    fontSize: 15,
    fontWeight: '700',
  },
  imagePreviewCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 6,
    gap: 12,
  },
  imagePreviewThumb: {
    width: 52,
    height: 52,
    borderRadius: 8,
    backgroundColor: '#E2E8F0',
  },
  imageDetailsCol: {
    flex: 1,
    justifyContent: 'center',
  },
  imageFileName: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 2,
  },
  imageFileSize: {
    fontSize: 11,
    fontWeight: '500',
    marginBottom: 4,
  },
  imageActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  imageActionText: {
    fontSize: 12,
    fontWeight: '700',
  },
  imageHelperText: {
    fontSize: 11,
    fontWeight: '500',
    marginBottom: 16,
    marginTop: 2,
    lineHeight: 15,
  },
});
