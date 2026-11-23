# ADR-0005: Single PostgreSQL Instance vs. Read Replicas and Multi-Node Replication

**Status:** Accepted / Recommended for Pilot & 1–50 Shops  
**Date:** 2026-11-23  
**Deciders:** Antigravity Platform Architecture Review, Raftaar Flow POS Engineering  

---

## 1. Context and Problem Statement

Raftaar Flow POS is targeted at small-to-medium retail and grocery shops in Pakistan (1 to 50 shops in Year 1). Each shop operates a single active checkout lane with ~300 transactions/day, up to ~2,000 product SKUs, and peak loads of 2–5 checkouts per second across the entire merchant cluster. The application stack runs on a single VPS (2 vCPU, 4 GB RAM) hosting Nginx, FastAPI (4 Uvicorn workers), and a local PostgreSQL instance.

Should Raftaar Flow POS introduce PostgreSQL read replicas, streaming replication, or multi-node clustering for Year 1?

---

## 2. Decision

**Maintain a single, properly tuned PostgreSQL instance on the host VPS.** Do NOT implement streaming replication or read replicas at this stage.

Instead, achieve resilience and operational safety through:
1. Automated daily physical database dumps (`pg_dump -Fc`).
2. Continuous Write-Ahead Log (WAL) archiving to off-site object storage (PROP-11).
3. Documented, measured Disaster Recovery procedures with RTO < 5 minutes and RPO < 1 hour (or seconds with WAL archiving).

---

## 3. Rationale and Evidence

1. **Measured Query Performance at Scale:**
   Benchmarking on a realistic dataset (2,009 products, 50,002 sales, 150,004 sale items, 100,040 stock movements) demonstrated sub-millisecond to sub-20ms execution times for all critical read queries:
   - Product search (SKU/name): 0.497 ms.
   - 30-day analytics aggregation: 18.967 ms.
   - Low-stock inventory alert: 0.464 ms.
   At 50 shops generating 15,000 total sales/day, the average write rate is ~0.17 writes/second, peaking at ~2.5 writes/second during rush hour. PostgreSQL on 2 vCPUs easily handles 1,000+ queries/second.

2. **Replication Lag and "Read-Your-Own-Writes" Pitfalls:**
   In POS operations, a cashier completing a sale or receiving stock immediately expects the inventory count and cash drawer totals to reflect that transaction. Asynchronous read replicas introduce replication lag (50ms–5000ms over network partitions). Routing reads to replicas would cause cashiers to see phantom un-updated stock or missing sales, triggering false duplicate checkouts.

3. **Operational Overhead for a Solo Operator:**
   Managing Patroni, Pgpool-II, split-brain failover, and quorum health checks on a 2-node cluster adds immense operational complexity. A failed replication slot can stall primary WAL cleanup and exhaust VPS disk space, causing catastrophic downtime.

---

## 4. Consequences

### Positive:
- **Zero Replication Lag:** Every read reflects committed transactions immediately (strong consistency).
- **Minimal Resource Footprint:** PostgreSQL shares VPS memory with FastAPI without cross-server network latency or duplicate buffer pools.
- **Extreme Architectural Simplicity:** Single point of management; zero failover race conditions.

### Negative / Trade-offs:
- VPS hardware failure requires spinning up a new cloud instance and restoring from the latest backup (RTO ~ 15–30 minutes without automated standby).
- Read spikes (e.g. bulk CSV report exports) share connection pool and I/O with checkout transactions.

---

## 5. Revisit Triggers

Revisit this decision and adopt streaming read replicas only when:
1. Active shop count exceeds 150 stores, or database write volume exceeds 50 continuous writes/second.
2. Reporting queries (analytical aggregations) consistently cause p99 checkout API latency to degrade beyond 200 ms.
3. SLA requirements mandate sub-minute High Availability (HA) automatic failover with multi-zone redundancy.
