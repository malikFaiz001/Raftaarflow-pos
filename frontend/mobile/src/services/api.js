// src/services/api.js
import axios from 'axios';
import { storage } from './storage';
import { API_V1_URL } from '../config/apiConfig';

export const api = axios.create({
  baseURL: API_V1_URL,
  headers: { 'Content-Type': 'application/json' },
  timeout: 10000,
});

let onUnauthorizedHandler = null;
let isInvalidatingSession = false;

export const setUnauthorizedHandler = (handler) => {
  onUnauthorizedHandler = handler;
};

/**
 * Perform centralized session invalidation when a 401 Unauthorized occurs.
 * Deduplicates concurrent 401 responses to prevent multiple rapid logout transitions.
 */
export const handleSessionInvalidation = async () => {
  if (isInvalidatingSession) return;
  isInvalidatingSession = true;

  try {
    await storage.clearAuth();
    if (onUnauthorizedHandler) {
      await onUnauthorizedHandler();
    }
  } catch (err) {
    console.warn('Session invalidation error:', err);
  } finally {
    // Release guard after brief debounce to ensure clean state transition
    setTimeout(() => {
      isInvalidatingSession = false;
    }, 1000);
  }
};

// Centralized request interceptor: inject Bearer token for protected routes
api.interceptors.request.use(
  async (config) => {
    const url = config.url || '';
    // Explicitly exclude public authentication endpoints from Bearer token injection
    const isPublicEndpoint = url.includes('/auth/login');

    if (!isPublicEndpoint && !config.headers.Authorization) {
      const token = await storage.getToken();
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Centralized response interceptor
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    let message = 'Something went wrong';
    const status = error.response?.status;
    const reqUrl = error.config?.url || '';

    // Handle network failure without response (offline, timeout, connection refused)
    if (!error.response) {
      const targetHost = error.config?.baseURL || api.defaults.baseURL || 'backend server';
      message = `Cannot connect to server at ${targetHost}. Please ensure the backend is running and verify network/USB configuration.`;
    }

    // Handle 401 Unauthorized session invalidation (strictly exempting /auth/login)
    if (status === 401) {
      const isLoginRequest = reqUrl.includes('/auth/login');
      if (!isLoginRequest) {
        await handleSessionInvalidation();
      }
    }

    // Parse FastAPI validation errors properly
    if (error.response?.data?.detail) {
      if (typeof error.response.data.detail === 'string') {
        message = error.response.data.detail;
      } else if (Array.isArray(error.response.data.detail)) {
        message = error.response.data.detail
          .map((err) => {
            const loc = Array.isArray(err.loc) ? err.loc.join('.') : '';
            return (loc ? loc + ': ' : '') + err.msg;
          })
          .join('\n');
      }
    } else if (error.message && error.response) {
      message = error.message;
    }

    console.error('API Error:', message);
    const err = new Error(message);
    err.status = status;
    err.data = error.response?.data;
    return Promise.reject(err);
  }
);

export const formatMoney = (amount) => {
  return (
    'Rs. ' +
    Number(amount || 0).toLocaleString('en-IN', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    })
  );
};

export const authService = {
  /** Authenticate cashier and save token to secure storage. */
  login: async (username, password, rememberMe = false) => {
    const { data } = await api.post('/auth/login', { username, password });
    if (data?.access_token) {
      const shop = data.shop || data.cashier?.shop || null;
      storage.setMemoryAuth(data.access_token, data.cashier, shop);
      if (rememberMe) {
        try {
          await storage.saveAuth(data.access_token, data.cashier, shop);
        } catch (err) {
          // If persistence fails even with Remember Me checked,
          // still return the token but warn the user.
          // The token will live in memory only for this session.
          console.warn('SecureStorage: Failed to persist token:', err?.message || err);
        }
      }
      // When rememberMe is false, token lives only in memory - no persistence attempted
    }
    return data;
  },

  /** Open cashier self-registration. */
  register: async ({ name, username, password, confirmPassword, shopName, logoUrl }) => {
    const { data } = await api.post('/auth/register', {
      name,
      username,
      password,
      confirm_password: confirmPassword,
      shop_name: shopName || null,
      logo_url: logoUrl || null,
    });
    return data;
  },

  /** Register the first cashier account on a fresh installation. */
  registerFirst: async (username, password) => {
    const { data } = await api.post('/auth/register-first', {
      username,
      password,
    });
    if (data?.access_token) {
      const shop = data.shop || data.cashier?.shop || null;
      await storage.saveAuth(data.access_token, data.cashier, shop);
    }
    return data;
  },

  /** Call backend logout to revoke token and clear local secure storage. */
  logout: async () => {
    try {
      await api.post('/auth/logout');
    } catch (e) {
      console.warn('Backend logout failed or server unreachable:', e.message);
    } finally {
      await storage.clearAuth();
    }
  },

  /** Get current authenticated cashier profile. */
  getCurrentCashier: async () => {
    const { data } = await api.get('/auth/me');
    return data;
  },
};

export const productService = {
  /** List products. Query parameters are handled by the backend OpenAPI schema. */
  getProducts: async (params = {}) => {
    const { data } = await api.get('/products', { params });
    return data;
  },
  /** Create product. Backend auto-generates SKU if omitted. category_id is integer. */
  createProduct: async (productData) => {
    const { data } = await api.post('/products', productData);
    return data;
  },
  /** Update existing product catalog information. */
  updateProduct: async (id, productData) => {
    const { data } = await api.put('/products/' + id, productData);
    return data;
  },
  /** Adjust product stock. Sends target stock level and optional reason. */
  adjustStock: async (id, stock, reason) => {
    const { data } = await api.put('/products/' + id + '/stock', { stock, reason });
    return data;
  },
  /** Get stock movement history for a product. Supports limit/offset pagination. */
  getProductMovements: async (id, params = {}) => {
    const { data } = await api.get('/products/' + id + '/movements', { params });
    return data;
  },
};

export const checkoutService = {
  /**
   * Process itemized checkout (Section 3.2, 9.4).
   * @param {object} payload - { idempotency_key, items, payment_method, total_amount, items_count }
   */
  processCheckout: async (payload) => {
    const { data } = await api.post('/checkout', payload);
    return data;
  },
};

export const salesService = {
  /** List historical sales ordered newest first. */
  getSales: async (params = {}) => {
    const { data } = await api.get('/sales', { params });
    return data;
  },
  /** Retrieve itemized sale transaction details. */
  getSaleDetail: async (saleId) => {
    const { data } = await api.get('/sales/' + saleId);
    return data;
  },
};

export const categoryService = {
  getCategories: async () => {
    const { data } = await api.get('/categories');
    return data;
  },
  createCategory: async (categoryInput) => {
    const payload =
      typeof categoryInput === 'string'
        ? { name: categoryInput }
        : categoryInput;
    const { data } = await api.post('/categories', payload);
    return data;
  },
  updateCategory: async (id, name) => {
    const { data } = await api.put('/categories/' + id, { name });
    return data;
  },
  deleteCategory: async (id) => {
    await api.delete('/categories/' + id);
  },
};

export const settingsService = {
  getSettings: async () => {
    const { data } = await api.get('/settings');
    return data;
  },
  updateSettings: async (settingsData) => {
    const { data } = await api.put('/settings', settingsData);
    return data;
  },
  uploadLogo: async (formData) => {
    const { data } = await api.post('/settings/logo', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return data;
  },
};

export const analysisService = {
  getAnalysis: async (params = {}) => {
    const { data } = await api.get('/analysis', { params });
    return data;
  },
};
