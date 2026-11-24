/**
 * Tests for mobile diagnostic ring buffer and credential redaction (PROP-15).
 */

import { logger, sanitizeLogContent } from '../src/services/logger';

describe('Diagnostic Ring Buffer (PROP-15)', () => {
  beforeEach(() => {
    logger.clearLogs();
  });

  it('maintains a maximum of 100 entries, evicting oldest entries FIFO', () => {
    for (let i = 1; i <= 120; i++) {
      logger.info('Test', `Message number ${i}`);
    }

    const logs = logger.getLogs();
    expect(logs.length).toBe(100);
    // Oldest surviving message should be #21
    expect(logs[0].message).toBe('Message number 21');
    // Newest message should be #120
    expect(logs[99].message).toBe('Message number 120');
  });

  describe('Credential Redaction & PII Sanitization Fuzz Tests', () => {
    it('redacts Bearer JWT tokens from strings and headers', () => {
      const raw = 'Request sent with Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.dummyPayload.signature123';
      const sanitized = sanitizeLogContent(raw);
      expect(sanitized).not.toContain('eyJhbGciOiJIUzI1Ni');
      expect(sanitized).toContain('Bearer [REDACTED_TOKEN]');
    });

    it('redacts plain and JSON-formatted passwords', () => {
      const rawJson = JSON.stringify({ username: 'cashier1', password: 'SuperSecretPassword99!' });
      const sanitized = sanitizeLogContent(rawJson);
      expect(sanitized).not.toContain('SuperSecretPassword99!');
      expect(sanitized).toContain('[REDACTED_PASSWORD]');

      const rawString = 'Login failed for username=cashier1 password=Secret123! from 10.0.0.1';
      const sanitizedStr = sanitizeLogContent(rawString);
      expect(sanitizedStr).not.toContain('Secret123!');
      expect(sanitizedStr).toContain('[REDACTED_PASSWORD]');
    });

    it('redacts access_token and jwt_secret_key in nested data objects', () => {
      const dataObj = {
        action: 'TOKEN_REFRESH',
        access_token: 'secret_jwt_access_token_value_abc',
        jwt_secret_key: 'my_production_jwt_secret_key_123',
      };
      const sanitized = sanitizeLogContent(dataObj);
      expect(sanitized).not.toContain('secret_jwt_access_token_value_abc');
      expect(sanitized).not.toContain('my_production_jwt_secret_key_123');
      expect(sanitized).toContain('[REDACTED_TOKEN]');
      expect(sanitized).toContain('[REDACTED_KEY]');
    });
  });

  it('formats clean exportable diagnostic bundle for support export', () => {
    logger.info('Network', 'Connected to Wi-Fi');
    logger.error('Sync', 'Checkout 503 timeout', { retry_after: 5 });

    const bundle = logger.exportDiagnosticBundle();
    expect(bundle).toContain('=== RAFTAAR FLOW POS DIAGNOSTIC LOG BUNDLE ===');
    expect(bundle).toContain('[INFO] [Network] Connected to Wi-Fi');
    expect(bundle).toContain('[ERROR] [Sync] Checkout 503 timeout');
    expect(bundle).toContain('=== END OF DIAGNOSTIC BUNDLE ===');
  });
});
