// src/context/AuthContext.jsx
import React, { createContext, useContext, useEffect, useState, useMemo } from 'react';
import { authService, setUnauthorizedHandler } from '../services/api';
import { storage } from '../services/storage';

const AuthContext = createContext({
  cashier: null,
  shop: null,
  isAuthenticated: false,
  isLoading: true,
  login: async () => {},
  register: async () => {},
  registerFirst: async () => {},
  logout: async () => {},
});

export const AuthProvider = ({ children }) => {
  const [cashier, setCashier] = useState(null);
  const [shop, setShop] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  // Restore session from secure storage on startup
  useEffect(() => {
    const restoreSession = async () => {
      try {
        const token = await storage.getToken();
        if (token) {
          // Verify with backend
          try {
            const profile = await authService.getCurrentCashier();
            setCashier(profile);
            setShop(profile.shop || null);
          } catch (e) {
            console.warn('Session verification failed, clearing stale auth:', e.message);
            await storage.clearAuth();
            setCashier(null);
            setShop(null);
          }
        }
      } catch (err) {
        console.warn('Error restoring session:', err);
      } finally {
        setIsLoading(false);
      }
    };

    restoreSession();

    // Register 401 unauthorized listener
    setUnauthorizedHandler(async () => {
      await storage.clearAuth();
      setCashier(null);
      setShop(null);
    });
  }, []);

  const login = async (username, password, rememberMe = false) => {
    const data = await authService.login(username, password, rememberMe);
    setCashier(data.cashier);
    setShop(data.shop || data.cashier?.shop || null);
    return data;
  };

  const register = async (payload) => {
    return await authService.register(payload);
  };

  const registerFirst = async (username, password) => {
    const data = await authService.registerFirst(username, password);
    setCashier(data.cashier);
    setShop(data.shop || data.cashier?.shop || null);
    return data;
  };

  const logout = async () => {
    try {
      await authService.logout();
    } finally {
      setCashier(null);
      setShop(null);
    }
  };

  const value = useMemo(() => ({
    cashier,
    shop,
    isAuthenticated: !!cashier,
    isLoading,
    login,
    register,
    registerFirst,
    logout,
  }), [cashier, shop, isLoading]);

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
