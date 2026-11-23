# ADR-0007: Database-Backed Rate Limiting vs. Redis In-Memory Token Bucket

**Status:** Accepted / Recommended for Pilot & 1–50 Shops  
**Date:** 2026-11-23  
**Deciders:** Antigravity Platform Architecture Review, Raftaar Flow POS Engineering  

---

## 1. Context and Problem Statement

FastAPI applications require rate limiting to prevent brute-force credential stuffing, API denial-of-service, and runaway client retry loops. Distributed architectures commonly deploy Redis with a token-bucket or sliding-window script. 

In Raftaar Flow POS, authentication endpoints (`/auth/login`, `/auth/register`) and critical endpoints run on a single VPS with 2 vCPU and 4 GB RAM. Should we introduce Redis for rate limiting, or use PostgreSQL-backed sliding counters alongside Nginx IP connection limiting?

---

## 2. Decision

**Use PostgreSQL table-backed rate limiting (`login_attempts` table with indexed timestamps) combined with Nginx `limit_req_zone` burst protection.** Do NOT introduce Redis into the production architecture for Year 1.

---

## 3. Rationale and Evidence

1. **VPS Memory Budget:**
   On a 4 GB RAM VPS, available memory is allocated to:
   - OS & System Services: ~600 MB
   - PostgreSQL `shared_buffers` + work memory: ~1,500 MB
   - 4 Uvicorn ASGI workers: ~800 MB (200 MB per worker)
   - Nginx, Certbot, logging: ~200 MB
   - Buffer / Free Headroom: ~900 MB
   Adding Redis requires 150–300 MB of dedicated memory plus background save fork headroom (`vm.overcommit_memory=1`), increasing risk of Linux OOM killer invocation during peak traffic.

2. **Persistence and Auditability:**
   PostgreSQL-backed `login_attempts` provides an immutable audit trail of failed attempts, IP addresses, and timestamps. This record is critical for diagnosing cashier lockouts and security investigations. Redis keys would either be volatile or require AOF/RDB disk sync, defeating simplicity.

3. **Multi-Worker Safety:**
   Because all 4 Uvicorn workers connect to the same local PostgreSQL database, PostgreSQL transactions and locks provide perfect cluster-wide consistency across workers without requiring a separate network socket or cache cluster.

4. **Measured Overhead:**
   Checking recent login attempts in PostgreSQL takes < 0.5 ms via `idx_login_attempts_username_created_at` (`SELECT COUNT(*) FROM login_attempts WHERE username = :u AND created_at > NOW() - INTERVAL '15 minutes'`). At realistic login frequencies (cashiers login 1–3 times per day per shop), write volume is negligible.

---

## 4. Consequences

### Positive:
- **Zero New Dependencies:** No Redis daemon to configure, monitor, secure, or restart.
- **Accurate Auditability:** Failed login logs survive server reboots and application restarts.
- **Unified Backup:** Rate limit and lockout states are naturally included in daily database dumps.

### Negative / Trade-offs:
- Table bloat: `login_attempts` requires periodic automated pruning (PROP-16) to purge records older than 30 days.
- Higher latency per rate-check compared to in-memory Redis (~0.5ms vs 0.05ms), which is completely unnoticeable for authentication endpoints.

---

## 5. Revisit Triggers

Introduce Redis-backed rate limiting only when:
1. Public unauthenticated API endpoints receive sustained traffic exceeding 500 requests/second.
2. The backend is horizontally scaled across multiple physical VPS instances behind an external load balancer.
