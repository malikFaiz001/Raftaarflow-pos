/* global globalThis */
/* eslint-disable no-bitwise */
// src/utils/uuid.js

/**
 * Generate an RFC 4122 version 4 compliant UUID using a cryptographically secure random source.
 * Strictly avoids non-cryptographic Math.random().
 * Supports Web Cryptography API (Hermes / React Native 0.74+), Node.js crypto, and typed arrays.
 * @returns {string} canonical UUIDv4 string
 */
export const generateUUIDv4 = () => {
  // 1. Direct standard Web Crypto randomUUID (Hermes, modern browser, Node.js 16+)
  if (
    typeof globalThis !== 'undefined' &&
    globalThis.crypto &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return globalThis.crypto.randomUUID();
  }

  // 2. Web Crypto getRandomValues
  const cryptoObj =
    typeof globalThis !== 'undefined' && globalThis.crypto
      ? globalThis.crypto
      : typeof window !== 'undefined' && window.crypto
      ? window.crypto
      : null;

  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    cryptoObj.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40; // RFC 4122 version 4
    bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC 4122 variant

    const hex = [];
    for (let i = 0; i < 16; i++) {
      hex.push(bytes[i].toString(16).padStart(2, '0'));
    }

    return [
      hex.slice(0, 4).join(''),
      hex.slice(4, 6).join(''),
      hex.slice(6, 8).join(''),
      hex.slice(8, 10).join(''),
      hex.slice(10, 16).join(''),
    ].join('-');
  }

  // 3. Node.js crypto fallback (used during Jest unit tests)
  try {
    const nodeCrypto = require('crypto');
    if (typeof nodeCrypto.randomUUID === 'function') {
      return nodeCrypto.randomUUID();
    }
    if (typeof nodeCrypto.randomBytes === 'function') {
      const bytes = nodeCrypto.randomBytes(16);
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      return [
        bytes.toString('hex', 0, 4),
        bytes.toString('hex', 4, 6),
        bytes.toString('hex', 6, 8),
        bytes.toString('hex', 8, 10),
        bytes.toString('hex', 10, 16),
      ].join('-');
    }
  } catch (_) {
    // Node crypto not available in pure browser/runtime without polyfill
  }

  throw new Error(
    'Cryptographically secure random source unavailable: globalThis.crypto.getRandomValues or randomUUID required.'
  );
};

export const generateUUID = generateUUIDv4;
