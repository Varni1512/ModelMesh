# ModelMesh Production Security, Performance & Scalability Audit

**Audit Date:** 2026-12-23  
**Scope:** Full-stack production-readiness verification of ModelMesh (`backend/` Express + TypeScript + Prisma + PostgreSQL + Redis, and `frontend/` React + Vite + TypeScript).  
**Business Model:** Free Beta preserved; payment collection remains disabled.

---

## 1. Architecture & Attack-Surface Overview

- **Backend (`backend/`):** Express.js REST API on port `5001` exposing:
  - `/api/v1/health` & `/api/v1/health/ready` (API, PostgreSQL, and Redis health/readiness probes)
  - `/api/v1/auth/*` (registration, login, refresh token rotation, logout, `/me`, account mode)
  - `/api/v1/keys/*` (dashboard JWT + RBAC `keys:read`/`keys:write` for API key lifecycle, including revoke and permanent delete)
  - `/api/v1/providers/*` (dashboard JWT + RBAC for BYOK credential storage, AES-256-GCM encryption, validation, rotation)
  - `/api/v1/billing/*` (Free Beta usage summaries, request logs, Managed 15/24h quota, pricing/plans)
  - `/api/v1/chat/completions` (API-key authenticated gateway with pre-auth IP rate limit, per-key rate limit, Redis cache, RoutingEngine, ExecutionOrchestrator, circuit breakers, and fallback)
- **Frontend (`frontend/`):** React 19 SPA with in-memory Zustand access token storage, `HttpOnly` refresh-token cookie flow, and dedicated `/docs` developer portal.
- **Data Stores:** PostgreSQL (via Prisma ORM) and Redis (`redis` client) for distributed rate limiting, Managed quota enforcement, and response caching.

---

## 2. Security Issues Discovered & Severity

| ID | Severity | Area | Finding | Status |
|---|---|---|---|---|
| SEC-01 | **High** | CORS (`backend/src/app.ts`) | When `CORS_ORIGINS` was empty, `cors({ credentials: true, origin: true })` reflected arbitrary `Origin` headers with credentials enabled. | **Fixed** (fail-closed in production; explicit localhost dev origins only in dev/test). |
| SEC-02 | **High** | Auth Rate Limiting (`backend/src/modules/auth/auth.routes.ts`) | `/auth/register` and `/auth/refresh` lacked rate limiting, exposing Argon2id signup CPU/RAM exhaustion and token-refresh brute forcing. | **Fixed** (added IP-based rate limiters: 10/60s on `/register`, 30/60s on `/refresh`). |
| SEC-03 | **Medium** | Security Headers (`backend/src/app.ts`, `frontend/vercel.json`) | Helmet used default headers without explicit API `Content-Security-Policy`, `Permissions-Policy`, `Referrer-Policy`, `frameguard: deny`, or `X-Request-Id`; `frontend/vercel.json` lacked CSP and `Permissions-Policy`. | **Fixed** (explicit API CSP `default-src 'none'; frame-ancestors 'none'`, frontend CSP in `vercel.json`, `Permissions-Policy`, `Referrer-Policy`, `X-Frame-Options: DENY`, `X-Request-Id`, `x-powered-by` disabled). |
| SEC-04 | **Medium** | Cache Isolation (`backend/src/modules/cache/cache.service.ts`) | `buildCacheKey` did not include `accountMode`, risking stale `MANAGED` vs `BYOK` cache hits after mode switching. | **Fixed** (`accountMode` included in SHA-256 cache key payload). |
| SEC-05 | **High** | Dependency Vulnerabilities (`npm audit`) | **Before:** Frontend `zod@3.24.3` had 1 high production advisory (`GHSA-mrhx-c7xc-m3w5`); Backend had 4 high transitive advisories in `prisma` CLI's `@prisma/config` (`deepmerge-ts`, `effect`). | **Partially Resolved:** Frontend `zod` upgraded to `^4.6.7` (**0 production advisories**); Backend `@prisma/config` CLI advisories remain open (see Section 8). |
| SEC-06 | **Low** | Unbounded Query Limit (`backend/src/modules/usage/usage.repository.ts`) | `findByTenant` accepted unbounded `filters.limit` values. | **Fixed** (clamped `take` to `1..500`). |

---

## 3. Production-Readiness Verification Matrix

### Verified
- **Backend Build & Automated Tests:** `tsc` build passed; **37 test files, 172 tests passed** (0 failures), including [security-hardening.test.ts](file:///Users/varnikumarpatel/Study/ModelMesh/backend/tests/security-hardening.test.ts), [tenant-isolation.test.ts](file:///Users/varnikumarpatel/Study/ModelMesh/backend/tests/tenant-isolation.test.ts), [auth.dashboard.test.ts](file:///Users/varnikumarpatel/Study/ModelMesh/backend/tests/auth.dashboard.test.ts), [auth.gateway.test.ts](file:///Users/varnikumarpatel/Study/ModelMesh/backend/tests/auth.gateway.test.ts), [credential-encryption.test.ts](file:///Users/varnikumarpatel/Study/ModelMesh/backend/tests/credential-encryption.test.ts), and [api-key-delete.test.ts](file:///Users/varnikumarpatel/Study/ModelMesh/backend/tests/api-key-delete.test.ts).
- **Database Migrations:** `npx prisma migrate status` confirmed 7 migrations applied and schema up to date.
- **Cross-Tenant Isolation (Live HTTP):** Tested `managed@modelmesh.dev` vs `byok@modelmesh.dev` on `http://localhost:5001` — cross-tenant `GET /api/v1/keys/:id` and `DELETE /api/v1/keys/:id/permanent` both returned `404`.
- **Multi-Instance Shared Redis Limits (Live Redis):** Two independent `RateLimiter` instances and two independent `ManagedQuotaService` instances connected to `redis://localhost:6379` shared atomic Lua counters (`RATE_LIMIT: [true, true, true, true, true, false]`, `QUOTA: remaining [2, 1, 0], 4th -> 429`).
- **Frontend Build & Secret/Source-Map Scan:** `eslint`, `vitest run` (9/9 tests), and `vite build` passed. `frontend/dist/assets/` contains zero `.map` source maps and zero secret values (`sk-`, `gsk_`, `AIza`, `JWT_ACCESS_SECRET`, `DATABASE_URL`, `REDIS_URL`, `CREDENTIALS_ENCRYPTION_KEY`).
- **Git Secret Hygiene:** `git ls-files` confirmed `.env` files are untracked (only `.env.example` files are tracked).

### Partially Verified
- **Frontend CSP & Production Headers:** Added production CSP (`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' https:; frame-ancestors 'none'`) to [vercel.json](file:///Users/varnikumarpatel/Study/ModelMesh/frontend/vercel.json), and verified UI flows via Vitest + React Testing Library (`9/9`). However, live browser inspection via `chrome_devtools` MCP could not connect because macOS blocked reading Chrome's `DevToolsActivePort` (`EPERM`).
- **Local Load Testing (50–1,000 VUs):** Verified `50` and `100` concurrent VUs with `0` errors at `8,381–11,169 RPS` (`chat`) and `10,256–20,829 RPS` (`health`). At `250–1,000` VUs against a single local macOS process, `0` HTTP 5xx errors occurred, but TCP `networkErrors` (`106–1,706`) occurred due to macOS `kern.ipc.somaxconn=128` listen-backlog saturation.

### Not Tested
- **Live Cloud Multi-Instance Deployment:** No cloud deployment (Render/Vercel/managed Postgres/managed Redis) was executed during this audit.
- **1,000 Concurrent Users in Cloud Staging:** Full 1,000-VU sustained capacity across 2–4 cloud backend instances behind a load balancer has not yet been tested in an authorized cloud staging environment.
- **Dynamic OWASP ZAP Scan:** Not run in this local environment.

### Remaining Risks
1. **Unresolved `npm audit` Advisories (Non-Runtime / Dev / CLI):**
   - **Backend (`prisma` CLI):** 4 high advisories in `@prisma/config` (`deepmerge-ts <8.0.0` `GHSA-ggr8-5vv4-36mx`, `effect <=3.22.0` `GHSA-7589-6fvf-x4pw`) — CLI/migration-time only, not executed in Express request handlers.
   - **Frontend (`devDependencies` only):** 5 dev-only advisories in `vitest@3.1.2` (`tinypool`, `@vitest/mocker`) and `jsdom@26.1.0` (`parse5`) — test runner only, zero production bundle exposure (`npm audit --omit=dev` = `0`).
2. **Single-Instance Local TCP Limit:** A single Node.js instance without a reverse proxy/load balancer cannot sustain 1,000 simultaneous raw TCP handshakes reliably.
3. **Production `CORS_ORIGINS` & `connect-src` Alignment:** When deploying to Vercel + Render (or another backend domain), `connect-src` in `frontend/vercel.json` (`'self' https:`) and `CORS_ORIGINS` on the backend must match the exact production URLs.

---

## 4. Files and Modules Changed

- [app.ts](file:///Users/varnikumarpatel/Study/ModelMesh/backend/src/app.ts): Hardened CORS, Helmet CSP/HSTS/Frameguard/ReferrerPolicy, `Permissions-Policy`, `X-Request-Id`, `x-powered-by` disabled.
- [auth.routes.ts](file:///Users/varnikumarpatel/Study/ModelMesh/backend/src/modules/auth/auth.routes.ts): Added rate limiting to `/register` and `/refresh`.
- [cache.service.ts](file:///Users/varnikumarpatel/Study/ModelMesh/backend/src/modules/cache/cache.service.ts): Added `accountMode` to SHA-256 cache key isolation.
- [usage.repository.ts](file:///Users/varnikumarpatel/Study/ModelMesh/backend/src/modules/usage/usage.repository.ts): Clamped `findByTenant` `take` to max `500`.
- [App.tsx](file:///Users/varnikumarpatel/Study/ModelMesh/frontend/src/App.tsx): Added `React.lazy` + `Suspense` route-level code splitting (`index.js` reduced from `973.24 kB` to `477.91 kB`).
- [vercel.json](file:///Users/varnikumarpatel/Study/ModelMesh/frontend/vercel.json): Added `Content-Security-Policy`, `Permissions-Policy`, and updated `Referrer-Policy`.
- [security-hardening.test.ts](file:///Users/varnikumarpatel/Study/ModelMesh/backend/tests/security-hardening.test.ts): Added 6 automated security regression tests.
- [package.json](file:///Users/varnikumarpatel/Study/ModelMesh/frontend/package.json) & `frontend/package-lock.json`: Upgraded `zod` from `^3.24.3` to `^4.6.7` (resolving `GHSA-mrhx-c7xc-m3w5` with zero breaking changes).

---

## 8. Dependency Security Remediation (Before / After)

| Workspace | Scope | Before | After | Details |
|---|---|---|---|---|
| **Frontend** | Production (`--omit=dev`) | `1 high` (`zod <4.6.6`, `GHSA-mrhx-c7xc-m3w5`) | **0 vulnerabilities** | Upgraded `zod` to `^4.6.7` (`@hookform/resolvers@^5.0.1` compatible; `eslint`, `vitest 9/9`, `tsc -b && vite build` passed). |
| **Frontend** | Full (`devDependencies`) | `6` (`1 mod, 3 high, 2 crit`) | `5` (`1 mod, 2 high, 2 crit`) | Remaining 5 are test-runner-only (`vitest@3.1.2` `tinypool`/`@vitest/mocker` and `jsdom@26.1.0` `parse5`); not shipped in `dist/`. |
| **Backend** | Production & Full | `4 high` (`prisma@6.19.3` → `@prisma/config` → `deepmerge-ts <8.0.0`, `effect <=3.22.0`) | `4 high` (unchanged) | `prisma@6.19.3` is the latest `6.x` release; `npm audit fix` targets pre-release `prisma@8.0.0-rc.46`, which breaks Prisma 6 config/migration conventions. Mitigated because `@prisma/config` is a CLI/migration tool, not used by `@prisma/client` at runtime. |

---

## 5. Production Deployment Architecture (1,000 Concurrent Users)

```text
Internet / Clients
       │
       ├──► Vercel / CDN (Frontend SPA + CSP/Security Headers)
       │
       └──► Managed Reverse Proxy / Load Balancer (TLS, HSTS, HTTP/2, backlog >= 4096)
                   │
                   ├──► Backend Instance 1 (Node.js / Express, pool=20)
                   ├──► Backend Instance 2 (Node.js / Express, pool=20)
                   ├──► Backend Instance 3 (Node.js / Express, pool=20)
                   └──► Backend Instance 4 (Node.js / Express, pool=20)
                             │                        │
                             ▼                        ▼
                  Managed PostgreSQL (TLS)    Managed Redis (TLS + Auth)
                  (PgBouncer / max_conn>=120) (Shared Rate Limits, Quotas, Cache)
```

---

## 6. Production Deployment Checklist

### Required Environment Variables (Backend)
- `NODE_ENV=production`
- `PORT=5001` (or platform-assigned port)
- `CORS_ORIGINS=https://app.yourdomain.com` (never wildcard)
- `JWT_ACCESS_SECRET` (>= 32 random chars, stored in secret manager)
- `CREDENTIALS_ENCRYPTION_KEY` (32-byte key, stored outside DB/repo)
- `CREDENTIALS_ENCRYPTION_KEY_VERSION=v1`
- `DATABASE_URL` (managed PostgreSQL with `?sslmode=require`)
- `DATABASE_POOL_SIZE=20`
- `REDIS_ENABLED=true` and `REDIS_URL=rediss://...` (TLS + auth)
- `COOKIE_SAME_SITE=none` (if frontend and backend are on different domains over HTTPS)
- `GROQ_API_KEY`, `GEMINI_API_KEY` (optional admin keys for Managed Free Beta)

### Migration, Rollback & Monitoring
1. **Migrations:** Run `npx prisma migrate deploy` as a release pre-step before rolling traffic to new instances.
2. **Readiness Probe:** Configure load balancer health check on `GET /api/v1/health/ready` (returns `503` if Postgres or enabled Redis is disconnected).
3. **Rollback:** Keep previous container image/build artifact tagged; if a release fails readiness checks, route traffic back to the prior instance group (ensure migrations remain backward-compatible with `N-1`).
4. **Monitoring & Alerting:** Alert on `5xx` rate > 1%, `/health/ready` returning `503`, Redis degraded/disconnected logs, event-loop lag > 50 ms, and Managed quota/rate-limit spikes (`429`).

---

## 7. Cloud 1,000-Concurrent-User Load-Test Plan

To validate 1,000 concurrent users in an authorized cloud staging environment:
1. **Isolate Provider Latency:** Configure a mock provider adapter (or deterministic 50 ms simulated upstream delay) so **ModelMesh gateway processing overhead** (auth, Redis rate limit, routing, response serialization) is measured separately from third-party LLM generation time.
2. **Staged Ramp:** Ramp `50 → 100 → 250 → 500 → 1,000` VUs over 5 minutes, then hold `1,000` VUs for 10 minutes.
3. **Pass Criteria (Gateway Overhead):** `0%` 5xx errors, `< 0.1%` network errors, gateway overhead `p95 < 50 ms`, `p99 < 150 ms`, PostgreSQL pool wait `0`, Redis `p99 < 10 ms`, and stable RSS memory without monotonic growth.
4. **Live Provider Smoke Test:** Separately run a low-volume (e.g. 5–10 requests) live smoke test against Groq and Gemini to verify end-to-end TLS and SDK behavior without exhausting free/paid quotas.
