# ADR-0007: Pilot Online-First Architecture vs. Offline-First Synchronization

**Status:** Accepted (Owner Directed for Phase 1 Pilot)  
**Date:** 2026-11-23  
**Deciders:** Project Owner, Raftaar Flow POS Engineering  

---

## 1. Context and Problem Statement

Retail POS operations in developing markets face intermittent cellular data and power cuts. Two primary architectural patterns exist:
1. **Online-First:** All transactional state mutations (sales, stock deductions, cash movements) execute directly on the centralized server via atomic HTTP API calls. Devices cache catalog data locally for fast display and maintain an emergency retry outbox for transient drops.
2. **Offline-First:** The POS terminal is a fully autonomous database node that commits sales locally without network access, asynchronously syncing with a central server via conflict-resolution algorithms (CRDTs, two-way delta sync).

Which architecture is appropriate for the Raftaar Flow POS Phase 1 Pilot?

---

## 2. Decision

**Adopt an Online-First architecture for the Phase 1 Pilot**, backed by deterministic client-side idempotency keys, request retries with exponential backoff, and local memory caching of product catalogs.

Full offline autonomous selling with background delta reconciliation is deferred to Phase 3 (PROP-03 / PROP-06).

---

## 3. Rationale and Evidence

1. **Inventory Consistency and Oversell Prevention:**
   Grocery marts frequently sell items with limited stock (e.g., last unit of baby formula or bulk rice). In an offline-first system, two terminals or a cashier and a receiving stock clerk operating offline can independently deplete or adjust the same inventory, causing stock-count divergence and overselling. Online-first guarantees that ADR-0004 trusted functions and PostgreSQL `SELECT ... FOR UPDATE` locks evaluate true real-time inventory.

2. **Cash Drawer Reconciliation (CASH-01):**
   Cash session floats, pay-ins, and pay-outs must balance strictly against physical cash. Offline-first creates ambiguous session ownership across terminal app re-installs or multi-device scenarios.

3. **Engineering Complexity and Pilot Time-to-Market:**
   Building a rock-solid distributed multi-master replication engine (handling clock skew, schema migrations across offline devices, tombstones, and split-brain resolution) requires months of engineering and introduces severe financial risk. Online-first with idempotency keys provides 100% financial integrity on day one.

4. **Network Reality Mitigation:**
   Field measurements show 4G connectivity in urban retail environments experiences transient latency spikes (1–3s) rather than permanent multi-day disconnects. A 10-second mobile HTTP timeout combined with deterministic idempotency keys (`IdempotencyService`) allows the mobile app to safely retry interrupted checkouts without risking double-charging or stock miscounts.

---

## 4. Consequences

### Positive:
- **Absolute Financial Integrity:** Centralized PostgreSQL enforces check constraints, non-negative stock, and audit immutability.
- **Zero Conflict Resolution Code:** No merge conflicts, no divergent sales numbers, no phantom refunds.
- **Simplified Client:** The React Native client remains lightweight and stable.

### Negative / Trade-offs:
- If the cellular connection drops completely, the register cannot finalize checkouts until connectivity resumes.
- Cashiers must wait for server HTTP round-trip (measured ~150–350ms on mobile data) during checkout.

---

## 5. Revisit Triggers

Revisit and implement full offline autonomous checkout when:
1. Pilot merchant feedback proves that cellular outages last > 30 consecutive minutes during active peak store hours.
2. Merchants demand multi-terminal lanes within a single store with local LAN peer-to-peer syncing.
