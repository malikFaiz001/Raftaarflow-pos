declare const process: any;

/**
 * Mutable localConfig override so tests can simulate the git-ignored
 * src/config/localConfig.js developer override (USB reverse / LAN / emulator).
 * The `mock` prefix is required by jest for variables referenced inside
 * jest.mock factories.
 */
let mockLocalConfig: { API_BASE_URL: string | undefined } = { API_BASE_URL: undefined };
jest.mock('../src/config/localConfig', () => ({
  __esModule: true,
  default: {},
  ...mockLocalConfig,
}));

import { resolveApiBaseUrl, getApiConfigDiagnostics } from '../src/config/apiConfig';
import { Platform } from 'react-native';

describe('apiConfig resolveApiBaseUrl', () => {
  const originalEnv = process.env.API_BASE_URL;
  const originalNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    if (originalEnv !== undefined) {
      process.env.API_BASE_URL = originalEnv;
    } else {
      delete process.env.API_BASE_URL;
    }
    process.env.NODE_ENV = originalNodeEnv;
    Platform.OS = 'android';
    mockLocalConfig = { API_BASE_URL: undefined };
    // @ts-ignore
    global.__DEV__ = true;
  });

  it('uses process.env.API_BASE_URL when defined', () => {
    process.env.API_BASE_URL = 'http://192.168.1.50:8000/';
    const url = resolveApiBaseUrl();
    expect(url).toBe('http://192.168.1.50:8000');
  });

  it('throws on invalid API_BASE_URL format', () => {
    process.env.API_BASE_URL = 'ftp://invalid-url.com';
    expect(() => resolveApiBaseUrl()).toThrow('Invalid API_BASE_URL configured');
  });

  it('resolves android default on android platform in development', () => {
    delete process.env.API_BASE_URL;
    Platform.OS = 'android';
    const url = resolveApiBaseUrl();
    expect(url).toBe('http://10.0.2.2:8000');
  });

  it('resolves ios default on ios platform in development', () => {
    delete process.env.API_BASE_URL;
    Platform.OS = 'ios';
    const url = resolveApiBaseUrl();
    expect(url).toBe('http://127.0.0.1:8000');
  });

  it('throws in production when no API_BASE_URL is configured', () => {
    delete process.env.API_BASE_URL;
    process.env.NODE_ENV = 'production';
    // @ts-ignore
    global.__DEV__ = false;
    expect(() => resolveApiBaseUrl()).toThrow(
      'Production API_BASE_URL is not configured'
    );
    // @ts-ignore
    global.__DEV__ = true;
  });

  /* ---------- USB reverse / LAN / emulator selection ---------- */

  it('resolves USB reverse loopback address via env for physical Android device', () => {
    process.env.API_BASE_URL = 'http://127.0.0.1:8000';
    expect(resolveApiBaseUrl()).toBe('http://127.0.0.1:8000');
  });

  it('resolves LAN physical-device address via env', () => {
    process.env.API_BASE_URL = 'http://192.168.1.100:8000';
    expect(resolveApiBaseUrl()).toBe('http://192.168.1.100:8000');
  });

  it('selects LAN URL from localConfig developer override when env is unset', () => {
    mockLocalConfig = { API_BASE_URL: 'http://192.168.1.100:8000' };
    delete process.env.API_BASE_URL;
    Platform.OS = 'android';
    // Fresh module instance so the jest.mock factory re-reads mockLocalConfig.
    jest.resetModules();
    const mod = require('../src/config/apiConfig');
    expect(mod.resolveApiBaseUrl()).toBe('http://192.168.1.100:8000');
  });

  it('throws on invalid localConfig URL', () => {
    mockLocalConfig = { API_BASE_URL: 'ftp://bad' };
    delete process.env.API_BASE_URL;
    Platform.OS = 'android';
    jest.resetModules();
    // Module load runs resolveApiBaseUrl() and therefore validates localConfig.
    expect(() => require('../src/config/apiConfig')).toThrow(
      'Invalid API_BASE_URL configured'
    );
  });

  it('production ignores localConfig and requires explicit env configuration', () => {
    mockLocalConfig = { API_BASE_URL: 'http://192.168.1.100:8000' };
    delete process.env.API_BASE_URL;
    process.env.NODE_ENV = 'production';
    // @ts-ignore
    global.__DEV__ = false;
    expect(() => resolveApiBaseUrl()).toThrow(
      'Production API_BASE_URL is not configured'
    );
    // @ts-ignore
    global.__DEV__ = true;
  });

  it('production enforces HTTPS-only and prohibits cleartext HTTP', () => {
    process.env.NODE_ENV = 'production';
    // @ts-ignore
    global.__DEV__ = false;
    process.env.API_BASE_URL = 'http://api.raftaarflow.com';
    expect(() => resolveApiBaseUrl()).toThrow(
      'Security Violation: Production API_BASE_URL must use HTTPS'
    );

    process.env.API_BASE_URL = 'https://api.raftaarflow.com';
    expect(resolveApiBaseUrl()).toBe('https://api.raftaarflow.com');

    // @ts-ignore
    global.__DEV__ = true;
  });

  it('getApiConfigDiagnostics reports host and source without credentials', () => {
    process.env.API_BASE_URL = 'http://127.0.0.1:8000';
    const diag = getApiConfigDiagnostics();
    expect(diag.host).toBe('127.0.0.1');
    expect(diag.source).toBe('env');
    expect(diag.apiV1Url).toBe('http://127.0.0.1:8000/api/v1');
    expect(diag.platform).toBe('android');
    // No credentials leaked into diagnostics
    expect(diag.apiV1Url).not.toContain('password');
    expect(diag.apiV1Url).not.toContain('token');
    expect(diag.apiV1Url).not.toContain('Authorization');
  });
});

