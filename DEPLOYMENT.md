# ModelMesh Production Cloud Deployment Guide

## Recommended Architecture
- **Backend API:** Render Web Service (Docker) or Railway (`backend/Dockerfile`)
- **Database:** Managed PostgreSQL (Render Postgres / Neon / Supabase) with TLS
- **Cache & Rate Limiting:** Managed Redis (Render Redis / Upstash) with TLS (`rediss://`)
- **Frontend:** Vercel (`frontend/vercel.json`)
- **Secrets & Key Management:** Hosting platform secret manager + AWS KMS / GCP KMS-managed 32-byte BYOK master key (`CREDENTIALS_ENCRYPTION_KEY`)

---

## 1. Required Production Environment Variables (Backend)
Set these in Render/Railway Secret Manager (never commit to Git):

- `NODE_ENV=production`
- `PORT=5001`
- `DATABASE_URL=postgresql://...?sslmode=require` (must NOT be localhost)
- `REDIS_ENABLED=true`
- `REDIS_URL=rediss://...` (TLS enabled automatically for `rediss://`)
- `CORS_ORIGINS=https://your-frontend.vercel.app`
- `AUTH_ENABLED=true`
- `COOKIE_SAME_SITE=none` (required for cross-origin HttpOnly refresh cookies over HTTPS)
- `JWT_ACCESS_SECRET=<64-hex-char-random-secret>`
- `CREDENTIALS_ENCRYPTION_KEY=<64-hex-char-master-key>`
- `CREDENTIALS_ENCRYPTION_KEY_VERSION=v1`
- `CREDENTIALS_ENCRYPTION_LEGACY_KEYS={}` (JSON map of prior versions during key rotation)

Optional managed provider keys (if offering Free Beta Managed mode alongside BYOK):
- `GROQ_API_KEY`, `GROQ_DEFAULT_MODEL`
- `OPENAI_API_KEY`, `OPENAI_DEFAULT_MODEL`
- `GEMINI_API_KEY`, `GEMINI_DEFAULT_MODEL`
- `ANTHROPIC_API_KEY`, `ANTHROPIC_DEFAULT_MODEL`

---

## 2. Database Migrations & Readiness
The Docker entrypoint runs:
```sh
npx prisma migrate deploy && node dist/server.js
```
Configure your platform health check to:
- **Readiness:** `GET /api/v1/health/ready` (returns `200` when PostgreSQL & Redis are connected, `503` otherwise)
- **Liveness:** `GET /api/v1/health`

---

## 3. Frontend Deployment (Vercel)
1. Import the repository in Vercel with Root Directory set to `frontend`.
2. Set environment variable:
   - `VITE_API_BASE_URL=https://your-backend-domain/api/v1`
3. Deploy. `frontend/vercel.json` handles SPA rewrites and security headers.

---

## 4. Rotating `CREDENTIALS_ENCRYPTION_KEY`
1. Generate a new 32-byte key (`openssl rand -hex 32`).
2. Move the old key into `CREDENTIALS_ENCRYPTION_LEGACY_KEYS={"v1":"<old-key>"}`.
3. Set `CREDENTIALS_ENCRYPTION_KEY=<new-key>` and `CREDENTIALS_ENCRYPTION_KEY_VERSION=v2`.
4. Existing `v1` records remain decryptable and new/rotated credentials encrypt under `v2`.
