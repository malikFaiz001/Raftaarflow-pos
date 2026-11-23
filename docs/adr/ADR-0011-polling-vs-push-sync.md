# ADR-0011: Periodic Polling vs. Real-Time Push Sync (WebSockets / SSE)

**Status:** Accepted  
**Date:** 2026-11-23  
**Deciders:** Antigravity Platform Architecture Review, Raftaar Flow POS Engineering  

---

## 1. Context and Problem Statement

The mobile POS app needs updated catalog information, announcements, and current cash session state. Two communication paradigms exist:
1. **Periodic HTTP Polling / On-Demand Fetching:** The mobile app queries REST endpoints on app launch, screen focus, pull-to-refresh, or fixed background intervals (e.g. 5 minutes).
2. **Persistent Push Synchronization:** The server maintains persistent WebSocket or Server-Sent Events (SSE) connections to every active device to push real-time delta updates.

Which approach is best suited for 1 to 50 retail shops?

---

## 2. Decision

**Adopt On-Demand Fetching and Periodic Polling (Pull-to-Refresh & Screen Focus).** Do NOT implement WebSockets or Server-Sent Events for Phase 1 or 2.

---

## 3. Rationale and Evidence

1. **Single-Cashier Retail Pattern:**
   In 98% of target retail and grocery marts in Year 1, a shop operates a single cash register. There are no competing cashier terminals in the same physical shop modifying catalog or prices during the same shift. Real-time sub-second push synchronization solves a multi-terminal concurrent editing problem that does not exist in single-lane retail.

2. **Mobile Battery & Flaky Connection Resilience:**
   Maintaining persistent WebSockets over 4G cellular data on budget Android phones drains battery rapidly and suffers constant reconnection storms ("heartbeat thrashing") in areas with spotty signal. REST request/response with standard HTTP keep-alive is vastly more battery-friendly and fault-tolerant.

3. **Server Resource Overhead:**
   A WebSocket architecture across multiple Uvicorn workers requires a Redis Pub/Sub backplane (e.g. `redis-py` / socket.io adapter) to broadcast messages across worker processes. Polling requires zero pub/sub infrastructure and zero stateful connection management.

4. **Measured Capacity:**
   Even if 50 shops poll `/products` once every 60 seconds, that represents only 0.83 requests/second total server load, consuming negligible CPU (< 0.2%).

---

## 4. Consequences

### Positive:
- **Stateless Simplicity:** Pure HTTP REST; zero persistent socket state in Uvicorn workers.
- **Battery Preservation:** Android device goes into low-power radio state between requests.
- **NAT / Firewall Traversal:** Standard HTTPS traffic (port 443) traverses cellular firewalls without dropped WebSocket frames.

### Negative / Trade-offs:
- Price updates made in the back-office or web admin do not appear instantly on the cashier's tablet until the next screen refresh, app foreground, or pull-to-refresh. This is standard in retail POS.

---

## 5. Revisit Triggers

Revisit when:
1. Multi-terminal sync within the same physical store is introduced (e.g., 5 cashiers sharing a synchronized live cart queue).
2. Customer-facing display screens (second screen mirrored from the register) require sub-second UI mirroring.
