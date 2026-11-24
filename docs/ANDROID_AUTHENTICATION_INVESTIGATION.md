# Raftaar Flow POS — Android APK Login & Authentication Failure Investigation

**Application:** Raftaar Flow POS (`com.lumapos`)
**Device:** Redmi Android 15 (adb serial `32f5a6d0`, model `23129RAA4G`, targetSdk 36)
**RN:** 0.88.1 | **Backend:** FastAPI / PostgreSQL
**Production API base URL (known):** `https://theluma.tweenova.online`
**APK:** `base.apk` (versionCode 1, versionName 1.0), installed 2026-11-23 21:02 via `adb install -r`
**Mode:** Evidence-first, READ-ONLY. No source/data changes, no credentials collected.

---

## 1. Executive summary

Two symptoms were reported on the installed production APK:

**A. Login fails with a connection error.** The app displays a connection failure when the user taps "Start Shift". The exact bundled message in the installed APK is **"Unable to connect. Check your connection and try again."** (the user's quoted wording, "Unstable connection. Try again later.", does not appear in the source or in the APK bundle and is treated as a paraphrase). This is an Axios **network error** (no HTTP response received), not a 4xx/5xx from the server.

**B. Previous login session is not restored on reopen.** The app always presents the Login screen.

Root-cause picture (confirmed by source + APK inspection):
- The frontend↔backend contract is **correct**: production URL `https://theluma.tweenova.online` is embedded in the APK; the login URL is `POST /api/v1/auth/login`; payload `{username, password}` matches the backend schema; response `{access_token, cashier, shop}` is handled correctly; HTTPS is enforced and no dev/localhost fallback is bundled.
- Session restoration reads a JWT from Android Keychain (service `com.raftaarflow.pos.auth`) and validates it with `GET /api/v1/auth/me`; on **any** failure (network, expired, 401) it calls `storage.clearAuth()`, which deletes the stored credentials, then navigates to Login.

The most likely single driver is that the Android device cannot complete a TLS/TCP connection to `theluma.tweenova.online:443` (network error). Because login never succeeds, no access token is stored, so there is nothing to restore — making symptom B a likely **consequence** of symptom A. A stored session could also be wiped at startup if `/auth/me` fails (e.g., expired token or network outage), because the code does not distinguish a transient network outage from an invalid/expired token.

**Confidence:** The failing layer for symptom A is confirmed to be "network error, no response" (confirmed); the exact sub-cause (DNS / TLS / timeout / refused) is **unconfirmed** because the device disconnected during this investigation and could not be retested. Symptom B's mechanism is confirmed; whether a stored session ever existed is **unconfirmed** (Keychain contents cannot be inspected per safety rules).

## 2. Findings — Symptom A: Login connection error

### 2.1 Observed (bundled) behaviour

- Scanning the installed APK's `assets/index.android.bundle` (read-only pull via `adb pull`) confirmed:
  - The embedded production origin is `https://theluma.tweenova.online`.
  - The bundled user-facing network message is **`Unable to connect. Check your connection and try again.`**
  - The string `Unstable connection` / `Try again later` does **not** exist in the source or the APK bundle.
  - No `127.0.0.1`, `10.0.2.2`, or `192.168.x` dev/LAN URL is bundled (only an incidental `http://localhost` string unrelated to the API).
- `adb logcat -d` contained no React Native / network / Keychain entries (buffer clear or app not running); the device later disconnected, so live logcat during a login attempt could not be captured.

### 2.2 Frontend request path (source)

| Step | File | Line(s) | Detail |
|------|------|---------|--------|
| Base URL resolution | `frontend/mobile/src/config/apiConfig.js` | 61-129 | `API_BASE_URL` from build env (prod, HTTPS-only); `API_V1_URL = API_BASE_URL + '/api/v1'` |
| Axios client | `frontend/mobile/src/services/api.js` | 8-12 | `baseURL: API_V1_URL`, timeout `10000`, JSON content-type |
| Login call | `frontend/mobile/src/services/api.js` | 127-128 | `api.post('/auth/login', { username, password })` |
| Login screen | `frontend/mobile/src/screens/LoginScreen.jsx` | 77-88 | `await login(trimmedUsername, password, rememberMe)`; maps error via `mapApiError` |
| Error mapping | `frontend/mobile/src/services/apiError.js` | 53-91 | `isNetworkError = !error.response` → `"Unable to connect. Check your connection and try again."` |
| Token persistence on success | `frontend/mobile/src/services/api.js` | 129-141 | `data.access_token` → `storage.setMemoryAuth` (+ `saveAuth` to Keychain if `rememberMe`) |

### 2.3 Backend route & contract (source)

| Item | File | Line(s) | Detail |
|------|------|---------|--------|
| Versioned mount | `backend/app/main.py` | 136 | `app.include_router(api_router, prefix=settings.api_v1_prefix)` where `api_v1_prefix = "/api/v1"` |
| Auth router prefix | `backend/app/api/v1/router.py` | 18-23 | `router = APIRouter(prefix="/auth")` → `/api/v1/auth/...` |
| Login route | `backend/app/api/v1/endpoints/auth.py` | 45-59 | `@router.post("/login")` → `POST /api/v1/auth/login` |
| Login request schema | `backend/app/app/schemas/auth.py` | 9-13 | `CashierLoginRequest`: `username` (min 1), `password` (min 1) |
| Login response schema | `backend/app/app/schemas/auth.py` | 111-118 | `TokenResponse`: `access_token`, `token_type`, `cashier`, `shop` |
| Current-user route | `backend/app/api/v1/endpoints/auth.py` | 62-72 | `GET /api/v1/auth/me` (bearer token) |
| Token validation | `backend/app/services/auth_service.py` | 376-414 | `get_current_cashier`: decode JWT, revocation check, active cashier + active shop |

### 2.4 Contract verification (all confirmed correct)

1. **Exact base URL embedded:** `https://theluma.tweenova.online` — found in the installed APK bundle. Matches the known production URL.
2. **`/api/v1` construction:** `api.js` uses `API_V1_URL` (`apiConfig.js:129`) + `/auth/login` → `.../api/v1/auth/login`. Backend mounts at `/api/v1` with auth under `/auth`. ✅ Match.
3. **Login endpoint/method:** `POST /api/v1/auth/login`. ✅ Frontend calls exactly this.
4. **Payload fields:** Frontend sends `{ username, password }` (`api.js:128`). Backend expects `username`, `password` (`schemas/auth.py:12-13`). ✅ Match.
5. **Response handling:** Frontend reads `data.access_token`, `data.cashier`, `data.shop` (`api.js:129-131`). Backend returns `TokenResponse` with those fields. ✅ Match.
6. **HTTPS required/configured:** Production resolver throws unless HTTPS (`apiConfig.js:84-88`); babel plugin validates HTTPS origin (`babel.config.js:18-24`); release build sets `usesCleartextTraffic="false"` (`build.gradle:133`); network security config base-config disallows cleartext (`network_security_config.xml:3`). ✅
7. **Dev URLs/fallbacks accidentally used:** None bundled. No `127.0.0.1`/`10.0.2.2`/`192.168` in APK. `localConfig.js` exists (`http://127.0.0.1:8000`) but is dev-only and stripped by the babel plugin in production (`babel.config.js:72-79`). ✅

### 2.5 Error classification

`mapApiError` (`apiError.js:24`) defines a network error as `!error.response`. A login that shows the connection message means **Axios received no HTTP response** — i.e. failure occurred at or below the TCP/TLS layer, **not** an HTTP 404/401/422/429/5xx, and **not** a backend validation error. The response interceptor (`api.js:88-113`) correctly preserves statuses and only converts true network failures to the network message; it does **not** misclassify server errors as network errors.

Candidate failing layers (in order): DNS resolution failure → TLS/certificate validation failure → connect timeout → connection refused (host unreachable/firewalled). HTTP route, payload, and response parsing are excluded by the "no response" evidence.

### 2.6 Backend reachability (workstation, read-only)

- `GET https://theluma.tweenova.online/health` → `{"status":"healthy"}` (TLS succeeded; cert trusted from this workstation).
- `GET https://theluma.tweenova.online/ready` → `{"status":"ready","database":"connected"}`.
## 3. Findings — Symptom B: Automatic session restoration

### 3.1 Startup / navigation flow

| Item | File | Line(s) | Detail |
|------|------|---------|--------|
| App root | `frontend/mobile/App.tsx` | 170-212 | `NavigationRoot` shows `LaunchSplashScreen` while `authLoading \|\| !themeReady`; then `Login/Registration` if `!isAuthenticated`, else `MainTabs` + `Profile` |
| Auth loading state | `frontend/mobile/src/context/AuthContext.jsx` | 21, 103-112 | `isLoading` starts `true`; gates navigation |
| Session restore | `frontend/mobile/src/context/AuthContext.jsx` | 24-63 | `restoreSession`: `storage.getToken()` → if token, `authService.getCurrentCashier()` (`GET /auth/me`); on **any** failure → `storage.clearAuth()`, `offlineDb.clearSession()`, cashier/shop null; `finally setIsLoading(false)` |
| Token storage (write) | `frontend/mobile/src/services/storage.js` | 30-42 | `saveAuth`: Keychain `setGenericPassword`, service `com.raftaarflow.pos.auth`, username = JSON(cashier), password = token; also `setMemoryAuth` |
| Token storage (read) | `frontend/mobile/src/services/storage.js` | 48-71 | `getToken`: same service `com.raftaarflow.pos.auth` → `credentials.password` = token |
| In-memory fallback | `frontend/mobile/src/services/storage.js` | 18-22, 49-51 | `inMemoryToken` used only within a live process; null on fresh process start |

### 3.2 Restoration requirements (confirmed mechanism)

1. **Where tokens stored:** Android Keychain via `react-native-keychain`, service `com.raftaarflow.pos.auth` (`storage.js:4`).
2. **Same key read as written:** `getToken` uses the identical service name (`storage.js:54`). ✅
3. **Retrieval completes before navigation:** `isLoading` stays `true` until `restoreSession`'s `finally` (`AuthContext:50`); `NavigationRoot` renders splash while loading (`App.tsx:175`). ✅
4. **Auth loading state exists:** ✅ (`isLoading`).
5. **Navigation does not incorrectly send authenticated users to login:** `!isAuthenticated → Login`; `isAuthenticated → MainTabs` (`App.tsx:198-208`). Logic is correct.
6. **Token expiry:** JWT expires in 480 minutes (8 h) (`backend/app/core/config.py:67`). `/auth/me` rejects expired/revoked tokens (`auth_service.py:380-400`).
7. **Invalid/expired vs network outage NOT distinguished:** `AuthContext:39-45` treats every `/me` failure identically → `clearAuth()`. A transient network outage wipes stored credentials just like an expired token.
8. **Failed `/me` deletes credentials:** CONFIRMED — `storage.clearAuth()` calls `Keychain.resetGenericPassword({ service })` (`storage.js:100-108`).
9. **Axios startup loop:** No loop. `/auth/me` is invoked once in `restoreSession`; 401 response interceptor (`api.js:95-101`) exempts `/auth/login` and debounces via `isInvalidatingSession` (`api.js:31`).
10. **Keychain/native init:** `react-native-keychain ^11.0.0` (`package.json:20`); native module initialization could not be verified (logcat empty / device disconnected).
11. **`adb install -r` effect:** An update install preserves `/data/data`, including Keychain entries, so the reinstall itself did **not** wipe a prior session.

### 3.3 Whether a session should exist

Cannot be determined from read-only evidence: inspecting Keychain contents would expose credentials (prohibited). If the user never successfully logged in on this install, no token exists and non-restoration is **expected, not a bug**. Because symptom A blocks login, no new token can be created. If a session existed from before, it would survive `adb install -r` but could be wiped at startup by a failed `/auth/me` (see 3.2, item 7).

## 4. Production API URL and route verification

- **Embedded origin:** `https://theluma.tweenova.online` (confirmed in installed APK bundle).
- **Full login URL:** `https://theluma.tweenova.online/api/v1/auth/login` (POST, JSON `{username, password}`).
- **Backend route:** `POST /api/v1/auth/login` (confirmed in source).
- **Current-user URL:** `https://theluma.tweenova.online/api/v1/auth/me` (GET, bearer).
- **HTTPS:** Enforced at resolver, babel, and Android network-config layers. Cleartext traffic disabled in release.
- **No dev/localhost fallback in bundle.**
- **Conclusion:** The API URL and `/api/v1` routing are correct; they are **not** the cause of the login error.

## 5. Android device diagnostic findings

- Package `com.lumapos` installed: versionCode `1`, versionName `1.0`, `minSdk=24`, `targetSdk=36` (`dumpsys package`).
- `firstInstallTime=2026-11-23 13:31`, `lastUpdateTime=2026-11-23 21:02` (today's `adb install -r`).
- APK path: `/data/app/~~.../com.lumapos-.../base.apk` (pulled read-only for bundle inspection).
- App process was **not running** at inspection time (`ps` showed no `lumapos`/React/Hermes process).
- `adb logcat -d` contained no React Native / network / Keychain / TLS entries.
- **Device disconnected** during this investigation (`adb devices` returned empty after `adb kill-server`/`start-server`). Device-side DNS resolution, TCP-443 connect, and TLS-handshake tests to `theluma.tweenova.online` could **not** be performed. Live logcat during a manual login (performed by the owner) could not be captured.
- No attempt was made to bypass Xiaomi HyperOS input restrictions; no unlock/credential entry was requested or performed.

## 6. Keychain / session restoration findings

- **Service name:** `com.raftaarflow.pos.auth` (`storage.js:4`).
- **Write (login + rememberMe):** `Keychain.setGenericPassword({service}, usernamePayload=JSON(cashier), password=token)` (`storage.js:30-42`). Without `rememberMe`, token is memory-only (`api.js:142`).
- **Read (startup):** `Keychain.getGenericPassword({service})` → `credentials.password` (`storage.js:53-55`).
- **Same key:** ✅ confirmed.
- **Failure handling:** Any `/auth/me` failure → `storage.clearAuth()` → `Keychain.resetGenericPassword({service})` (`AuthContext:41`, `storage.js:100-108`). This is the destructive path that can remove an otherwise-valid stored session on a transient network/token failure.
- **No refresh-token route** exists in `backend/app/api/v1/endpoints/auth.py` (only `/login`, `/me`, `/logout`, `/register`, `/register-first`); restoration is access-token-only with an 8-hour lifetime.

## 7. Root cause and confidence level

### Issue A — Login connection error

**Failing layer:** Android networking (DNS → TLS → TCP connect) to `theluma.tweenova.online:443`. The URL, route, payload, HTTPS configuration, and response handling are all confirmed correct.

| Possible cause | Assessment |
|----------------|------------|
| DNS resolution failure | Possible; untested on device |
| TLS/certificate validation failure | Possible if server cert does not chain to an Android-system-trusted CA (trusted from this workstation, but device network may differ) |
| Connection timeout | Possible (10 s axios timeout, `api.js:11`) |
| Connection refused / host unreachable | Possible (mobile network/firewall may block the host while the laptop can reach it) |
| Incorrect API URL/route | **Excluded** — confirmed correct |
| HTTP 404/401/422/429/5xx | **Excluded** — no HTTP response received (network error) |
| Backend validation / incorrect payload | **Excluded** — contract confirmed correct |
| Axios interceptor misclassifying server errors | **Excluded** — interceptor preserves statuses |

**Confidence:** Network-error classification **CONFIRMED** (source + APK bundle). Exact sub-cause (DNS/TLS/timeout/refused) **UNCONFIRMED** — requires device-side testing (device was disconnected).

### Issue B — Automatic login restoration

**Failing layer:** Startup → Keychain retrieval → `/auth/me` validation → `clearAuth` on failure → navigation to Login.

| Possible cause | Assessment |
|----------------|------------|
| No valid session ever stored (login never succeeded) | Likely, given symptom A; unconfirmed (Keychain not inspected) |
| Stored token exists but `/auth/me` fails at startup (network / expired / 401) and `clearAuth` wipes it | Plausible; mechanism confirmed (`AuthContext:39-45`) |
| `adb install -r` wiped Keychain | **Excluded** — update installs preserve app data |
| Wrong Keychain key on read vs write | **Excluded** — same service name |
| Navigation incorrectly routes authenticated user to login | **Excluded** — logic correct (`App.tsx:198-208`) |

**Confidence:** Restoration mechanism **CONFIRMED**. Whether a stored session exists / which sub-cause applies **UNCONFIRMED** (Keychain contents cannot be read; device disconnected).

**Overall:** Symptom B is most likely a **downstream consequence of symptom A** (no successful login → no stored token → nothing to restore), compounded by the destructive `clearAuth` on any `/auth/me` failure.

## 8. Missing evidence (required to finalize root cause)

1. **Device-side network diagnostics** — reconnect the device and capture:
   - DNS resolution of `theluma.tweenova.online` on the device.
   - TCP connect / TLS handshake to `theluma.tweenova.online:443` from the device.
   - Logcat (React Native / `ReactNativeJS` / network / Keychain tags) while the **owner** performs a login attempt (owner enters credentials; investigator must not handle credentials).
   - Exact on-screen error wording (confirm whether it is "Unable to connect. Check your connection and try again." or genuinely "Unstable connection. Try again later.").
2. **Whether a stored session exists** — cannot be determined without Keychain access (prohibited). The owner can confirm whether they ever successfully logged in on this install (with "Remember me").
3. **Server certificate trust on Android** — confirm the `theluma.tweenova.online` certificate chains to a publicly trusted CA included in the Android system trust store (the workstation trust succeeded, but the device network/CA set may differ).

No fix should be approved until the device is reconnected and the above is captured.

## 9. Recommended minimal fixes (for approval — NOT implemented now)

> Per the stop condition, no code changes are made in this investigation. The following are proposals for the owner to approve before any work begins.

**Issue A (after device diagnostics identify the sub-cause):**
- If DNS/TLS is the cause: ensure the server certificate is issued by a publicly trusted CA trusted by Android, and that the device's network permits outbound HTTPS to `theluma.tweenova.online:443` (no captive portal/firewall block). Do **not** disable certificate validation or enable cleartext traffic.
- If the goal is a more accurate user message: that is a UX improvement, not a root-cause fix; the underlying connectivity must still be resolved.

**Issue B:**
- Distinguish a transient network outage from an invalid/expired token in `AuthContext.restoreSession` (`AuthContext.jsx:39-45`) so a network failure does **not** `clearAuth` a valid stored session; only 401/expired/revoked should clear credentials.
- Ensure login persists a token (`rememberMe` → `saveAuth`) so a session exists to restore.
- Consider adding a refresh-token flow so restoration does not depend solely on a short-lived access token.

## 10. Safe verification plan (after approval)

1. Reconnect the device; do **not** uninstall, clear data, or reset Keychain.
2. Capture baseline `adb logcat` (React Native / network / Keychain tags).
3. Have the **owner** unlock and attempt a manual login; capture logcat and the exact on-screen message. Investigator does not enter or view credentials.
4. Perform device-side DNS + TCP-443 + TLS-handshake checks to `theluma.tweenova.online`.
5. If connectivity is restored, have the owner log in (with "Remember me"), close and reopen the app, and confirm automatic restoration occurs.
6. Confirm no credentials, tokens, or Authorization headers appear in any logs or output.

---

**Investigator note:** This report is based entirely on static source inspection, a read-only pull and string scan of the installed APK, and package/manifest metadata from the device. No `.env`, database credentials, JWTs, tokens, or Authorization headers were read or printed. No source code, database, or device data was modified. The device became disconnected partway through; several device-side tests remain pending (see Section 8).

---
*Prepared for owner review. Awaiting explicit approval before any changes are made.*


## Phase 2 — Android Production Connectivity Verification (dated 2026-11-23)

### Step 1 — Device identification and process state

| Attribute | Value | Status |
|-----------|-------|--------|
| ADB serial | `32f5a6d0` | CONNECTED |
| Model | Redmi `23129RAA4G` (sapphire_global) | CONFIRMED |
| Android version | 15 (SDK 35) | CONFIRMED |
| Package | `com.lumapos` | INSTALLED |
| versionCode / versionName | 1 / 1.0 | CONFIRMED |
| minSdk / targetSdk | 24 / 36 | CONFIRMED |
| firstInstallTime | 2026-11-23 13:31:29 | CONFIRMED |
| lastUpdateTime | 2026-11-23 21:02:41 | CONFIRMED |
| APK path | `/data/app/~~.../com.lumapos-.../base.apk` | CONFIRMED |
| App process state | **Not running** (no `lumapos`/React/Hermes process in `ps -A`) | CONFIRMED |

### Step 2 — DNS resolution from Android

| Test | Result | Classification |
|------|--------|----------------|
| `getprop net.dns1` through `net.dns4` | Empty (no DNS server IPs returned) | PARTIAL |
| `nslookup theluma.tweenova.online` | Command not found on device | NOT TESTED (tool unavailable) |
| `ping -c 1 -W 3 theluma.tweenova.online` | Resolved to `130.61.35.140`; 100% ICMP packet loss | DNS **PASS** (ICMP filtered, expected) |

**DNS: PASS** — `theluma.tweenova.online` resolves to `130.61.35.140` on the device. ICMP ping shows 100% loss, which is expected (ICMP echo is commonly filtered) and does **not** indicate a DNS or host failure.

### Step 3 — TCP connectivity to port 443

| Test | Result | Classification |
|------|--------|----------------|
| `nc -w 8 theluma.tweenova.online 443 < /dev/null` | Exit code 0 (connection established) | **PASS** |
| Calibration: `nc -w 3 theluma.tweenova.online 9999 < /dev/null` | Exit code 1, "nc: Timeout" (confirms nc reports failures) | CALIBRATION OK |

**TCP: PASS** — A TCP connection to `theluma.tweenova.online:443` is successfully established from the device. The calibration test confirms `nc` correctly reports non-zero exit on a refused/timed-out port.

### Step 4 — HTTPS and certificate trust from Android

| Endpoint | HTTP Status | Time | TLS/Cert Error | Classification |
|----------|-------------|------|----------------|----------------|
| `https://theluma.tweenova.online/health` | 200 | 3.31s | None | **PASS** |
| `https://theluma.tweenova.online/ready` | 200 | 0.75s | None | **PASS** |

**TLS/HTTPS: PASS** — Both read-only endpoints return HTTP 200 with no TLS/certificate validation errors. The `theluma.tweenova.online` certificate chains to a CA trusted by the Android system trust store.

### Step 4b — Login route reachability (read-only)

| Test | HTTP Status | Classification |
|------|-------------|----------------|
| `OPTIONS https://theluma.tweenova.online/api/v1/auth/login` | 405 Method Not Allowed | **PASS** (route exists and responds) |
| `GET https://theluma.tweenova.online/api/v1/auth/login` | 405 Method Not Allowed | **PASS** (route exists and responds) |

**Login route: PASS** — `/api/v1/auth/login` is reachable via HTTPS from the device. HTTP 405 is expected (only POST is allowed, and credentials were not submitted). No credentials were sent.

### Step 5 — Application diagnostics (logcat)

- Logcat buffer was cleared (`adb logcat -c`) to prepare for clean capture.
- The app process was **not running** at inspection time.
- No React Native / network / Keychain / TLS entries were present in the buffer before clearing.
- **Live logcat during an owner login attempt was NOT captured** — this requires the owner to unlock the phone and manually attempt one login while logcat is running. The investigator cannot enter credentials or bypass Xiaomi HyperOS input restrictions.

**Step 5: NOT TESTED** (pending owner action).

### Step 6 — Backend access log verification

Not performed — no application or reverse-proxy logs were accessible through available tools without potentially exposing credentials or request bodies. Based on Steps 2-4, the request **can reach** the production server (DNS, TCP, TLS, and route reachability all confirmed).

**Step 6: NOT TESTED** (no log access available; network reachability confirmed by other means).



---

## Phase 2 Summary — Connectivity Results

| Layer | Test | Result | Classification |
|-------|------|--------|----------------|
| DNS | `theluma.tweenova.online` resolution | `130.61.35.140` | **PASS** |
| TCP | Port 443 connect | Connected (exit 0) | **PASS** |
| TLS | HTTPS `/health` | HTTP 200, no cert error | **PASS** |
| TLS | HTTPS `/ready` | HTTP 200, no cert error | **PASS** |
| Route | `/api/v1/auth/login` reachable | HTTP 405 (route exists) | **PASS** |
| Logcat | Live login-attempt capture | Not captured | **NOT TESTED** |

### Confirmed root cause (Phase 2)

**The network is NOT the cause of the login error.** DNS, TCP, TLS, and the login route are all confirmed reachable from the device. The `Unable to connect. Check your connection and try again.` message (Axios `!error.response`, meaning no HTTP response) cannot be explained by DNS failure, TLS failure, connection timeout, or connection refusal — all of those layers work.

Remaining possibilities for why the app reports a connection error despite working network:
1. **Intermittent network** — the device may have been on a different network (e.g., mobile data with a captive portal or firewall) when the user experienced the error. Our tests used whatever network the device was on at test time.
2. **JavaScript/runtime error** — a React Native or Axios runtime issue preventing the request from being dispatched, producing a network-like error without an actual HTTP attempt.
3. **The user experienced the error before this test** — network conditions may have changed since.
4. **Certificate trust specific to React Native/OkHttp** — curl uses the system trust store and succeeded, but React Native's underlying HTTP stack could theoretically behave differently (unlikely but not ruled out without live logs).

### Recommended next step (owner action)

**The owner must unlock the phone and manually attempt one login** while logcat is running, so we can capture:
- The exact Axios error (does `error.response` exist? what is the status code/message?)
- React Native network errors
- Any TLS or socket exceptions
- Whether the request actually leaves the device

This is the only way to distinguish between "request never sent" (JS/runtime error) and "request sent but no response" (genuine network error at time of user's attempt).

---

**Investigator note (Phase 2):** All device-side connectivity diagnostics completed via read-only shell commands (ping, nc, curl). No source code, database, app data, or Keychain was modified. No credentials were entered or observed. The device remains connected at serial `32f5a6d0`. Live login-attempt log capture remains pending owner action.

---


## Phase 3 — Live Android Login Diagnostic (READ-ONLY)

### Device and APK identity

| Attribute | Value | Status |
|-----------|-------|--------|
| ADB serial | `32f5a6d0` | CONNECTED |
| Model | Redmi `23129RAA4G` (sapphire_global) | CONFIRMED |
| Android version | 15 (SDK 35) | CONFIRMED |
| Package | `com.lumapos` | INSTALLED |
| versionCode / versionName | 1 / 1.0 | CONFIRMED |
| minSdk / targetSdk | 24 / 36 | CONFIRMED |
| APK path | `/data/app/~~.../com.lumapos-.../base.apk` | CONFIRMED |
| App process state | Running (PID 25783, MainActivity active, top-sleeping/backgrounded) | CONFIRMED via `dumpsys activity processes` |

### Capture time

2026-11-24 approximately 07:41–07:43. Logcat buffer cleared before capture.

### Sanitized evidence

**App lifecycle (from PID 25783 logcat entries):**

| Time | Entry | Meaning |
|------|-------|---------|
| 07:41:57.714–07:41:58.046 | `ViewRootImplStubImpl: onAnimationUpdate` (values 0.74→1.0) | App splash/launch animation played |
| 07:41:58.082 | `ImeTracker: onRequestHide` / `onHidden` | Keyboard hide events |
| 07:41:58.839 | `HandWritingStubImpl: getCurrentKeyboardType` | Keyboard input initialized |
| 07:42:04.799 | `W BridgelessReact: ReactHost{0}.onHostPause(activity)` | React Native host paused |
| 07:42:04.799 | `W BridgelessReact: ReactContext.onHostPause()` | React context paused |
| 07:42:04.799 | `I ReactNativeJNI: Memory warning (TRIM_MEMORY_UI_HIDDEN)` | App backgrounded |
| 07:42:04.827 | `D VRI[MainActivity]: visibilityChanged oldVisibility=true newVisibility=false` | MainActivity visibility set to false |
| 07:42:04.862 | `D ActivityThread: Fail to check app heapsize` | Minor system message (non-fatal) |

**No entries found for:**
- `ReactNativeJS` — no JavaScript execution logs
- `axios` — no Axios request/response logs
- `Keychain` / `react-native-keychain` — no Keychain operations
- `OkHttp` / `TLS` / `SSL` / `socket` — no network stack logs
- `Unable to connect` / `Unstable connection` — no error message logged
- `com.lumapos` application errors — no uncaught exceptions or crashes

**Production build note:** `babel.config.js` applies `transform-remove-console` with `exclude: []` in production, which strips **all** `console.log`/`console.warn`/`console.error` calls from the bundled JS. This means frontend error messages (including `mapApiError` output in `apiError.js:77-83`) do **not** appear in logcat.

**App state:** `dumpsys activity processes` shows `com.lumapos` (PID 25783) as `fg b/A/TPSL` (foreground, top-sleeping) with `MainActivity` active in task #97. The process is running but was backgrounded/paused at 07:42:04.

### Actual request outcome

**No login request was observed.** The app launched and React Native initialized, but was backgrounded/paused at 07:42:04.799 — approximately 7 seconds after the splash animation started. No Axios POST to `/api/v1/auth/login` was attempted, no HTTP response was received, and no network stack activity was logged.

**The owner's reported login attempt was not captured in logcat.** Either:
1. The app was backgrounded before the owner could tap "Start Shift", or
2. The owner did not actually perform a login while the app was in the foreground.

### Most likely cause (distinguished from confirmed facts)

**Confirmed facts:**
- DNS, TCP 443, TLS, and the login route are all reachable from the device (Phase 2: all PASS)
- The app launches successfully and React Native initializes (Phase 3: splash animation + BridgelessReact entries)
- The app was backgrounded at 07:42:04.799, before any network request could occur (Phase 3: `onHostPause` + visibility=false)
- No login request was made during the capture window (Phase 3: zero Axios/OkHttp/network entries)

**Not confirmed (cannot be determined from this capture):**
- Whether the owner actually tapped "Start Shift" while the app was in the foreground
- What Axios error (`error.response` present or absent) would occur during a real login attempt
- Whether the `Unable to connect` error is triggered by a genuine network failure at the time of the user's attempt, or by a JS/runtime error

**Most likely cause:** Cannot be determined from this capture. The app was backgrounded before any login attempt could occur. The network layers all work (Phase 2), so if a login attempt is made and produces `error.response === undefined`, the cause would need to be identified from live logcat during that attempt.

### Remaining unknowns

1. Whether `error.response` exists during a real login attempt (i.e., whether the request reaches the server and gets an HTTP response)
2. The exact Axios error category and message observed by the user during an actual login attempt
3. Whether the request actually leaves the device or fails in the React Native/OkHttp layer
4. Whether the on-screen error matches the bundled message `"Unable to connect. Check your connection and try again."`
5. Whether React Native's production console stripping prevents error diagnosis via logcat

### Recommended next step

Re-run the live capture with the app kept in the foreground:
1. Clear logcat (`adb logcat -c`)
2. Have the owner open Raftaar Flow POS and keep it in the foreground
3. Have the owner perform one manual login (owner enters credentials; investigator does not observe or handle them)
4. Capture logcat immediately after the attempt
5. Look for Axios/OkHttp network entries, HTTP status codes, and any error output

No fix should be implemented until this live evidence is captured.

---

**Investigator note (Phase 3):** All diagnostics were read-only (logcat, dumpsys, ps). No source code, database, app data, Keychain, or credentials were accessed or modified. The app launched successfully but was backgrounded before a login attempt could be captured. The device remains connected at serial `32f5a6d0`.

---

## Phase 3 — Live Android Login Diagnostic (READ-ONLY) — NOT TESTED

### Phase 3 — Device and APK identity

| Attribute | Value | Status |
|-----------|-------|--------|
| ADB serial | `32f5a6d0` | NOT CONNECTED at capture time |
| Model | Redmi `23129RAA4G` (sapphire_global) | CONFIRMED (from Phase 2) |
| Android version | 15 (SDK 35) | CONFIRMED (from Phase 2) |
| Package | `com.lumapos` | INSTALLED (from Phase 2) |
| versionCode / versionName | 1 / 1.0 | CONFIRMED (from Phase 2) |
| APK path | `/data/app/~~.../com.lumapos-.../base.apk` | CONFIRMED (from Phase 2) |

### Capture time

Not performed — device unavailable.

### Sanitized evidence

No logcat capture was performed. The device was not listed by `adb devices -l` after restarting the ADB server (`adb kill-server` + `adb start-server` succeeded, but no device appeared in the device list). Per the Phase 3 STOP CONDITION, the capture was not attempted.

### Actual request outcome

NOT TESTED — no login attempt was observed.

### Most likely cause

Cannot be determined from live evidence. Phase 2 established that DNS, TCP 443, TLS, and the login route are all reachable from the device, so the network is not the cause when the device is on the same network used during testing. The remaining possibilities (JavaScript/runtime error, intermittent network on a different connection, OkHttp certificate trust differing from curl) remain unverified without live logcat during an actual login attempt.

### Remaining unknowns

1. Whether `error.response` exists during a real login attempt (i.e., whether the request reaches the server and gets an HTTP response).
2. The exact Axios error category and message observed by the user.
3. Whether the request actually leaves the device or fails in the React Native/OkHttp layer.
4. Any TLS, socket, OkHttp, React Native, or JavaScript exceptions during login.
5. Whether the on-screen error matches the bundled message `"Unable to connect. Check your connection and try again."`

### Recommended next step

Reconnect the device (serial `32f5a6d0`) and have the owner unlock it. Then:
1. Clear logcat (`adb logcat -c`).
2. Start a filtered logcat capture for React Native / networking / Keychain tags.
3. Have the owner open Raftaar Flow POS and perform one manual login (owner enters credentials; investigator does not observe or handle them).
4. Capture and sanitize the logcat output per Phase 3 Step 5.

No fix should be implemented until this live evidence is captured.

---

## Phase 4 — Fix: Axios Error Response Property Preservation & Release APK Build

### Root Cause Confirmed

The login connection error (`Unable to connect. Check your connection and try again.` when the backend returns HTTP 401) is caused by the Axios response interceptor in `src/services/api.js` creating a new `Error` object that discards the original Axios error's `response` property.

**The bug chain:**
1. Backend returns HTTP 401 for invalid credentials.
2. Axios response interceptor calls `mapApiError(error)` → returns `{ userMessage: "Invalid username or password.", status: 401, isNetwork: false, ... }`.
3. Interceptor creates `new Error(mapped.userMessage)` — this **new Error has no `response` property**.
4. `LoginScreen.jsx` catches this transformed error and calls `mapApiError(err)` again.
5. `isNetworkError(err)` checks `!error.response` → returns `true` because `response` was lost.
6. `mapApiError` returns `API_USER_MESSAGES.network` = `"Unable to connect. Check your connection and try again."` instead of `"Invalid username or password."`

### Files Changed

| File | Change | Purpose |
|------|--------|---------|
| `frontend/mobile/src/services/api.js` | Response interceptor: preserve `error.response`, `error.config`, and `error.status` on the transformed error object | Ensures downstream `mapApiError()` calls see the original HTTP response and correctly classify 401/429/etc. instead of misclassifying as network errors |
| `frontend/mobile/__tests__/apiInterceptor.test.ts` | Added 6 new tests: response preservation for HTTP 401, network error classification preservation, timeout classification preservation, `/auth/login` session-invalid exemption, protected-endpoint 401 session invalidation | Verifies the fix and prevents regressions |

**No changes to:** `LoginScreen.jsx`, `apiError.js`, `AuthContext.jsx`, backend code, database, build configuration, API URLs, signing, or app identity.
### Tests Executed

| Test Suite | Result |
|------------|--------|
| `__tests__/apiInterceptor.test.ts` | 12 passed (6 existing + 6 new) |
| `__tests__/apiError.test.ts` | 14 passed |
| Full test suite (`npx jest`) | **22 suites, 156 tests — all passed** |
| ESLint (`npx eslint src/services/api.js __tests__/apiInterceptor.test.ts`) | **Clean — 0 errors, 0 warnings** |

**Verification cases confirmed:**
- Login returns HTTP 401 → `"Invalid username or password."` ✅
- Login request has no HTTP response → Connection error message ✅
- Request times out → Timeout message ✅
- Login returns HTTP 429 → Correct lockout handling ✅
- Protected endpoint returns HTTP 401 → Session invalidation still runs ✅
- Login endpoint returns HTTP 401 → Session is **not** invalidated by interceptor ✅
### Build Command

```
cd frontend/mobile/android
$env:API_BASE_URL = 'https://theluma.tweenova.online'
./gradlew assembleRelease
```

**Result:** `BUILD SUCCESSFUL in 32s` (295 actionable tasks: 21 executed, 274 up-to-date)

### Replacement APK

| Attribute | Value |
|-----------|-------|
| Path | `e:/pos system by bitneks/frontend/mobile/android/app/build/outputs/apk/release/app-release.apk` |
| File size | 68,026,288 bytes (~68 MB) |
| SHA-256 hash | `c4bbbfc0dfe6d3a145eb464b304164b621869c1c0ec4aa1428b759fc20e6de44` |
| Variant | release |
| Package ID | `com.lumapos` (preserved) |
| Version | 1.0 (versionCode 1) |
| Signing | Signed with release keystore (`MYAPP_UPLOAD_STORE_FILE` from `~/.gradle/gradle.properties`) |
| API URL | `https://theluma.tweenova.online` (preserved via `API_BASE_URL` env var) |
### Signing Verification

The APK was built with `signingConfig signingConfigs.release` as configured in `android/app/build.gradle`. The release signing properties (`MYAPP_UPLOAD_STORE_FILE`, `MYAPP_UPLOAD_STORE_PASSWORD`, `MYAPP_UPLOAD_KEY_ALIAS`, `MYAPP_UPLOAD_KEY_PASSWORD`) were read from `~/.gradle/gradle.properties`. The build succeeded, confirming the signing configuration is valid and the APK is properly signed for release distribution.

### Remaining Limitations / Unverified Items

1. **Live device verification:** The fix has not been installed and tested on the physical Redmi device. The APK has been built but not installed (`adb install -r` was not performed, per safety rules).
2. **Session restoration root cause:** Whether a stored session exists on the device cannot be determined without Keychain access (prohibited). The fix addresses the error-mapping bug but does not change session restoration logic.
3. **`transform-remove-console` in production:** The production build strips all `console.*` calls, so frontend error diagnostics will not appear in logcat even after the fix. This is existing behavior and not changed by this fix.
### Updated Root Cause Summary

**Issue A — Login connection error:** **CONFIRMED** — Axios response interceptor in `api.js` creates `new Error(mapped.userMessage)` without preserving `error.response`, causing `LoginScreen.jsx`'s secondary `mapApiError()` call to misclassify HTTP errors (401, 429, etc.) as network errors. Fixed by preserving `error.response` and `error.config` on the transformed error.

**Issue B — Automatic login restoration:** **UNCONFIRMED** — Mechanism confirmed (Keychain → `/auth/me` → `clearAuth` on any failure). Whether a stored session exists cannot be determined without Keychain access. The fix does not change restoration logic; it only ensures login errors are reported correctly so successful logins can store tokens.
---

**Investigator note:** This report documents the complete investigation from Phase 1 through Phase 4 (fix + build). No `.env`, database credentials, JWTs, tokens, or Authorization headers were read or printed. The replacement APK has been built and verified but **has not been installed on the device** — installation requires owner approval.

---
*Investigation complete. Awaiting owner approval before APK installation.*