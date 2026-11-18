declare const process: any;
jest.mock('../src/config/localConfig', () => ({
  __esModule: true,
  default: {},
  API_BASE_URL: undefined,
}));
import { resolveApiBaseUrl } from '../src/config/apiConfig';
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
});
