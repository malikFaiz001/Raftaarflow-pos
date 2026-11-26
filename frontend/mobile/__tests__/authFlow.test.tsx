import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { TextInput, TouchableOpacity } from 'react-native';
import { api, authService } from '../src/services/api';
import { storage } from '../src/services/storage';
import * as Keychain from 'react-native-keychain';
import LoginScreen from '../src/screens/LoginScreen';
import RegistrationScreen from '../src/screens/RegistrationScreen';
import { ThemeProvider } from '../src/theme/ThemeContext';
import * as AuthContextModule from '../src/context/AuthContext';

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: mockNavigate,
    }),
    useRoute: () => ({
      params: {},
    }),
  };
});

describe('Authentication Flow & Token Storage', () => {
  beforeEach(async () => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockNavigate.mockClear();
    await storage.clearAuth();
  });

  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  describe('In-Memory Token & Keychain Separation', () => {
    it('sets in-memory token and cashier without persisting to Keychain', async () => {
      storage.setMemoryAuth('mem-token-123', { id: 1, username: 'cashier_1', name: 'Cashier 1' });

      const token = await storage.getToken();
      expect(token).toBe('mem-token-123');

      const cashier = await storage.getCashier();
      expect(cashier).toEqual({ id: 1, username: 'cashier_1', name: 'Cashier 1' });

      expect(Keychain.setGenericPassword).not.toHaveBeenCalled();
    });

    it('clears both in-memory token and Keychain on clearAuth', async () => {
      storage.setMemoryAuth('temp-token', { id: 1 });
      await storage.clearAuth();

      const token = await storage.getToken();
      expect(token).toBeNull();
      expect(Keychain.resetGenericPassword).toHaveBeenCalled();
    });
  });

  describe('authService.login Remember Me behavior', () => {
    it('stores token in memory only when rememberMe is false', async () => {
      const mockPost = jest.spyOn(api, 'post').mockResolvedValueOnce({
        data: {
          access_token: 'jwt-session-token-xyz',
          cashier: { id: 1, username: 'cashier_1', name: 'Cashier One' },
        },
      } as any);

      const result = await authService.login('cashier_1', 'CashierPass123!', false);

      expect(result.access_token).toBe('jwt-session-token-xyz');
      const activeToken = await storage.getToken();
      expect(activeToken).toBe('jwt-session-token-xyz');
      expect(Keychain.setGenericPassword).not.toHaveBeenCalled();

      mockPost.mockRestore();
    });

    it('persists token to Keychain when rememberMe is true', async () => {
      const mockPost = jest.spyOn(api, 'post').mockResolvedValueOnce({
        data: {
          access_token: 'jwt-persistent-token-abc',
          cashier: { id: 1, username: 'cashier_1', name: 'Cashier One' },
        },
      } as any);

      const result = await authService.login('cashier_1', 'CashierPass123!', true);

      expect(result.access_token).toBe('jwt-persistent-token-abc');
      const activeToken = await storage.getToken();
      expect(activeToken).toBe('jwt-persistent-token-abc');

      expect(Keychain.setGenericPassword).toHaveBeenCalledWith(
        JSON.stringify({ id: 1, username: 'cashier_1', name: 'Cashier One' }),
        'jwt-persistent-token-abc',
        expect.any(Object)
      );

      mockPost.mockRestore();
    });

    it('attaches Authorization header for protected endpoints using session token', async () => {
      storage.setMemoryAuth('session-only-bearer-token', { id: 1 });

      const requestHandlers = (api.interceptors.request as any).handlers;
      const onFulfilled = requestHandlers[0].fulfilled;

      const protectedReq = await onFulfilled({ url: '/categories', headers: {} });
      expect(protectedReq.headers.Authorization).toBe('Bearer session-only-bearer-token');

      const loginReq = await onFulfilled({ url: '/auth/login', headers: {} });
      expect(loginReq.headers.Authorization).toBeUndefined();
    });
  });

  describe('authService.register Service Call', () => {
    it('calls /auth/register with validated registration payload', async () => {
      const mockPost = jest.spyOn(api, 'post').mockResolvedValueOnce({
        data: {
          id: 5,
          name: 'Hamza Khan',
          username: 'hamza_k',
          is_active: true,
          created_at: new Date().toISOString(),
        },
      } as any);

      const result = await authService.register({
        name: 'Hamza Khan',
        username: 'hamza_k',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        shopName: 'Hamza Store',
        logoUrl: 'https://example.com/logo.png',
      });

      expect(mockPost).toHaveBeenCalledWith('/auth/register', {
        name: 'Hamza Khan',
        username: 'hamza_k',
        password: 'Password123!',
        confirm_password: 'Password123!',
        shop_name: 'Hamza Store',
        logo_url: 'https://example.com/logo.png',
      });
      expect(result.username).toBe('hamza_k');

      mockPost.mockRestore();
    });
  });

  describe('LoginScreen UI & Navigation', () => {
    it('does not render unauthorized "First time setup?" text', async () => {
      let tree: any;
      await ReactTestRenderer.act(async () => {
        tree = ReactTestRenderer.create(
          <ThemeProvider>
            <AuthContextModule.AuthProvider>
              <LoginScreen />
            </AuthContextModule.AuthProvider>
          </ThemeProvider>
        );
      });

      const jsonStr = JSON.stringify(tree.toJSON());
      expect(jsonStr).not.toContain('First time setup');
    });

    it('navigates to Registration when "Register your shop" link is pressed', async () => {
      let tree: any;
      await ReactTestRenderer.act(async () => {
        tree = ReactTestRenderer.create(
          <ThemeProvider>
            <AuthContextModule.AuthProvider>
              <LoginScreen />
            </AuthContextModule.AuthProvider>
          </ThemeProvider>
        );
      });

      const touchables = tree.root.findAllByType(TouchableOpacity);
      const regLink = touchables.find(
        (t: any) => t.props.accessibilityLabel === 'Register your shop' || t.props.accessibilityLabel === 'Create account'
      );
      expect(regLink).toBeDefined();

      await ReactTestRenderer.act(async () => {
        regLink.props.onPress();
      });

      expect(mockNavigate).toHaveBeenCalledWith('Registration');
    });

    it('normalizes username with toLowerCase() when logging in', async () => {
      const mockLogin = jest.fn().mockResolvedValue({ access_token: 'token' });
      jest.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
        login: mockLogin,
        cashier: null,
        shop: null,
        isAuthenticated: false,
        isLoading: false,
        register: jest.fn(),
        registerFirst: jest.fn(),
        logout: jest.fn(),
      });

      let tree: any;
      await ReactTestRenderer.act(async () => {
        tree = ReactTestRenderer.create(
          <ThemeProvider>
            <LoginScreen />
          </ThemeProvider>
        );
      });

      const textInputs = tree.root.findAllByType(TextInput);
      expect(textInputs.length).toBe(2);

      await ReactTestRenderer.act(async () => {
        textInputs[0].props.onChangeText('  Cashier_1  ');
        textInputs[1].props.onChangeText('CashierPass123!');
      });

      const touchables = tree.root.findAllByType(TouchableOpacity);
      const submitBtn = touchables.find(
        (t: any) =>
          t.props.onPress &&
          t.findAll((node: any) => node.props && (node.props.children === 'Sign In' || node.props.children === 'Sign In →' || node.props.children === 'Start Shift →')).length > 0
      );
      expect(submitBtn).toBeDefined();

      await ReactTestRenderer.act(async () => {
        submitBtn.props.onPress();
      });

      expect(mockLogin).toHaveBeenCalledWith('cashier_1', 'CashierPass123!', false);
    });

    it('passes rememberMe flag to login when checked', async () => {
      const mockLogin = jest.fn().mockResolvedValue({ access_token: 'token' });
      jest.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
        login: mockLogin,
        cashier: null,
        shop: null,
        isAuthenticated: false,
        isLoading: false,
        register: jest.fn(),
        registerFirst: jest.fn(),
        logout: jest.fn(),
      });

      let tree: any;
      await ReactTestRenderer.act(async () => {
        tree = ReactTestRenderer.create(
          <ThemeProvider>
            <LoginScreen />
          </ThemeProvider>
        );
      });

      const textInputs = tree.root.findAllByType(TextInput);
      await ReactTestRenderer.act(async () => {
        textInputs[0].props.onChangeText('cashier_1');
        textInputs[1].props.onChangeText('CashierPass123!');
      });

      const touchables = tree.root.findAllByType(TouchableOpacity);
      const checkbox = touchables.find(
        (t: any) => t.props.accessibilityRole === 'checkbox'
      );
      expect(checkbox).toBeDefined();

      await ReactTestRenderer.act(async () => {
        checkbox.props.onPress();
      });

      const submitBtn = touchables.find(
        (t: any) =>
          t.props.onPress &&
          t.findAll((node: any) => node.props && (node.props.children === 'Sign In' || node.props.children === 'Sign In →' || node.props.children === 'Start Shift →')).length > 0
      );
      await ReactTestRenderer.act(async () => {
        submitBtn.props.onPress();
      });

      expect(mockLogin).toHaveBeenCalledWith('cashier_1', 'CashierPass123!', true);
    });
  });

  describe('RegistrationScreen UI & Validation', () => {
    it('renders all required and optional registration fields', async () => {
      let tree: any;
      await ReactTestRenderer.act(async () => {
        tree = ReactTestRenderer.create(
          <ThemeProvider>
            <AuthContextModule.AuthProvider>
              <RegistrationScreen />
            </AuthContextModule.AuthProvider>
          </ThemeProvider>
        );
      });

      const textInputs = tree.root.findAllByType(TextInput);
      // Name, Username, Password, Confirm Password, Shop Name = 5 inputs (Shop Logo is now a native file selection button)
      expect(textInputs.length).toBe(5);

      const touchables = tree.root.findAllByType(TouchableOpacity);
      const selectImageBtn = touchables.find((t: any) => t.props.accessibilityLabel === 'Select Image');
      expect(selectImageBtn).toBeDefined();

      const jsonStr = JSON.stringify(tree.toJSON());
      expect(jsonStr).toContain('Create Your Account');
      expect(jsonStr).toContain('Your Name');
      expect(jsonStr).toContain('Shop Name (Optional)');
      expect(jsonStr).toContain('Select Image');
      // Confirm the informational banner is permanently removed
      expect(jsonStr).not.toContain('Offline-first • Multi-tenant Active');
    });

    it('rejects form when required name or passwords do not match', async () => {
      const mockRegister = jest.fn();
      jest.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
        login: jest.fn(),
        cashier: null,
        shop: null,
        isAuthenticated: false,
        isLoading: false,
        register: mockRegister,
        registerFirst: jest.fn(),
        logout: jest.fn(),
      });

      let tree: any;
      await ReactTestRenderer.act(async () => {
        tree = ReactTestRenderer.create(
          <ThemeProvider>
            <RegistrationScreen />
          </ThemeProvider>
        );
      });

      const textInputs = tree.root.findAllByType(TextInput);
      const touchables = tree.root.findAllByType(TouchableOpacity);
      const submitBtn = touchables.find(
        (t: any) => t.props.accessibilityLabel === 'Create Account'
      );

      // 1. Submit empty form
      await ReactTestRenderer.act(async () => {
        submitBtn.props.onPress();
      });
      expect(mockRegister).not.toHaveBeenCalled();

      // 2. Mismatched passwords
      await ReactTestRenderer.act(async () => {
        textInputs[0].props.onChangeText('Tariq');
        textInputs[1].props.onChangeText('tariq_shop');
        textInputs[2].props.onChangeText('SecretPassword123!');
        textInputs[3].props.onChangeText('WrongPassword456!');
        submitBtn.props.onPress();
      });
      expect(mockRegister).not.toHaveBeenCalled();
    });

    it('submits valid registration data and navigates to Login', async () => {
      const mockRegister = jest.fn().mockResolvedValue({ id: 10, username: 'tariq_shop' });
      jest.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
        login: jest.fn(),
        cashier: null,
        shop: null,
        isAuthenticated: false,
        isLoading: false,
        register: mockRegister,
        registerFirst: jest.fn(),
        logout: jest.fn(),
      });

      let tree: any;
      await ReactTestRenderer.act(async () => {
        tree = ReactTestRenderer.create(
          <ThemeProvider>
            <RegistrationScreen />
          </ThemeProvider>
        );
      });

      const textInputs = tree.root.findAllByType(TextInput);
      await ReactTestRenderer.act(async () => {
        textInputs[0].props.onChangeText('Tariq Khan');
        textInputs[1].props.onChangeText('  Tariq_Shop  ');
        textInputs[2].props.onChangeText('SecretPassword123!');
        textInputs[3].props.onChangeText('SecretPassword123!');
        textInputs[4].props.onChangeText('Tariq General Store');
      });

      const touchables = tree.root.findAllByType(TouchableOpacity);
      const submitBtn = touchables.find(
        (t: any) => t.props.accessibilityLabel === 'Create Account'
      );

      await ReactTestRenderer.act(async () => {
        submitBtn.props.onPress();
      });

      expect(mockRegister).toHaveBeenCalledWith({
        name: 'Tariq Khan',
        username: 'tariq_shop',
        password: 'SecretPassword123!',
        confirmPassword: 'SecretPassword123!',
        shopName: 'Tariq General Store',
        logoUrl: undefined,
      });

      await ReactTestRenderer.act(async () => {
        jest.advanceTimersByTime(1000);
      });

      expect(mockNavigate).toHaveBeenCalledWith('Login', {
        registeredUsername: 'tariq_shop',
        successMessage: 'Account created! Please sign in with your password.',
      });
    });

    it('navigates back to Login when "Already have an account? Sign In" is pressed', async () => {
      let tree: any;
      await ReactTestRenderer.act(async () => {
        tree = ReactTestRenderer.create(
          <ThemeProvider>
            <AuthContextModule.AuthProvider>
              <RegistrationScreen />
            </AuthContextModule.AuthProvider>
          </ThemeProvider>
        );
      });

      const touchables = tree.root.findAllByType(TouchableOpacity);
      const signInLink = touchables.find(
        (t: any) => t.props.accessibilityLabel === 'Already have an account? Sign In'
      );
      expect(signInLink).toBeDefined();

      await ReactTestRenderer.act(async () => {
        signInLink.props.onPress();
      });

      expect(mockNavigate).toHaveBeenCalledWith('Login');
    });
  });
});
