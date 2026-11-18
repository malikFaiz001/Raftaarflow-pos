// src/services/storage.js
import * as Keychain from 'react-native-keychain';

const SERVICE_NAME = 'com.raftaarflow.pos.auth';

// In-memory fallback if native keychain module is not initialized (e.g. Jest / Node tests)
let inMemoryToken = null;
let inMemoryCashier = null;

export const storage = {
  /**
   * Set in-memory auth state directly (used for session-only login or fallback).
   * @param {string|null} token
   * @param {object|null} cashier
   */
  setMemoryAuth(token, cashier) {
    inMemoryToken = token;
    inMemoryCashier = cashier;
  },

  /**
   * Securely store access token and cashier info using OS Keyring/Keystore.
   * @param {string} token - JWT access token
   * @param {object} cashier - Cashier object { id, username, name }
   */
  async saveAuth(token, cashier) {
    this.setMemoryAuth(token, cashier);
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
          } catch (_) {
            inMemoryCashier = null;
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
   * Clear stored credentials on logout.
   */
  async clearAuth() {
    this.setMemoryAuth(null, null);
    try {
      if (Keychain && typeof Keychain.resetGenericPassword === 'function') {
        await Keychain.resetGenericPassword({ service: SERVICE_NAME });
      }
    } catch (err) {
      console.warn('SecureStorage: Keychain resetGenericPassword warning:', err?.message || err);
    }
  },
};
