# Project Context

## Objective

POS System by Bitneka is intended to provide point-of-sale capabilities. The eventual mobile and web application context is expected to be defined by the colleague's frontend and confirmed product requirements; those materials have not yet been received.

## Current known state

- The frontend is under development by a colleague and is expected to be provided through GitHub later.
- A React Native mobile client is present under `frontend/mobile`.
- The backend is planned as separate future work after the frontend repository is received and audited.
- The target for initial Android development is a physical Android phone.
- A disposable React Native device smoke test is an environment check only and is not POS functionality.

## Boundaries

- Do not invent or recreate the colleague's application, screens, workflows, API contracts, or existing behavior.
- Do not select backend, database, authentication, or deployment technologies before evidence and requirements are available.
- Do not create or modify databases, connect to production systems, or create a backend as part of environment setup.
- Keep temporary smoke-test code isolated under `sandbox/react-native-device-smoke-test`.
- Little Care is a separate project and out of scope.

## Confirmed versus pending

| Topic | Status |
|---|---|
| Project name | Confirmed: POS System by Bitneka |
| Android physical-device target | Confirmed |
| Mobile application and technology | React Native client present; product/backend contract still requires audit |
| Web/mobile feature parity | Pending product and repository review |
| Backend responsibilities and technology | Pending requirements and separate design |
| API contract and network environment | Pending |
| Authentication and authorization | Pending security and product decisions |
| Offline workflows and synchronization | Pending |
| Barcode, printer, USB and cash-drawer models | Pending exact hardware inventory and testing |
| React Native release and architecture | Pending frontend audit and compatibility check; Community CLI is the proposed smoke-test baseline only |
