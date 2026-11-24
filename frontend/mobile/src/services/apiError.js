// src/services/apiError.js
// Centralized mapping of API failures to cashier-safe user messages.
//
// User-facing messages never contain URLs, hostnames, ports, stack traces,
// SQL errors, or backend exception details. Technical details are logged in
// development only and never include credentials or authorization headers.

export const API_USER_MESSAGES = {
  network: 'Cannot reach server. Please check your internet connection and try again.',
  timeout: 'The request took too long. Please try again.',
  serverBusy: 'Server is currently busy. Please wait a moment and try again.',
  wrongCredentials: 'Invalid username or password. Please verify your credentials.',
  accountLocked: 'Account is temporarily locked due to failed attempts. Please wait before trying again.',
  updateRequired: 'App update required. Please update Raftaar Flow POS to continue.',
  401: 'Invalid username or password. Please verify your credentials.',
  403: 'You are not permitted to perform this action.',
  404: 'The requested information could not be found.',
  409: 'This action conflicts with the current record. Refresh and try again.',
  422: 'Please check the information entered and try again.',
  426: 'App update required. Please update Raftaar Flow POS to continue.',
  429: 'Account is temporarily locked due to failed attempts. Please wait before trying again.',
  500: 'The service is temporarily unavailable. Please try again shortly.',
  502: 'Server is currently busy. Please wait a moment and try again.',
  503: 'Server is currently busy. Please wait a moment and try again.',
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
  let retryAfterSeconds = null;

  if (error?.response?.headers?.['retry-after']) {
    const parsed = parseInt(error.response.headers['retry-after'], 10);
    if (!isNaN(parsed) && parsed > 0) retryAfterSeconds = parsed;
  }
  if (!retryAfterSeconds && error?.response?.data?.detail?.retry_after_seconds) {
    const parsed = Number(error.response.data.detail.retry_after_seconds);
    if (!isNaN(parsed) && parsed > 0) retryAfterSeconds = parsed;
  }

  if (isTimeout) {
    userMessage = API_USER_MESSAGES.timeout;
  } else if (isNetwork) {
    userMessage = API_USER_MESSAGES.network;
  } else if (status === 401) {
    userMessage = API_USER_MESSAGES.wrongCredentials;
  } else if (
    status === 426 ||
    error?.response?.data?.detail === 'upgrade_required' ||
    error?.response?.data?.code === 'UPGRADE_REQUIRED' ||
    error?.response?.headers?.['x-upgrade-required'] === 'true'
  ) {
    userMessage = API_USER_MESSAGES.updateRequired;
  } else if (status === 429) {
    userMessage = retryAfterSeconds
      ? `Account is temporarily locked. Please try again in ${retryAfterSeconds} seconds.`
      : API_USER_MESSAGES.accountLocked;
  } else if (status === 502 || status === 503) {
    userMessage = retryAfterSeconds
      ? `Server is currently busy. Please try again in ${retryAfterSeconds} seconds.`
      : API_USER_MESSAGES.serverBusy;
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
    retryAfterSeconds,
    validationErrors,
  };
};
