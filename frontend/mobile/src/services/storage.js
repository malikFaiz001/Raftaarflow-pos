// src/services/storage.js
import * as Keychain from 'react-native-keychain';

const SERVICE_NAME = 'com.raftaarflow.pos.auth';

// In-memory fallback if native keychain module is not initialized (e.g. Jest / Node tests)
let inMemoryToken = null;
let inMemoryCashier = null;
let inMemoryShop = null;

export const storage = {
  /**
   * Set in-memory auth state directly (used for session-only login or fallback).
   * @param {string|null} token
   * @param {object|null} cashier
   * @param {object|null} shop
   */
  setMemoryAuth(token, cashier, shop = null) {
    inMemoryToken = token;
    inMemoryCashier = cashier;
    inMemoryShop = shop || cashier?.shop || null;
  },

  /**
   * Securely store access token and cashier info using OS Keyring/Keystore.
   * @param {string} token - JWT access token
   * @param {object} cashier - Cashier object { id, username, name, shop_id, shop }
   * @param {object|null} shop - Associated shop object
   */
  async saveAuth(token, cashier, shop = null) {
    this.setMemoryAuth(token, cashier, shop);
    try {
      if (Keychain && typeof Keychain.setGenericPassword === 'function') {
        const usernamePayload = JSON.stringify(cashier || {});
        await Keychain.setGenericPassword(usernamePayload, token, {
          service: SERVICE_NAME,
        });
      }
    } catch (err) {
      console.warn('SecureStorage: Keychain setGenericPassword warning:', err?.message || err);
    }
  },

  /**
   * Retrieve stored access token.
   * @returns {Promise<string|null>}
   */
  async getToken() {
    if (inMemoryToken) {
      return inMemoryToken;
    }
    try {
      if (Keychain && typeof Keychain.getGenericPassword === 'function') {
        const credentials = await Keychain.getGenericPassword({ service: SERVICE_NAME });
        if (credentials && credentials.password) {
          inMemoryToken = credentials.password;
          try {
            inMemoryCashier = JSON.parse(credentials.username);
            inMemoryShop = inMemoryCashier?.shop || null;
          } catch (_) {
            inMemoryCashier = null;
            inMemoryShop = null;
          }
          return credentials.password;
        }
      }
    } catch (err) {
      console.warn('SecureStorage: Keychain getGenericPassword warning:', err?.message || err);
    }
    return inMemoryToken;
  },

  /**
   * Retrieve cached cashier info.
   * @returns {Promise<object|null>}
   */
  async getCashier() {
    if (inMemoryCashier) {
      return inMemoryCashier;
    }
    await this.getToken();
    return inMemoryCashier;
  },

  /**
   * Retrieve cached shop info.
   * @returns {Promise<object|null>}
   */
  async getShop() {
    if (inMemoryShop) {
      return inMemoryShop;
    }
    await this.getToken();
    return inMemoryShop;
  },

  /**
   * Clear stored credentials on logout.
   */
  async clearAuth() {
    this.setMemoryAuth(null, null, null);
    try {
      if (Keychain && typeof Keychain.resetGenericPassword === 'function') {
        await Keychain.resetGenericPassword({ service: SERVICE_NAME });
      }
    } catch (err) {
      console.warn('SecureStorage: Keychain resetGenericPassword warning:', err?.message || err);
    }
  },
};
