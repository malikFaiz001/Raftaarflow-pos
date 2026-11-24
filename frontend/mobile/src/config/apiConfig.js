// src/config/apiConfig.js
import { Platform } from 'react-native';

/**
 * Authoritative API Base URL resolver for Raftaar Flow POS.
 *
 * Resolution order (first match wins):
 *  1. process.env.API_BASE_URL
 *     - Build-time / Metro / CI injection.
 *     - USB reverse (adb reverse tcp:8000 tcp:8000) on a physical Android
 *       device: http://127.0.0.1:8000 (device loopback reaches the forwarded host port).
 *  2. src/config/localConfig.js  (git-ignored, local developer override)
 *     - Wi-Fi / LAN physical device: set the workstation's LAN IP,
 *       e.g. http://192.168.X.X:8000
 *  3. Platform development default
 *     - Android Emulator: http://10.0.2.2:8000 (standard Android host bridge)
 *     - iOS Simulator / Web: http://127.0.0.1:8000
 *
 * In production (!__DEV__) only explicit build-time configuration is honored;
 * the developer override file is never consulted so a stale local IP can never
 * be shipped to a device. There is no silent fallback to localhost or any
 * developer host, and no ambiguous multi-host fallback.
 */
const URL_REGEX = /^https?:\/\/.+$/i;

const SOURCE_ENV = 'env';
const SOURCE_LOCAL_CONFIG = 'localConfig';
const SOURCE_PLATFORM_DEFAULT = 'platform-default';

let configSource = null;
let configResolvedUrl = null;

const platformDevDefault = () =>
  Platform.OS === 'android' ? 'http://10.0.2.2:8000' : 'http://127.0.0.1:8000';

const loadLocalConfigUrl = () => {
  const isDev =
    typeof __DEV__ !== 'undefined' ? __DEV__ : process.env.NODE_ENV !== 'production';
  if (!isDev) {
    return null;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const local = require('./localConfig');
    return local && local.API_BASE_URL ? String(local.API_BASE_URL).trim() : null;
  } catch (_) {
    // localConfig.js is optional
    return null;
  }
};

const validateAndNormalizeUrl = (url) => {
  if (!URL_REGEX.test(url)) {
    throw new Error(
      'Invalid API_BASE_URL configured: "' + url + '". Must start with http:// or https://.',
    );
  }
  return url.replace(/\/+$/, '');
};

export const resolveApiBaseUrl = () => {
  let configuredUrl = null;
  let source = null;

  // 1. Build-time / Metro / CI environment
  if (typeof process !== 'undefined' && process.env && process.env.API_BASE_URL) {
    configuredUrl = process.env.API_BASE_URL.trim();
    source = SOURCE_ENV;
  }

  const isDev =
    typeof __DEV__ !== 'undefined' ? __DEV__ : process.env.NODE_ENV !== 'production';

  // Production safety: only explicit build-time configuration is honored in
  // production; the developer override file is never consulted so a stale
  // local IP can never be shipped to a device.
  // Additionally, enforce HTTPS-only in release: cleartext HTTP is strictly prohibited.
  if (!isDev) {
    if (!configuredUrl) {
      throw new Error(
        'Production API_BASE_URL is not configured. Provide an explicit API_BASE_URL in the build environment or native build parameters.',
      );
    }
    if (!configuredUrl.toLowerCase().startsWith('https://')) {
      throw new Error(
        'Security Violation: Production API_BASE_URL must use HTTPS ("https://"). Cleartext HTTP is prohibited in release builds: "' + configuredUrl + '"',
      );
    }
    configResolvedUrl = validateAndNormalizeUrl(configuredUrl);
    configSource = source;
    return configResolvedUrl;
  }

  if (configuredUrl) {
    configResolvedUrl = validateAndNormalizeUrl(configuredUrl);
    configSource = source;
    return configResolvedUrl;
  }

  // 2. Local developer override (physical device USB reverse or Wi-Fi LAN)
  const localUrl = loadLocalConfigUrl();
  if (localUrl) {
    configuredUrl = localUrl;
    source = SOURCE_LOCAL_CONFIG;
    configResolvedUrl = validateAndNormalizeUrl(configuredUrl);
    configSource = source;
    return configResolvedUrl;
  }

  // 3. Platform development default (emulator / simulator)
  const devDefault = platformDevDefault();
  configResolvedUrl = devDefault;
  configSource = SOURCE_PLATFORM_DEFAULT;

  if (typeof console !== 'undefined' && console.warn) {
    console.warn(
      '[Raftaar Flow API] No API_BASE_URL configured. Using dev default: ' +
        devDefault +
        '. For physical mobile devices, set API_BASE_URL or configure ' +
        'src/config/localConfig.js. (USB reverse: http://127.0.0.1:8000 · ' +
        'Wi-Fi LAN: your workstation LAN IP · Android emulator: http://10.0.2.2:8000)',
    );
  }

  return devDefault;
};

export const API_BASE_URL = resolveApiBaseUrl();
export const API_V1_URL = API_BASE_URL + '/api/v1';

/**
 * Development-only diagnostics: identifies the host the app is targeting and
 * where the URL came from. Never logs credentials.
 */
export const getApiConfigDiagnostics = () => {
  const url = resolveApiBaseUrl();
  let host = '(none)';
  try {
    host = new URL(url).hostname;
  } catch (_) {
    host = String(url);
  }
  return {
    apiV1Url: url + '/api/v1',
    host,
    source: configSource || SOURCE_PLATFORM_DEFAULT,
    platform: Platform.OS,
  };
};
