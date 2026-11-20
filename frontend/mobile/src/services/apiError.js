// src/services/apiError.js
// Centralized mapping of API failures to cashier-safe user messages.
//
// User-facing messages never contain URLs, hostnames, ports, stack traces,
// SQL errors, or backend exception details. Technical details are logged in
// development only and never include credentials or authorization headers.

export const API_USER_MESSAGES = {
  network: 'Unable to connect. Check your connection and try again.',
  timeout: 'The request took too long. Please try again.',
  401: 'Invalid username or password.',
  403: 'You are not permitted to perform this action.',
  404: 'The requested information could not be found.',
  409: 'This action conflicts with the current record. Refresh and try again.',
  422: 'Please check the information entered and try again.',
  429: 'Too many attempts. Please wait before trying again.',
  500: 'The service is temporarily unavailable. Please try again shortly.',
  502: 'The service is temporarily unavailable. Please try again shortly.',
  503: 'The service is temporarily unavailable. Please try again shortly.',
  504: 'The request took too long. Please try again.',
  default: 'Something went wrong. Please try again.',
};

export const isNetworkError = (error) => !error.response;
export const isTimeoutError = (error) => error.code === 'ECONNABORTED';

/**
 * Extract actionable validation feedback from FastAPI 422 detail without
 * exposing implementation internals.
 */
export const extractValidationMessages = (detail) => {
  if (typeof detail === 'string') {
    return detail;
  }
  if (Array.isArray(detail)) {
    return detail
      .map((err) => {
        const loc =
          err && Array.isArray(err.loc) ? err.loc.join('.') : String(err && err.loc ? err.loc : '');
        const msg = err && err.msg ? String(err.msg) : '';
        return loc ? loc + ': ' + msg : msg;
      })
      .filter(Boolean)
      .join('\n');
  }
  return null;
};

/**
 * Map an Axios error to a cashier-safe user message plus structured metadata.
 * Never returns URLs, hostnames, or raw backend text as the user message.
 */
export const mapApiError = (error) => {
  const status = error && error.response ? error.response.status : null;
  const code = error && error.code ? error.code : null;
  const isNetwork = isNetworkError(error);
  const isTimeout = isTimeoutError(error);

  let userMessage = API_USER_MESSAGES.default;
  let validationErrors = null;

  if (isTimeout) {
    userMessage = API_USER_MESSAGES.timeout;
  } else if (isNetwork) {
    userMessage = API_USER_MESSAGES.network;
  } else if (status === 422) {
    validationErrors = extractValidationMessages(error.response.data.detail);
    userMessage = validationErrors || API_USER_MESSAGES[422];
  } else if (Object.prototype.hasOwnProperty.call(API_USER_MESSAGES, status)) {
    userMessage = API_USER_MESSAGES[status];
  } else if (status >= 500) {
    userMessage = API_USER_MESSAGES[500];
  }

  // Development-only technical diagnostics. Credentials, headers and full URLs
  // are intentionally excluded from logs.
  if (typeof __DEV__ !== 'undefined' && __DEV__ && typeof console !== 'undefined') {
    const parts = ['[Raftaar Flow API] request failed:'];
    if (status) parts.push('HTTP ' + status);
    if (code) parts.push('code ' + code);
    if (error && error.message) parts.push('message ' + String(error.message).slice(0, 200));
    console.error(parts.join(' '));
  }

  return {
    userMessage,
    status,
    isNetwork,
    isTimeout,
    validationErrors,
  };
};
