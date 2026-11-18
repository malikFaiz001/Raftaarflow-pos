import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { TextInput, TouchableOpacity } from 'react-native';
import { api, authService } from '../src/services/api';
import { storage } from '../src/services/storage';
import * as Keychain from 'react-native-keychain';
import LoginScreen from '../src/screens/LoginScreen';
import { ThemeProvider } from '../src/theme/ThemeContext';
import * as AuthContextModule from '../src/context/AuthContext';

describe('Authentication Flow & Token Storage', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await storage.clearAuth();
  });

  describe('In-Memory Token & Keychain Separation', () => {
    it('sets in-memory token and cashier without persisting to Keychain', async () => {
      storage.setMemoryAuth('mem-token-123', { id: 1, username: 'cashier_1' });

      const token = await storage.getToken();
      expect(token).toBe('mem-token-123');

      const cashier = await storage.getCashier();
      expect(cashier).toEqual({ id: 1, username: 'cashier_1' });

      // Native Keychain setGenericPassword must NOT have been called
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
      // Token must be accessible via storage.getToken for subsequent API calls
      const activeToken = await storage.getToken();
      expect(activeToken).toBe('jwt-session-token-xyz');

      // Native Keychain must NOT be called to persist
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

      // Native Keychain MUST be called to persist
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

  describe('LoginScreen UI & Logic', () => {
    it('does not render "First time setup?" link or button', async () => {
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
      expect(jsonStr).not.toContain('Registration');
    });

    it('normalizes username with toLowerCase() when logging in', async () => {
      const mockLogin = jest.fn().mockResolvedValue({ access_token: 'token' });
      jest.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
        login: mockLogin,
        cashier: null,
        isAuthenticated: false,
        isLoading: false,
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

      // Find username and password inputs
      const textInputs = tree.root.findAllByType(TextInput);
      expect(textInputs.length).toBe(2);

      // Enter mixed-case username with leading/trailing spaces
      await ReactTestRenderer.act(async () => {
        textInputs[0].props.onChangeText('  Cashier_1  ');
        textInputs[1].props.onChangeText('CashierPass123!');
      });

      // Find Start Shift button
      const touchables = tree.root.findAllByType(TouchableOpacity);
      const submitBtn = touchables.find(
        (t: any) =>
          t.props.onPress &&
          t.findAll((node: any) => node.props && node.props.children === 'Start Shift →').length > 0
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
        isAuthenticated: false,
        isLoading: false,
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

      // Find checkbox TouchableOpacity
      const touchables = tree.root.findAllByType(TouchableOpacity);
      const checkbox = touchables.find(
        (t: any) => t.props.accessibilityRole === 'checkbox'
      );
      expect(checkbox).toBeDefined();

      // Toggle rememberMe to true
      await ReactTestRenderer.act(async () => {
        checkbox.props.onPress();
      });

      // Submit
      const submitBtn = touchables.find(
        (t: any) =>
          t.props.onPress &&
          t.findAll((node: any) => node.props && node.props.children === 'Start Shift →').length > 0
      );
      await ReactTestRenderer.act(async () => {
        submitBtn.props.onPress();
      });

      expect(mockLogin).toHaveBeenCalledWith('cashier_1', 'CashierPass123!', true);
    });
  });
});
