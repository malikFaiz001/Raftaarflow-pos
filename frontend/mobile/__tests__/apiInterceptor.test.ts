import { api, formatMoney } from '../src/services/api';
import { storage } from '../src/services/storage';

describe('API Services & Interceptors', () => {
  describe('formatMoney utility', () => {
    it('formats number into currency with commas and Rs prefix', () => {
      expect(formatMoney(1200)).toBe('Rs. 1,200');
      expect(formatMoney(0)).toBe('Rs. 0');
      expect(formatMoney(1234567)).toBe('Rs. 12,34,567');
      expect(formatMoney(null)).toBe('Rs. 0');
    });
  });

  describe('Request Interceptor authorization behavior', () => {
    it('excludes Authorization header on /auth/login requests even if token exists', async () => {
      jest.spyOn(storage, 'getToken').mockResolvedValue('test-mock-token-xyz');

      // Find the request interceptor handler
      const requestHandlers = (api.interceptors.request as any).handlers;
      expect(requestHandlers.length).toBeGreaterThan(0);

      const onFulfilled = requestHandlers[0].fulfilled;

      // 1. For /auth/login
      const loginConfig = { url: '/auth/login', headers: {} };
      const modifiedLoginConfig = await onFulfilled(loginConfig);
      expect(modifiedLoginConfig.headers.Authorization).toBeUndefined();

      // 2. For protected endpoint
      const protectedConfig = { url: '/products', headers: {} };
      const modifiedProtectedConfig = await onFulfilled(protectedConfig);
      expect(modifiedProtectedConfig.headers.Authorization).toBe(
        'Bearer test-mock-token-xyz'
      );

      jest.restoreAllMocks();
    });
  });

  describe('Response Interceptor error formatting', () => {
    it('formats FastAPI validation error array into multi-line message', async () => {
      const responseHandlers = (api.interceptors.response as any).handlers;
      const onRejected = responseHandlers[0].rejected;

      const mockFastApiError = {
        config: { url: '/products' },
        response: {
          status: 422,
          data: {
            detail: [
              { loc: ['body', 'price'], msg: 'ensure this value is greater than 0' },
              { loc: ['body', 'name'], msg: 'field required' },
            ],
          },
        },
      };

      await expect(onRejected(mockFastApiError)).rejects.toThrow(
        'body.price: ensure this value is greater than 0\nbody.name: field required'
      );
    });

    it('formats simple string detail message', async () => {
      const responseHandlers = (api.interceptors.response as any).handlers;
      const onRejected = responseHandlers[0].rejected;

      const mockError = {
        config: { url: '/auth/login' },
        response: {
          status: 401,
          data: {
            detail: 'Invalid credentials',
          },
        },
      };

      await expect(onRejected(mockError)).rejects.toThrow(
        'Invalid username or password. Please verify your credentials.',
      );
    });

    it('preserves original Axios response on transformed error for HTTP 401', async () => {
      const responseHandlers = (api.interceptors.response as any).handlers;
      const onRejected = responseHandlers[0].rejected;

      const mockError = {
        config: { url: '/auth/login', headers: {} },
        response: {
          status: 401,
          data: { detail: 'Invalid credentials' },
          headers: { 'content-type': 'application/json' },
        },
      };

      await expect(onRejected(mockError)).rejects.toThrow(
        'Invalid username or password. Please verify your credentials.',
      );

      try {
        await onRejected(mockError);
      } catch (err: any) {
        expect(err.response).toBeDefined();
        expect(err.response.status).toBe(401);
        expect(err.response.data).toEqual({ detail: 'Invalid credentials' });
        expect(err.config).toBeDefined();
        expect(err.isNetwork).toBe(false);
        expect(err.isTimeout).toBe(false);
      }
    });

    it('preserves network error classification on transformed error', async () => {
      const responseHandlers = (api.interceptors.response as any).handlers;
      const onRejected = responseHandlers[0].rejected;

      const mockNetworkError = {
        code: 'ECONNREFUSED',
        message: 'connect ECONNREFUSED 127.0.0.1:8000',
        config: { url: '/auth/login', headers: {} },
      };

      await expect(onRejected(mockNetworkError)).rejects.toThrow(
        'Cannot reach server. Please check your internet connection and try again.',
      );

      try {
        await onRejected(mockNetworkError);
      } catch (err: any) {
        expect(err.response).toBeUndefined();
        expect(err.isNetwork).toBe(true);
        expect(err.isTimeout).toBe(false);
      }
    });

    it('preserves timeout error classification on transformed error', async () => {
      const responseHandlers = (api.interceptors.response as any).handlers;
      const onRejected = responseHandlers[0].rejected;

      const mockTimeoutError = {
        code: 'ECONNABORTED',
        message: 'timeout of 10000ms exceeded',
        config: { url: '/auth/login', headers: {} },
      };

      await expect(onRejected(mockTimeoutError)).rejects.toThrow(
        'The request took too long. Please try again.',
      );

      try {
        await onRejected(mockTimeoutError);
      } catch (err: any) {
        expect(err.response).toBeUndefined();
        expect(err.isNetwork).toBe(true);
        expect(err.isTimeout).toBe(true);
      }
    });

    it('does not invalidate session for 401 on /auth/login', async () => {
      jest.spyOn(storage, 'clearAuth').mockResolvedValue();
      const onUnauthorizedHandler = jest.fn().mockResolvedValue(undefined);
      const { setUnauthorizedHandler } = require('../src/services/api');
      setUnauthorizedHandler(onUnauthorizedHandler);

      const responseHandlers = (api.interceptors.response as any).handlers;
      const onRejected = responseHandlers[0].rejected;

      const mockLogin401 = {
        config: { url: '/auth/login', headers: {} },
        response: { status: 401, data: { detail: 'Invalid credentials' } },
      };

      try {
        await onRejected(mockLogin401);
      } catch {
        // expected - error is rethrown
      }

      expect(storage.clearAuth).not.toHaveBeenCalled();
      expect(onUnauthorizedHandler).not.toHaveBeenCalled();

      jest.restoreAllMocks();
    });

    it('invalidates session for 401 on protected endpoint (not /auth/login)', async () => {
      jest.spyOn(storage, 'clearAuth').mockResolvedValue();
      const onUnauthorizedHandler = jest.fn().mockResolvedValue(undefined);
      const { setUnauthorizedHandler } = require('../src/services/api');
      setUnauthorizedHandler(onUnauthorizedHandler);

      const responseHandlers = (api.interceptors.response as any).handlers;
      const onRejected = responseHandlers[0].rejected;

      const mockProtected401 = {
        config: { url: '/products', headers: {} },
        response: { status: 401, data: { detail: 'Token expired' } },
      };

      try {
        await onRejected(mockProtected401);
      } catch {
        // expected - error is rethrown
      }

      expect(storage.clearAuth).toHaveBeenCalled();
      expect(onUnauthorizedHandler).toHaveBeenCalled();

      jest.restoreAllMocks();
    });
  });
});
