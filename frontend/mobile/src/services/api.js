// src/services/api.js
import axios from 'axios';
import { Platform, NativeModules, Share } from 'react-native';
import { storage } from './storage';
import { API_V1_URL } from '../config/apiConfig';
import { APP_VERSION } from '../config/appVersion';
import { mapApiError } from './apiError';

export const api = axios.create({
  baseURL: API_V1_URL,
  headers: {
    'Content-Type': 'application/json',
    'X-App-Version': APP_VERSION,
  },
  timeout: 10000,
});

// No automatic retry plugin is installed. Axios never replays requests after a
// network failure: GET calls are safe to repeat manually by the user, while
// POST / PUT / PATCH / DELETE calls are never automatically re-sent (protects
// idempotency-sensitive operations such as checkout and stock adjustments).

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

// Determine whether a request targets the same host as the configured API base
// URL. Bearer tokens are only attached to same-host requests so credentials can
// never leak to an unrelated host (e.g. a misconfigured or mutated base URL).
const baseUrlString = String(api.defaults.baseURL || '');
let baseHost = null;
try {
  baseHost = baseUrlString ? new URL(baseUrlString).hostname : null;
} catch (_) {
  baseHost = null;
}

const resolveRequestHost = (config) => {
  try {
    const target = config.url ? new URL(String(config.url), baseUrlString) : null;
    return target ? target.hostname : baseHost;
  } catch (_) {
    return null;
  }
};

// Centralized request interceptor: inject Bearer token for protected routes
api.interceptors.request.use(
  async (config) => {
    const url = config.url || '';
    // Explicitly exclude public authentication endpoints from Bearer token injection
    const isPublicEndpoint = url.includes('/auth/login');
    const isSameHost = baseHost && resolveRequestHost(config) === baseHost;

    if (!isPublicEndpoint && isSameHost && !config.headers.Authorization) {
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
    const status = error.response?.status;

    // Handle 401 Unauthorized session invalidation (strictly exempting /auth/login)
    if (status === 401) {
      const reqUrl = error.config?.url || '';
      const isLoginRequest = reqUrl.includes('/auth/login');
      if (!isLoginRequest) {
        await handleSessionInvalidation();
      }
    }

    const mapped = mapApiError(error);

    // Preserve the original Axios error's response/config so downstream
    // callers (e.g. LoginScreen) can inspect status, headers, and data.
    // Without this, mapApiError() called again on the transformed error sees
    // no `response` and misclassifies HTTP errors (e.g. 401) as network errors.
    const err = new Error(mapped.userMessage);
    err.response = error.response;
    err.status = error.response?.status ?? mapped.status;
    err.config = error.config;
    err.isNetwork = mapped.isNetwork;
    err.isTimeout = mapped.isTimeout;
    err.validationErrors = mapped.validationErrors;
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
  /** Archive a product (soft-delete / hide from active register). */
  archiveProduct: async (id) => {
    const { data } = await api.put('/products/' + id, { is_active: false });
    return data;
  },
  /** Restore an archived product back to active status. */
  restoreProduct: async (id) => {
    const { data } = await api.put('/products/' + id, { is_active: true });
    return data;
  },
  /** Permanently delete an unused product (fails with 409 if historical records exist). */
  deleteProduct: async (id) => {
    const { data } = await api.delete('/products/' + id);
    return data;
  },
  /** Add a variant to an existing parent product. */
  addVariant: async (productId, variantData) => {
    const { data } = await api.post(`/products/${productId}/variants`, variantData);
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
  /** Search sales by receipt number (SALES-01, F34). */
  searchSales: async (saleNumber) => {
    const { data } = await api.get('/sales', { params: { sale_number: saleNumber } });
    return data;
  },
  /** Retrieve itemized sale transaction details. */
  getSaleDetail: async (saleId) => {
    const { data } = await api.get('/sales/' + saleId);
    return data;
  },
};

export const receivingService = {
  /**
   * Receive stock batch into inventory with supplier and invoice metadata (REC-01..05).
   * @param {object} payload - { product_id, quantity, unit_cost_price, supplier_name, invoice_number, notes }
   */
  receiveStock: async (payload) => {
    const { data } = await api.post('/receiving', payload);
    return data;
  },
  /** List receiving records for a product or shop. */
  listReceiving: async (params = {}) => {
    const { data } = await api.get('/receiving', { params });
    return data;
  },
};

export const returnService = {
  /**
   * Process full or partial return for an existing sale transaction (RET-01..07).
   * @param {object} payload - { sale_id, idempotency_key, reason, items: [{ sale_item_id, quantity, restock }] }
   */
  createReturn: async (payload) => {
    const { data } = await api.post('/returns', payload);
    return data;
  },
  /** List return records for a sale or shop. */
  listReturns: async (params = {}) => {
    const { data } = await api.get('/returns', { params });
    return data;
  },
};

export const cashSessionService = {
  /** Retrieve current open cash drawer session for the cashier/shop. */
  getCurrentSession: async () => {
    const { data } = await api.get('/cash-sessions/current');
    return data;
  },
  /** Open a new cash drawer session with opening float in PKR (CASH-01). */
  openSession: async (openingFloat, notes = null) => {
    const { data } = await api.post('/cash-sessions/open', {
      opening_float: openingFloat,
      notes,
    });
    return data;
  },
  /** Record a manual cash movement (PAY_IN or PAY_OUT) with reason and idempotency key (CASH-03, PROP-13). */
  recordMovement: async (sessionId, movementType, amount, reason, idempotencyKey = null) => {
    const payload = {
      movement_type: movementType,
      amount,
      reason,
    };
    if (idempotencyKey) {
      payload.idempotency_key = idempotencyKey;
    }
    const { data } = await api.post(`/cash-sessions/${sessionId}/movements`, payload);
    return data;
  },
  /** Close cash session with actual cash count and reconcile discrepancy (CASH-04). */
  closeSession: async (sessionId, closingCount, notes = null) => {
    const { data } = await api.post(`/cash-sessions/${sessionId}/close`, {
      closing_counted_cash: closingCount,
      closing_count: closingCount,
      notes,
    });
    return data;
  },
  /** Get specific cash session details including movements and totals. */
  getSessionDetail: async (sessionId) => {
    const { data } = await api.get(`/cash-sessions/${sessionId}`);
    return data;
  },
  /** List historical cash sessions. */
  listSessions: async (params = {}) => {
    const { data } = await api.get('/cash-sessions', { params });
    return data;
  },
};

export const categoryService = {
  getCategories: async (params = {}) => {
    const { data } = await api.get('/categories', { params });
    return data;
  },
  resolveCategory: async (mainCategory, subCategory) => {
    const { data } = await api.post('/categories/resolve', {
      main_category: mainCategory,
      sub_category: subCategory || undefined,
    });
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
  deleteCategory: async (id, { action, reassignToGeneral = false } = {}) => {
    const params = {};
    if (action) {
      params.action = action;
    } else if (reassignToGeneral) {
      params.action = 'move_to_general';
      params.reassign_to_general = true;
    }
    await api.delete('/categories/' + id, { params });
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

export const csvExportService = {
  /**
   * Export CSV from backend and save directly to device Downloads or prompt Share sheet.
   * Returns { content, savedLocation, share }
   */
  exportAndSaveCsv: async (endpoint, defaultFilename) => {
    const res = await api.get(endpoint, { responseType: 'text' });
    const csvContent = typeof res.data === 'string' ? res.data : JSON.stringify(res.data);
    let savedLocation = null;

    if (Platform.OS === 'android' && NativeModules.FileSaver?.saveCsvToDownloads) {
      try {
        savedLocation = await NativeModules.FileSaver.saveCsvToDownloads(defaultFilename, csvContent);
      } catch (nativeErr) {
        console.warn('Native FileSaver failed, fallback to Share:', nativeErr);
      }
    }

    return {
      content: csvContent,
      savedLocation,
      share: async () => {
        try {
          await Share.share({
            title: defaultFilename,
            message: csvContent,
          });
        } catch (shareErr) {
          console.warn('Share error:', shareErr);
        }
      },
    };
  },
};
