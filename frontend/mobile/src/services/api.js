// src/services/api.js
import axios from 'axios';

const BASE_URL = 'http://192.168.0.101:8000';

export const api = axios.create({
  baseURL: BASE_URL,
  headers: { 'Content-Type': 'application/json' },
  timeout: 10000,
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    let message = 'Something went wrong';
    
    // Parse FastAPI validation errors properly
    if (error.response?.data?.detail) {
      if (typeof error.response.data.detail === 'string') {
        message = error.response.data.detail;
      } else if (Array.isArray(error.response.data.detail)) {
        message = error.response.data.detail.map(err => `${err.loc.join('.')}: ${err.msg}`).join('\n');
      }
    } else if (error.message) {
      message = error.message;
    }

    console.error('API Error:', message);
    return Promise.reject(new Error(message));
  }
);

export const formatMoney = (amount) => {
  return `Rs. ${Number(amount || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
};

export const productService = {
  getProducts: async () => {
    const { data } = await api.get('/products');
    return data;
  },
  createProduct: async (productData) => {
    const { data } = await api.post('/products', productData);
    return data;
  },
  updateStock: async (id, stock) => {
    const { data } = await api.put(`/products/${id}/stock`, { stock });
    return data;
  },
};

export const checkoutService = {
  processCheckout: async (total_amount, items_count) => {
    const { data } = await api.post('/checkout', { total_amount, items_count });
    return data;
  },
};

export const categoryService = {
  getCategories: async () => {
    const { data } = await api.get('/categories');
    return data;
  },
  createCategory: async (name) => {
    const { data } = await api.post('/categories', { name });
    return data;
  },
  updateCategory: async (id, name) => {
    const { data } = await api.put(`/categories/${id}`, { name });
    return data;
  },
  deleteCategory: async (id) => {
    await api.delete(`/categories/${id}`);
  },
};
