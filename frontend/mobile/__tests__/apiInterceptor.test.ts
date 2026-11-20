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
        'Invalid username or password.',
      );
    });
  });
});
