# Architecture

This document records boundaries and principles, not a backend implementation specification. The React Native mobile client is present under `frontend/mobile`; backend architecture remains undecided.

## Proposed separation

- **Web frontend:** existing colleague-owned implementation, technology and architecture pending inspection. Preserve its behavior; do not replace or duplicate it.
- **Mobile application:** existing React Native client under `frontend/mobile`, with Android and iOS projects. Preserve its behavior during future integration.
- **Backend/API:** separate future responsibility. Framework, hosting, API style, and ownership are pending.
- **Database:** technology, schema, migrations and operational ownership are pending. No database work is authorized by this foundation document.

## Integration principles

- Establish API contracts from verified backend requirements and the mobile client's actual data needs.
- Keep transport and persistence boundaries explicit; do not couple UI components to undocumented backend assumptions.
- Define environment-specific service endpoints without embedding credentials or secrets.
- Verify authentication, authorization, token storage, session expiry and least privilege before implementation.
- Treat TLS, error handling, retries, idempotency, and observability as design questions to resolve with the backend contract.

## Offline operation

Offline behavior is unconfirmed. Before implementation, define which workflows may operate without a network, what data can be stored locally, conflict resolution, retry behavior, retention, and protection of locally stored business/customer data. Do not assume offline writes are safe or supported.

## Hardware integration boundaries

Hardware adapters should be isolated from POS screens and business rules. Compatibility depends on exact scanner, printer, USB, Bluetooth and cash-drawer models, Android versions, protocols, vendor SDKs, and permissions. Validate those details on target devices before selecting libraries. A cash drawer may be attached through a printer, but this is unverified for the target equipment.
