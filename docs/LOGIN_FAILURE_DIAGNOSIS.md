# Raftaar Flow POS — Login Failure Diagnosis & Root Cause Analysis

**Document:** `docs/LOGIN_FAILURE_DIAGNOSIS.md`  
**Application:** Raftaar Flow POS (`com.lumapos`)  
**Target Environment:** Production (`https://theluma.tweenova.online`)  
**Date:** 2026-11-24  

---

## 1. Executive Summary & Root Cause Confirmation

The reported symptom on the installed Android release APK was that tapping the login button resulted in:
> *"unable to login, try again later"* (or *"Unable to connect. Check your connection and try again."*)

Through complete static source analysis, release APK bundle reverse-engineering, device-side network probes, and test execution, the root causes have been isolated:

### Primary Root Cause: Axios Error Transformation Discarded HTTP Response
1. **The Origin:** In `frontend/mobile/src/services/api.js` (lines 89–119), the centralized Axios response interceptor intercepted backend errors and transformed them into `new Error(mapped.userMessage)`.
2. **The Defect:** The transformed `Error` object discarded Axios's original `error.response` property.
3. **The Cascade:** When `LoginScreen.jsx` caught the rejection in `handleLogin()` (lines 79–87) and invoked `mapApiError(err)`, `isNetworkError(err)` evaluated `!error.response`. Because `response` had been stripped by the interceptor, **every failure** (HTTP 401 Wrong Password, HTTP 429 Account Locked, HTTP 503 Server Busy) collapsed into `isNetwork = true`.
4. **The User-Facing String:** As a result, the user never saw "Invalid username or password" or lockout remaining times; instead, they always received the fallback network failure string: `"Unable to connect. Check your connection and try again."`
5. **Secondary Visual Blocker:** Theme hydration in earlier builds caused card header text and labels to render with white text on a white card background, rendering error descriptions and labels unreadable.

---

## 2. Ranked Root-Cause Analysis (Evidence-Based)

| Rank | Potential Cause | Finding & Evidence | Status |
|:---:|---|---|:---:|
| **1** | **Axios Interceptor Discarding Response (Double-Mapping)** | In `src/services/api.js`, `new Error(mapped.userMessage)` lacked `.response`. Any HTTP 401/429/503 from the backend collapsed into a generic connection error. | **CONFIRMED & FIXED** |
| **2** | **Dark Mode Text-on-Surface Contrast Glitch** | In `src/screens/LoginScreen.jsx`, `isDark` fallback resulted in white card background with white text (`#F8FAFC`), giving the appearance of a broken or hung login screen. | **CONFIRMED & FIXED** |
| **3** | **Network Reachability on Phone (Cellular vs Wi-Fi)** | Device-side `nc -w 8 theluma.tweenova.online 443` and HTTPS curls to `/health` and `/ready` returned HTTP 200 on local Wi-Fi. However, if phone switched to cellular or captive portal, TCP/TLS handshake failed. | **VERIFIED ON WI-FI; PENDING OWNER CELLULAR TEST** |
| **4** | **Database Account Lockout (5 Failed Attempts)** | Backend rate-limiting in `login_attempts` table locks accounts for 120 seconds after 5 consecutive failures. Previously collapsed into generic connection error instead of showing countdown. | **CONFIRMED & FIXED (Now shows countdown)** |
| **5** | **Incorrect Embedded API Base URL** | Verified inside `assets/index.android.bundle`: origin is strictly `https://theluma.tweenova.online`. No `localhost`, `10.0.2.2`, or `127.0.0.1` present in release bundle. | **EXCLUDED (URL is correct)** |
| **6** | **Android Cleartext / Network Security Config** | `AndroidManifest.xml` enforces HTTPS; `network_security_config.xml` permits system CAs; Let's Encrypt CA is trusted by Android 15. | **EXCLUDED** |

---

## 3. What Was Fixed in Code

1. **`frontend/mobile/src/services/api.js`:**
   - Preserved `error.response`, `error.status`, `error.config`, `error.isNetwork`, `error.isTimeout`, `error.validationErrors`, and `error.data` on the rejected `Error` instance.
2. **`frontend/mobile/src/services/apiError.js`:**
   - Added distinct, explicit user-facing states for all failure conditions:
     - **Cannot reach server:** `"Cannot reach server. Please check your internet connection and try again."`
     - **Server busy:** `"Server is currently busy. Please wait a moment and try again."` (or with retry delay)
     - **Wrong credentials:** `"Invalid username or password. Please verify your credentials."`
     - **Account locked:** `"Account is temporarily locked due to failed attempts. Please wait before trying again."` (dynamically renders remaining seconds)
     - **App update required:** `"App update required. Please update Raftaar Flow POS to continue."`
3. **`frontend/mobile/src/screens/LoginScreen.jsx`:**
   - Header updated to **"Sign In to Raftaar Flow"**.
   - Button updated to **"Sign In →"**.
   - Footer link updated to **"New business? Register your shop →"**.
   - Replaced fragile inline lockout calculation with structured `retryAfterSeconds` from `mapApiError`.
4. **Automated Mobile Tests:**
   - `frontend/mobile/__tests__/apiInterceptor.test.ts`: Added tests verifying that HTTP 401, 429, timeouts, and network failures retain their status and response payloads.
   - `frontend/mobile/__tests__/apiError.test.ts`: Added unit tests verifying each of the 5 distinct user message states.

---

## 4. Production API Base URL Verification

- **Configured Origin:** `https://theluma.tweenova.online`
- **Versioned API Base URL:** `https://theluma.tweenova.online/api/v1`
- **Login Endpoint:** `https://theluma.tweenova.online/api/v1/auth/login`
- **Verification Method:** Extracted and scanned `assets/index.android.bundle` from `app-release.apk`:
  - `https://theluma.tweenova.online` matches at byte offset 211075.
  - Zero occurrences of `127.0.0.1`, `10.0.2.2`, or internal development ports.

---

## 5. Owner Copy-Paste Diagnostic Checklist

Run these commands to confirm server status, reachability, and device behavior:

### A. VPS Server Checks (Run on Production Host)
```bash
# 1. Verify API service status and recent journal logs
sudo systemctl status lumapos-api --no-pager
sudo journalctl -u lumapos-api -n 50 --no-pager

# 2. Verify Nginx configuration and error logs
sudo nginx -t
sudo tail -n 50 /var/log/nginx/error.log
sudo tail -n 50 /var/log/nginx/access.log | grep -E "auth/login|health|ready"

# 3. Test local backend loopback
curl -i http://127.0.0.1:8000/health
curl -i http://127.0.0.1:8000/ready

# 4. Check TLS Certificate validity
echo | openssl s_client -servername theluma.tweenova.online -connect 127.0.0.1:443 2>/dev/null | openssl x509 -noout -dates
```

### B. Network & Client Checks (From Laptop / Workstation)
```bash
# 1. Test public health and readiness
curl -i https://theluma.tweenova.online/health
curl -i https://theluma.tweenova.online/ready

# 2. Verify public login route method rejection (should return 405 Method Not Allowed)
curl -i https://theluma.tweenova.online/api/v1/auth/login
```

### C. Android Phone Checks (Via ADB or Phone Browser)
```bash
# 1. Open phone browser and navigate to:
# https://theluma.tweenova.online/health
# Expected: {"status":"healthy"}

# 2. Check live logcat filtered for Raftaar Flow POS
adb logcat -c
adb logcat -v time | grep -iE "lumapos|ReactNative|apiError|OkHttp"
```
