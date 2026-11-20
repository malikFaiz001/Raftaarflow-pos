import {
  mapApiError,
  API_USER_MESSAGES,
  extractValidationMessages,
} from '../src/services/apiError';

describe('mapApiError - centralized cashier-safe error mapping', () => {
  it('maps network errors to safe connection message without host/URL/port', () => {
    const error = {
      code: 'ECONNREFUSED',
      message: 'connect ECONNREFUSED 192.168.1.2:8000',
      config: { baseURL: 'http://192.168.1.2:8000/api/v1', url: '/auth/login' },
    };
    const result = mapApiError(error);

    expect(result.userMessage).toBe(API_USER_MESSAGES.network);
    expect(result.isNetwork).toBe(true);
    expect(result.userMessage).not.toContain('http://');
    expect(result.userMessage).not.toContain('192.168');
    expect(result.userMessage).not.toContain('localhost');
    expect(result.userMessage).not.toContain('8000');
    expect(result.userMessage).not.toContain('api/v1');
  });

  it('maps network failure without exposing the configured base URL', () => {
    const error = {
      message: 'Network Error',
      config: { baseURL: 'http://192.168.1.2:8000/api/v1', url: '/products' },
    };
    const result = mapApiError(error);
    expect(result.userMessage).toBe('Unable to connect. Check your connection and try again.');
    expect(result.userMessage).not.toContain('192.168.1.2');
  });

  it('maps request timeout', () => {
    const error = { code: 'ECONNABORTED', message: 'timeout of 10000ms exceeded', config: {} };
    const result = mapApiError(error);
    expect(result.userMessage).toBe(API_USER_MESSAGES.timeout);
    expect(result.isTimeout).toBe(true);
  });

  it('maps HTTP 401 to generic invalid credentials (no account enumeration)', () => {
    const error = {
      response: { status: 401, data: { detail: 'Invalid credentials' } },
      config: { url: '/auth/login' },
    };
    const result = mapApiError(error);
    expect(result.userMessage).toBe('Invalid username or password.');
    expect(result.status).toBe(401);
  });

  it('maps HTTP 403', () => {
    const error = {
      response: { status: 403, data: { detail: 'Forbidden' } },
      config: { url: '/products' },
    };
    const result = mapApiError(error);
    expect(result.userMessage).toBe('You are not permitted to perform this action.');
    expect(result.status).toBe(403);
  });

  it('maps HTTP 404', () => {
    const error = {
      response: { status: 404, data: { detail: 'Not found' } },
      config: { url: '/categories/999' },
    };
    const result = mapApiError(error);
    expect(result.userMessage).toBe('The requested information could not be found.');
    expect(result.status).toBe(404);
  });

  it('maps HTTP 409', () => {
    const error = {
      response: { status: 409, data: { detail: 'Conflict detected' } },
      config: { url: '/categories' },
    };
    const result = mapApiError(error);
    expect(result.userMessage).toBe(
      'This action conflicts with the current record. Refresh and try again.'
    );
    expect(result.status).toBe(409);
  });

  it('maps HTTP 429', () => {
    const error = {
      response: { status: 429, data: { detail: 'Rate limited' } },
      config: { url: '/auth/login' },
    };
    const result = mapApiError(error);
    expect(result.userMessage).toBe('Too many attempts. Please wait before trying again.');
    expect(result.status).toBe(429);
  });

  it('maps HTTP 5xx to temporary unavailable message', () => {
    for (const status of [500, 502, 503]) {
      const error = {
        response: { status, data: { detail: 'Internal server error' } },
        config: { url: '/checkout' },
      };
      const result = mapApiError(error);
      expect(result.userMessage).toBe(
        'The service is temporarily unavailable. Please try again shortly.'
      );
      expect(result.status).toBe(status);
    }
  });

  it('maps HTTP 504 to timeout message', () => {
    const error = {
      response: { status: 504, data: { detail: 'Gateway timeout' } },
      config: { url: '/checkout' },
    };
    const result = mapApiError(error);
    expect(result.userMessage).toBe('The request took too long. Please try again.');
    expect(result.status).toBe(504);
  });

  it('maps unknown status to default safe message', () => {
    const error = {
      response: { status: 418, data: { detail: "I'm a teapot" } },
      config: { url: '/products' },
    };
    const result = mapApiError(error);
    expect(result.userMessage).toBe('Something went wrong. Please try again.');
  });

  it('never includes raw backend detail, URLs, or hostnames in the user message', () => {
    const error = {
      response: {
        status: 500,
        data: { detail: 'SQLSTATE[42S02]: Table users not found' },
      },
      config: { baseURL: 'http://192.168.1.2:8000/api/v1', url: '/auth/login' },
    };
    const result = mapApiError(error);
    expect(result.userMessage).not.toContain('SQLSTATE');
    expect(result.userMessage).not.toContain('192.168.1.2');
    expect(result.userMessage).not.toContain('http://');
    expect(result.userMessage).toBe(API_USER_MESSAGES[500]);
  });

  it('422 array detail produces actionable validation messages', () => {
    const error = {
      response: {
        status: 422,
        data: {
          detail: [
            { loc: ['body', 'price'], msg: 'ensure this value is greater than 0' },
            { loc: ['body', 'name'], msg: 'field required' },
          ],
        },
      },
      config: { url: '/products' },
    };
    const result = mapApiError(error);
    expect(result.validationErrors).toContain('body.price: ensure this value is greater than 0');
    expect(result.validationErrors).toContain('body.name: field required');
    expect(result.userMessage).toContain('body.price');
    expect(result.userMessage).not.toContain('SQL');
  });

  it('422 string detail passes through as validation message', () => {
    const error = {
      response: { status: 422, data: { detail: 'Username already exists' } },
      config: { url: '/auth/register' },
    };
    const result = mapApiError(error);
    expect(result.userMessage).toBe('Username already exists');
  });
});

describe('extractValidationMessages', () => {
  it('returns string detail as-is', () => {
    expect(extractValidationMessages('Username already exists')).toBe('Username already exists');
  });

  it('maps array detail to loc: msg lines', () => {
    const detail = [
      { loc: ['body', 'email'], msg: 'invalid email' },
      { loc: ['body', 'password'], msg: 'too short' },
    ];
    expect(extractValidationMessages(detail)).toBe(
      'body.email: invalid email\nbody.password: too short'
    );
  });

  it('returns null for non-array/non-string detail', () => {
    expect(extractValidationMessages({ code: 'X' })).toBeNull();
    expect(extractValidationMessages(null)).toBeNull();
    expect(extractValidationMessages(undefined)).toBeNull();
  });
});
