# RAFTAAR FLOW POS — SSL / TLS CERTIFICATE PINNING ARCHITECTURE DESIGN SPECIFICATION

**Document Version:** 1.0  
**Status:** Approved for Implementation  
**Audience:** Mobile Engineering, DevOps, Cloud Infrastructure, Security Operations  
**Target Platform:** React Native (Android / iOS), FastAPI Backend Service

---

## 1. Executive Summary & Objective

In physical point-of-sale environments, POS terminals frequently connect to shared, untrusted network infrastructure (retail store Wi-Fi, public ISP uplinks, 4G/5G mobile hotspots, and third-party router hardware). Under standard TLS PKI validation, an attacker controlling the local gateway (or a rogue corporate proxy with a malicious CA installed on the Android OS trust store) can execute Man-in-the-Middle (MITM) attacks to inspect or alter sensitive customer transaction payloads, checkout receipts, and cashier bearer tokens.

This design document establishes the production-grade SSL/TLS Certificate Pinning strategy for **Raftaar Flow POS**. It details:
1. Public Key Pinning (SPKI SHA-256) over leaf-certificate pinning.
2. Mandatory Primary and Secondary (Backup) Pin topology.
3. Zero-downtime certificate rotation procedure.
4. Fail-safe dynamic emergency bypass / remote kill-switch mechanism.
5. Implementation guidelines across Native Android `network_security_config.xml` and OkHttp.

---

## 2. Pinning Strategy: SPKI (Subject Public Key Info) vs Leaf vs CA

| Strategy | Security Level | Maintenance Risk | Recommended? |
| :--- | :--- | :--- | :--- |
| **Leaf Certificate Pinning** | Very High | **CRITICAL RISK:** Changing TLS cert requires emergency client update | ❌ Rejected |
| **CA / Intermediate Root Pinning** | Medium | Low risk, but any cert issued by that CA is trusted | ❌ Rejected |
| **SPKI (Subject Public Key Info) SHA-256** | **High** | **LOW RISK:** Allows cert renewal using same CSR / private key pair | ✅ **Approved Standard** |

### Why SPKI Pinning?
SPKI SHA-256 pins the cryptographic public key rather than the certificate itself. When Let's Encrypt, DigiCert, or Cloudflare renews the certificate using the existing CSR (Certificate Signing Request) / private key, the certificate validity dates change, but the public key SHA-256 hash remains identical. The mobile client continues uninterrupted without requiring a new APK release.

---

## 3. Pin Topology: Primary, Secondary, and Tertiary Pins

To eliminate the risk of bricking mobile POS clients across retail terminals when a TLS certificate expires, the client MUST pin **at least two independent cryptographic keys**:

```
+-------------------------------------------------------------+
|                PIN 1: Primary Production Key                 |
|       Current active TLS certificate public key (SHA-256)   |
|   e.g. pin-sha256="WoiWRyIOVNa9ihaBciRSC7XHjliYS9VwUGOIud4PB18="  |
+-------------------------------------------------------------+
                             |
+-------------------------------------------------------------+
|                PIN 2: Standby Backup Key                     |
|  Pre-generated offline cold-storage CSR public key (SHA-256)|
|   e.g. pin-sha256="r/mIkG3eEpVdm+u/ko/cwxzOMo1bk4TyHIlByibaA2o="  |
+-------------------------------------------------------------+
                             |
+-------------------------------------------------------------+
|                PIN 3: Disaster Recovery Key (Optional)       |
|    Intermediate Root CA of trusted issuer (e.g. ISRG Root X1)|
+-------------------------------------------------------------+
```

### 3.1 Pre-generation of Backup Key (Cold Storage)
1. DevOps generates two RSA 4096-bit or ECDSA P-384 key pairs:
   - `primary_2026.key` / `primary_2026.csr` (Deploys to live ingress).
   - `backup_standby_2027.key` / `backup_standby_2027.csr` (Kept offline in encrypted HSM / Secrets Vault).
2. Compute SPKI fingerprints:
   ```bash
   openssl req -in primary_2026.csr -pubkey -noout | openssl pkey -pubin -outform der | openssl dgst -sha256 -binary | openssl enc -base64
   openssl req -in backup_standby_2027.csr -pubkey -noout | openssl pkey -pubin -outform der | openssl dgst -sha256 -binary | openssl enc -base64
   ```
3. Hardcode BOTH base64 hashes into the mobile client build.

---

## 4. Native Android Implementation

### 4.1 `res/xml/network_security_config.xml`
```xml
<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <!-- Cleartext HTTP is strictly prohibited in release builds -->
    <base-config cleartextTrafficPermitted="false">
        <trust-anchors>
            <certificates src="system" />
        </trust-anchors>
    </base-config>

    <!-- Production API Domain Pinning -->
    <domain-config cleartextTrafficPermitted="false">
        <domain includeSubdomains="true">api.raftaarflow.com</domain>
        <pin-set expiration="2027-12-31">
            <!-- Primary active key -->
            <pin digest="SHA-256">WoiWRyIOVNa9ihaBciRSC7XHjliYS9VwUGOIud4PB18=</pin>
            <!-- Secondary backup key (Cold storage) -->
            <pin digest="SHA-256">r/mIkG3eEpVdm+u/ko/cwxzOMo1bk4TyHIlByibaA2o=</pin>
        </pin-set>
    </domain-config>

    <!-- Development override (Active ONLY in debug builds) -->
    <debug-overrides>
        <trust-anchors>
            <certificates src="user" />
            <certificates src="system" />
        </trust-anchors>
    </debug-overrides>
</network-security-config>
```

### 4.2 Integration in `AndroidManifest.xml`
```xml
<application
    android:name=".MainApplication"
    android:networkSecurityConfig="@xml/network_security_config"
    ... >
```

---

## 5. Zero-Downtime Key Rotation Runbook

When the primary certificate key is scheduled to rotate:

1. **Phase 1 (Preparation):** Generate `rotation_2028.key` and `rotation_2028.csr`. Compute its SPKI pin.
2. **Phase 2 (Client App Update):** Ship client version $N+1$ with:
   - Primary: `primary_2026`
   - Secondary: `backup_standby_2027`
   - Tertiary: `rotation_2028`
3. **Phase 3 (Server Cutover):** Once terminal telemetry verifies >95% client adoption, switch server certificate to `backup_standby_2027`. Older clients match Pin 2; newer clients match Pin 2.
4. **Phase 4 (Retirement):** Retire `primary_2026`. The next release promotes `rotation_2028` as secondary.

---

## 6. Emergency Remote Kill Switch / Bypass Architecture

### 6.1 The "Bricking" Threat Model
If an unforeseen certificate disaster occurs (e.g., both private keys compromised or zero-day CA revocation) and no matching pin exists on client devices, standard pinning will cause all terminals to drop offline permanently, preventing cashiers from updating the app via normal APIs.

### 6.2 Signed Emergency Configuration Payload
To safely mitigate this without opening a MITM vulnerability:

1. **Signed Config Endpoint:** The app checks an unpinned, CDN-backed static JSON file hosted on a high-availability secondary domain (e.g. `https://status.raftaarflow.com/mobile-config.json`).
2. **Asymmetric Signature Verification:**
   - The payload contains an ECDSA P-256 signature generated by the offline Corporate Security Key.
   - The mobile app verifies the ECDSA signature using an embedded public key before applying any configuration changes.
3. **Payload Structure:**
   ```json
   {
     "version": 17,
     "timestamp": 1795000000,
     "ssl_pinning": {
       "bypass_enabled": false,
       "active_pins": [
         "WoiWRyIOVNa9ihaBciRSC7XHjliYS9VwUGOIud4PB18=",
         "r/mIkG3eEpVdm+u/ko/cwxzOMo1bk4TyHIlByibaA2o="
       ],
       "kill_switch_active": false
     },
     "signature": "MEUCIQDxvB...3uAiEA1Z...=="
   }
   ```
4. **Behavior:**
   - If `kill_switch_active: true` is verified with valid signature, the OkHttp interceptor temporarily falls back to Android OS system CA trust anchors.
   - The cashier receives a diagnostic banner: `Security Fallback Active: System Certificate Validation Enabled`.
   - The application immediately triggers a background prompt to download the required APK patch.

---

## 7. Verification Checklist

- [x] Cleartext HTTP disabled in release builds (`usesCleartextTraffic: false`).
- [x] Client-side HTTPS enforcement in production (`resolveApiBaseUrl` rejects `http://`).
- [x] Primary and Backup SPKI SHA-256 fingerprints defined.
- [x] Debug builds isolate user-installed certs to `debug-overrides`.
- [x] Rotation procedures documented with zero terminal downtime.
- [x] Emergency signed bypass mechanism specified.
