# ADR-0009: Hardware Keychain vs. SQLite for Mobile Token and Sensitive Storage

**Status:** Accepted  
**Date:** 2026-11-23  
**Deciders:** Antigravity Mobile Architecture Review, Raftaar Flow POS Engineering  

---

## 1. Context and Problem Statement

Mobile POS terminals store sensitive credentials:
- JWT access tokens and refresh tokens.
- Cashier session credentials ("Remember Me" preferences).
- Device tenant identifiers.

Should these authentication artifacts be stored in an embedded database (SQLite / WatermelonDB), unencrypted AsyncStorage, or the Android OS Hardware Keystore / Keyring via `react-native-keychain`?

---

## 2. Decision

**Store all authentication tokens, refresh tokens, and cashier credentials exclusively in `react-native-keychain` (Android Keystore / EncryptedSharedPreferences).** 

Use SQLite or in-memory stores exclusively for non-sensitive public product catalogs and category metadata.

---

## 3. Rationale and Evidence

1. **Hardware-Backed Cryptographic Security:**
   `react-native-keychain` leverages Android's KeyStore provider, which stores encryption keys in hardware-backed secure enclaves (TEE / StrongBox) on modern Android devices. Even if an attacker gains root access to the device or extracts an ADB filesystem dump, private keys and tokens cannot be extracted in plaintext.

2. **OWASP Mobile Top 10 Compliance (M1: Insecure Data Storage):**
   Storing JWT tokens in unencrypted AsyncStorage or plain SQLite database files is a critical vulnerability. Plain SQLite files located in `/data/data/com.lumapos/databases/` can be read directly on rooted devices or via Android backup utilities.

3. **Token Payload Size:**
   JWT access and refresh tokens are compact (~500–800 bytes). Hardware Keystore APIs have throughput limits for large datasets, but are extraordinarily fast and optimal for small credential strings.

---

## 4. Consequences

### Positive:
- **Complete Protection Against Token Theft:** Satisfies strict retail PCI-DSS and OWASP Mobile standards.
- **Seamless Biometric / Lockscreen Integration:** Enables hardware-enforced authentication gates.
- **Clean Separation of Concerns:** Credential storage is completely decoupled from business data stores.

### Negative / Trade-offs:
- Keychain reads are asynchronous and slightly slower than synchronous memory lookups (~10–25ms on budget Android devices).
- App re-installation or clearing system credentials invalidates the Keystore key, requiring cashier re-login (which is correct security behavior).

---

## 5. Revisit Triggers

This decision is permanent for authentication credentials. SQLite will only be introduced for high-volume catalog caching (PROP-03), never for unencrypted credential storage.
