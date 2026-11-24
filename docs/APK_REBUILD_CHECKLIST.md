# Raftaar Flow POS — Production APK Rebuild & Verification Checklist

**Document:** `docs/APK_REBUILD_CHECKLIST.md`  
**Purpose:** Standard operating procedure for building, signing, and verifying the production Android Release APK.

---

## 1. Environment & Pre-requisites

- **Operating System:** Windows 10/11 or Linux
- **Java Development Kit:** JDK 17 (verified with `E:\Java\jdk-17.0.21+9`)
- **Android SDK:** Version 34+ (Build-tools 36.0.0 or 34.0.0)
- **Node.js:** v20+ / React Native 0.88.1
- **Upload Keystore:** `~/.gradle/gradle.properties` must contain:
  ```properties
  MYAPP_UPLOAD_STORE_FILE=lumapos-upload-key.keystore
  MYAPP_UPLOAD_KEY_ALIAS=lumapos-upload-alias
  MYAPP_UPLOAD_STORE_PASSWORD=***
  MYAPP_UPLOAD_KEY_PASSWORD=***
  ```

---

## 2. Rebuild Command Sequence

Run from project root (`E:\pos system by bitneks`):

```powershell
# 1. Clean previous build artifacts
cd frontend\mobile\android
.\gradlew.bat clean

# 2. Set mandatory production API origin
[System.Environment]::SetEnvironmentVariable('API_BASE_URL', 'https://theluma.tweenova.online', 'Process')

# 3. Assemble signed release APK
.\gradlew.bat assembleRelease
```

---

## 3. Verification Steps

```powershell
# 1. Check generated APK existence and size (~64-68 MB)
Get-Item app\build\outputs\apk\release\app-release.apk | Select-Object FullName, Length, LastWriteTime

# 2. Compute SHA-256 Checksum
Get-FileHash -Path app\build\outputs\apk\release\app-release.apk -Algorithm SHA256

# 3. Verify APK Signature Scheme v2
& "E:\Android\Sdk\build-tools\36.0.0\apksigner.bat" verify --verbose --print-certs app\build\outputs\apk\release\app-release.apk
# Expected Signer: CN=Raftaar Flow POS, OU=Android Release, O=Raftaar Flow, L=Rawalpindi, ST=Punjab, C=PK
# Expected SHA-256 Digest: dff5da7ce143f463a943ae944d461feb76942c50d74f55901158a1feeea5d576

# 4. Verify Embedded API Base URL inside release JS bundle
python -c "import zipfile; z = zipfile.ZipFile('app/build/outputs/apk/release/app-release.apk', 'r'); c = z.read('assets/index.android.bundle'); print('Has theluma:', b'https://theluma.tweenova.online' in c); print('Has 127.0.0.1:', b'127.0.0.1' in c)"
# Expected output:
# Has theluma: True
# Has 127.0.0.1: False
```

---

## 4. Device Installation Instructions

To install on a connected test device via ADB:

```powershell
# Update install preserving application data and Keychain
adb install -r -d app\build\outputs\apk\release\app-release.apk
```
