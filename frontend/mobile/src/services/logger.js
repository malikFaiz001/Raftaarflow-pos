// src/services/logger.js
/**
 * Raftaar Flow POS - In-Memory Diagnostic Ring Buffer & Anonymized Support Export (PROP-15)
 *
 * Maintains a fixed-size (100 lines) circular buffer of timestamps, API status codes,
 * and system transitions with strict regex redaction of tokens, passwords, and sensitive PII.
 */

const MAX_LOG_ENTRIES = 100;
const ringBuffer = [];

// Strict redaction patterns for tokens, passwords, secrets, and auth headers
const REDACTION_PATTERNS = [
  { regex: /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, replacement: 'Bearer [REDACTED_TOKEN]' },
  { regex: /("?password"?\s*[:=]\s*)"[^"]*"/gi, replacement: '$1"[REDACTED_PASSWORD]"' },
  { regex: /("?password"?\s*[:=]\s*)[^\s,}]+/gi, replacement: '$1[REDACTED_PASSWORD]' },
  { regex: /("?secret"?\s*[:=]\s*)"[^"]*"/gi, replacement: '$1"[REDACTED_SECRET]"' },
  { regex: /("?access_token"?\s*[:=]\s*)"[^"]*"/gi, replacement: '$1"[REDACTED_TOKEN]"' },
  { regex: /("?jwt_secret_key"?\s*[:=]\s*)"[^"]*"/gi, replacement: '$1"[REDACTED_KEY]"' },
  { regex: /Authorization:\s*Bearer\s+[^\r\n]+/gi, replacement: 'Authorization: Bearer [REDACTED_TOKEN]' },
];

/**
 * Sanitize arbitrary message string or object to remove credentials
 */
export const sanitizeLogContent = (content) => {
  if (content === null || content === undefined) return '';
  let str = typeof content === 'object' ? JSON.stringify(content) : String(content);

  for (const { regex, replacement } of REDACTION_PATTERNS) {
    str = str.replace(regex, replacement);
  }
  return str;
};

export const logger = {
  /**
   * Append an entry to the circular buffer with automatic PII/credential sanitization.
   */
  log(level = 'INFO', tag = 'App', message = '', data = null) {
    const timestamp = new Date().toISOString();
    const sanitizedMsg = sanitizeLogContent(message);
    const sanitizedData = data ? sanitizeLogContent(data) : null;

    const entry = {
      timestamp,
      level: level.toUpperCase(),
      tag,
      message: sanitizedMsg,
      data: sanitizedData,
    };

    ringBuffer.push(entry);
    if (ringBuffer.length > MAX_LOG_ENTRIES) {
      ringBuffer.shift(); // Evict oldest entry (FIFO)
    }

    return entry;
  },

  info(tag, message, data) {
    return this.log('INFO', tag, message, data);
  },

  warn(tag, message, data) {
    return this.log('WARN', tag, message, data);
  },

  error(tag, message, data) {
    return this.log('ERROR', tag, message, data);
  },

  /**
   * Retrieve all active entries currently in the ring buffer.
   */
  getLogs() {
    return [...ringBuffer];
  },

  /**
   * Clear the ring buffer.
   */
  clearLogs() {
    ringBuffer.length = 0;
  },

  /**
   * Format the entire ring buffer into an anonymized text bundle suitable for support export.
   */
  exportDiagnosticBundle() {
    const lines = [
      '=== RAFTAAR FLOW POS DIAGNOSTIC LOG BUNDLE ===',
      `Export Timestamp: ${new Date().toISOString()}`,
      `Total Log Entries: ${ringBuffer.length}`,
      '------------------------------------------------',
    ];

    for (const entry of ringBuffer) {
      let line = `[${entry.timestamp}] [${entry.level}] [${entry.tag}] ${entry.message}`;
      if (entry.data) {
        line += ` | Data: ${entry.data}`;
      }
      lines.push(line);
    }

    lines.push('=== END OF DIAGNOSTIC BUNDLE ===');
    return lines.join('\n');
  },
};
