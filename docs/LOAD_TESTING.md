# ModelMesh Staged Load Testing Guide

This guide documents how to reproduce the staged load tests (50 to 1,000 concurrent virtual users) against ModelMesh without consuming paid third-party LLM credits or modifying user data.

## Prerequisites

1. Build the backend TypeScript output:
   ```bash
   cd backend
   npm run build
   ```
2. Ensure Redis and PostgreSQL are stopped or isolated if testing pure gateway overhead, or run against a dedicated staging environment. The default script ([scripts/load-test.mjs](../backend/scripts/load-test.mjs)) boots an isolated in-process Express server with a mock `groq` provider adapter so zero external provider calls are made.

## Running the Staged Load Test

```bash
cd backend
node scripts/load-test.mjs
```

## Stages Executed

1. **50 VUs** (20 requests/VU = 1,000 requests)
2. **100 VUs** (15 requests/VU = 1,500 requests)
3. **250 VUs** (10 requests/VU = 2,500 requests)
4. **500 VUs** (6 requests/VU = 3,000 requests)
5. **1,000 VUs** (4 requests/VU = 4,000 requests)
6. **1,000 VUs sustained** (8 requests/VU = 8,000 requests)

## Measured Baseline Results (Local macOS Single Process, 2026-12-23)

### `GET /api/v1/health`

| Concurrency | Total Req | 2xx | 4xx/5xx | Network Errors | RPS | Avg (ms) | p50 (ms) | p90 (ms) | p95 (ms) | p99 (ms) | Event Loop p99 (ms) | RSS (MB) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 50 | 1,000 | 1,000 | 0 | 0 | 10,256.9 | 4.47 | 2.88 | 4.63 | 5.78 | 49.31 | 10.33 | 196.5 |
| 100 | 1,500 | 1,500 | 0 | 0 | 20,829.5 | 4.15 | 3.26 | 5.46 | 6.34 | 33.09 | 10.75 | 214.5 |
| 250 | 2,500 | 2,384 | 0 | 116 | 20,283.1 | 7.82 | 1.81 | 10.88 | 50.22 | 97.67 | 10.47 | 258.5 |
| 500 | 3,000 | 2,808 | 0 | 192 | 20,723.7 | 13.90 | 3.76 | 60.21 | 71.57 | 130.43 | 12.34 | 292.7 |
| 1,000 | 4,000 | 2,611 | 0 | 1,389 | 16,226.7 | 42.95 | 14.35 | 106.88 | 127.20 | 207.20 | 30.49 | 299.8 |
| 1,000 (sustained) | 8,000 | 6,294 | 0 | 1,706 | 19,513.2 | 33.07 | 8.50 | 115.83 | 134.22 | 271.08 | 23.95 | 323.1 |

### `POST /api/v1/chat/completions` (Mock Provider Adapter)

| Concurrency | Total Req | 2xx | 4xx/5xx | Network Errors | RPS | Avg (ms) | p50 (ms) | p90 (ms) | p95 (ms) | p99 (ms) | Event Loop p99 (ms) | RSS (MB) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 50 | 1,000 | 1,000 | 0 | 0 | 8,381.7 | 4.86 | 3.17 | 4.72 | 5.58 | 63.00 | 10.95 | 326.4 |
| 100 | 1,500 | 1,500 | 0 | 0 | 11,169.7 | 5.99 | 2.50 | 4.58 | 19.60 | 88.99 | 11.48 | 327.9 |
| 250 | 2,500 | 2,394 | 0 | 106 | 11,477.5 | 12.64 | 1.67 | 33.99 | 107.26 | 169.53 | 11.90 | 330.3 |
| 500 | 3,000 | 2,477 | 0 | 523 | 12,386.7 | 23.79 | 5.63 | 69.23 | 125.93 | 197.63 | 13.25 | 332.5 |
| 1,000 | 4,000 | 2,711 | 0 | 1,289 | 12,586.4 | 45.99 | 14.56 | 104.17 | 178.96 | 232.69 | 27.49 | 332.7 |
| 1,000 (sustained) | 8,000 | 6,397 | 0 | 1,603 | 11,052.1 | 46.30 | 11.14 | 123.79 | 216.75 | 484.86 | 19.79 | 338.8 |
