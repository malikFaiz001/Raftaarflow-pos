// src/config/apiConfig.js
import { Platform } from 'react-native';

/**
 * Robust API Base URL resolver for Raftaar Flow POS.
 *
 * Priorities:
 * 1. process.env.API_BASE_URL (build-time / Metro injection)
 * 2. src/config/localConfig.js (local developer override for physical devices, git-ignored)
 * 3. Platform development default:
 *    - Android Emulator: http://10.0.2.2:8000 (standard Android host bridge)
 *    - iOS Simulator / Web: http://127.0.0.1:8000
 *
 * In production (!__DEV__), explicitly requires a valid configured URL and throws if absent.
 */
export const resolveApiBaseUrl = () => {
  let configuredUrl = null;

  // 1. Check process.env (Metro / CI / build env)
  if (typeof process !== 'undefined' && process.env && process.env.API_BASE_URL) {
    configuredUrl = process.env.API_BASE_URL.trim();
  }

  // 2. Check local developer override file if present
  if (!configuredUrl) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const local = require('./localConfig');
      if (local && local.API_BASE_URL) {
        configuredUrl = String(local.API_BASE_URL).trim();
      }
    } catch (_) {
      // localConfig.js is optional
    }
  }

  // 3. Environment validation
  const isDev = typeof __DEV__ !== 'undefined' ? __DEV__ : process.env.NODE_ENV !== 'production';

  if (configuredUrl) {
    // Validate format
    if (!/^https?:\/\/.+/i.test(configuredUrl)) {
      throw new Error(
        `Invalid API_BASE_URL configured: "${configuredUrl}". Must start with http:// or https://.`
      );
    }
    return configuredUrl.replace(/\/+$/, '');
  }

  // Production safety: strictly disallow silent localhost fallback
  if (!isDev) {
    throw new Error(
      'Production API_BASE_URL is not configured. Set process.env.API_BASE_URL or configure native build parameters.'
    );
  }

  // Development defaults based on OS/platform
  const devDefault =
    Platform.OS === 'android' ? 'http://10.0.2.2:8000' : 'http://127.0.0.1:8000';

  if (typeof console !== 'undefined' && console.warn) {
    console.warn(
      `[Raftaar Flow API] No API_BASE_URL configured. Using dev default: ${devDefault}. ` +
      'For physical mobile devices, set process.env.API_BASE_URL or copy src/config/localConfig.example.js to localConfig.js.'
    );
  }

  return devDefault;
};

export const API_BASE_URL = resolveApiBaseUrl();
export const API_V1_URL = `${API_BASE_URL}/api/v1`;

let currentApiBaseUrl = API_BASE_URL;

export const getCurrentApiBaseUrl = () => currentApiBaseUrl;

export const setCurrentApiBaseUrl = (newUrl) => {
  if (newUrl && /^https?:\/\/.+/i.test(newUrl)) {
    currentApiBaseUrl = newUrl.replace(/\/+$/, '');
  }
};

export const getCandidateBaseUrls = () => {
  const primary = currentApiBaseUrl || resolveApiBaseUrl();
  const candidates = [
    primary,
    'http://10.0.2.2:8000',
    'http://127.0.0.1:8000',
  ];
  return Array.from(new Set(candidates.map((u) => u.replace(/\/+$/, ''))));
};
