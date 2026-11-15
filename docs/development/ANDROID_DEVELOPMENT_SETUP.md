# Android Development Setup Record

**Updated:** 2026-11-15  
**Status:** Android Studio installation was not performed; the user elected to install manually. This record is a historical status summary, not an installation guide.

## Verified historical findings

- Node.js 24.13.0, npm 11.6.2 and Git 2.56.0.windows.4 were detected during earlier setup work.
- Android Studio installation was not completed in that phase. Android SDK, Platform Tools and ADB were not configured then.
- A later React Native preparation report records an SDK, ADB 1.0.41, Android API 37 / Build Tools 37.0.0 and Gradle wrapper 9.4.1. Treat these as historical observations and re-verify before use.
- Android Studio installer staging files were subsequently removed by explicit user authorization. No Android Studio installation was performed during that cleanup.
- A later NDK investigation identified an inconsistent SDK NDK state. Required NDK package `27.1.12297006` was not verified as correctly installed. Do not infer compatibility from another NDK directory.

## Security and machine-specific information

Earlier records contained machine paths, a private-network service address, and contact-like application data. Those values are intentionally omitted from this maintained setup summary. The historical setup report is excluded from the public repository by the root ignore policy and retained locally under `docs/archive/`.

## Current verification required

Before an Android build, verify Java 17, Android SDK package registration, the exact NDK `27.1.12297006`, platform/build tools, and an authorized physical device. The earlier NDK investigation found that the labeled NDK directory's `source.properties` identified a different beta version, while other NDK directories were incomplete. The SDK package registry state and repair outcome must be rechecked; no successful repair is asserted here.

Do not use the archived setup history as evidence that the current SDK is ready. Keep local SDK paths and machine-specific values out of committed documentation.
