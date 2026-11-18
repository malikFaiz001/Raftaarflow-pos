# Raftaar Flow

Raftaar Flow is a point-of-sale application workspace. The current mobile client is a React Native application; backend implementation is future work.

## Workspace layout

```text
frontend/mobile/  React Native application, Android and iOS native projects
backend/          Reserved for future backend work
docs/             Architecture, development, requirements and archived records
```

The mobile application currently contains Register, Inventory, Analysis, Categories and Profile screens. Its API contract and backend implementation require confirmation. Barcode scanning, printing, USB, cash-drawer, camera and offline support are not established by this source tree and require device/peripheral validation.

## Development

Use Node.js and npm compatible with the versions in `frontend/mobile/package.json` and its lockfile. See [development documentation](docs/development/) and [architecture](docs/architecture/ARCHITECTURE.md). Never commit signing keys, local SDK configuration, credentials or machine-specific endpoints.

## Repository boundary

This root repository contains the current workspace snapshot. The former nested mobile Git history is backed up outside this workspace and is intentionally not imported. No commit or push is authorized by this preparation.
