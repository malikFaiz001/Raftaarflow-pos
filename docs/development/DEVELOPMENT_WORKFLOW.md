# Development Workflow

## Repository onboarding

1. Receive the colleague's repository location and access through the approved channel.
2. Perform a read-only audit first: identify repository root, branch and working-tree state, framework/tool versions, application structure, scripts, tests, API usage, and existing design conventions. Do not expose secrets while inspecting configuration.
3. Read this documentation and the repository's own contributor instructions before proposing changes.
4. Preserve the colleague's history and behavior. Do not initialize a replacement repository or clone an unprovided repository.

## Branch and Git workflow

- Inspect branch and working-tree status before work.
- Make changes only on an explicitly agreed working branch.
- Keep changes focused and reviewable; describe affected files and validation.
- Never commit, push, merge, or publish without explicit permission.

## Frontend/backend integration

- Agree on API contract, environments, authentication, error handling and ownership before integration.
- Use non-production endpoints and test data for development.
- Do not access or modify production databases without explicit authorization.
- Record unresolved contract decisions; do not infer schemas or endpoints.

## API and regression testing

- Use documented local/test environments and safe test data.
- Run the relevant existing test suite after code changes; report commands and outcomes.
- Verify web behavior remains intact when adding mobile/API integration.
- Keep hardware integration checks on approved physical devices and test accessories.

## Mobile testing

- Use the physical Android phone for initial device verification.
- Verify ADB authorization, build/install/launch, logs and Fast Refresh with the isolated smoke test before product work.
- Do not install emulator system images or create virtual devices in this setup phase.
- Test barcode, printer, USB and cash drawer only with confirmed target models and safe test transactions.

## Documentation and deployment

- Update documentation when verified architecture, setup, requirements or workflows change.
- Record significant decisions and distinguish evidence from assumptions.
- Require explicit deployment/publishing approval; environment verification is not release approval.

## Removing the temporary smoke test

The smoke test is disposable and must remain isolated at `sandbox/react-native-device-smoke-test`. To remove it later, first verify that exact directory is the disposable smoke-test project, close Metro/IDE processes using it, then manually delete only that directory after explicit approval. Do not delete it automatically. Removing that directory removes the test app source and local dependencies; Android Studio, the SDK, Platform Tools, user-level environment settings, and global Gradle caches under `E:\Gradle` remain. Do not clean those shared tools/caches as part of smoke-test removal.
