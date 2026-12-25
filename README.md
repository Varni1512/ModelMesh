# ModelMesh

**Unified Multi-Provider LLM Gateway with Dynamic Model Discovery, Intelligent Routing & Automatic Fallback**

ModelMesh is a full-stack, multi-tenant LLM gateway built with **Node.js, TypeScript, Express, PostgreSQL (Prisma), Redis, and React (Vite)**. It exposes a single unified API (`POST /api/v1/chat/completions`) across **Groq, Google Gemini, OpenAI, and Anthropic**, eliminating hardcoded model IDs and vendor lock-in.

---

## Key Features

- **Dynamic Model Discovery & Auto Model Selection**: Automatically queries provider APIs, tracks model availability (`AVAILABLE`, `RATE_LIMITED`, `QUOTA_EXHAUSTED`, `UNAVAILABLE`, `DEPRECATED`), and ranks eligible models at runtime—clients can send model-less and provider-less requests.
- **Intelligent Routing Engine**: Supports `balanced`, `cost_optimized`, `latency_optimized`, `availability_optimized`, and `explicit` routing strategies.
- **Automatic Retry, Circuit Breaker & Fallback**: Bounded retries with exponential backoff for transient errors (`429`, `5xx`, timeouts), immediate fallback for model-unavailable or quota-exhausted responses, and zero retry loops on invalid credentials (`401`/`403`).
- **Dual Account Modes (BYOK & Managed)**:
  - **BYOK (Bring Your Own Key)**: Connect your own Groq, Gemini, OpenAI, or Anthropic API keys, encrypted at rest with **AES-256-GCM** and strictly isolated per tenant (`BYOK:<tenantId>`).
  - **Managed Mode**: Start immediately using server-configured Groq & Gemini credentials with a shared 24-hour quota (`15` successful requests / 24h).
- **Scoped API Key Management**: Create ModelMesh keys with provider-level **Auto Model Selection** (`["*"]`) or granular per-model restrictions, plus key rotation, revocation, and permanent deletion.
- **Redis Caching & Distributed Rate Limiting**: SHA-256 response caching isolated by tenant and API key permissions, distributed rate limits, and Redis locks for concurrent discovery refreshes—with graceful degradation if Redis is unavailable.
- **Developer Dashboard & Standalone Docs**:
  - Landing Page (`/`)
  - API Key Creation & Management (`/api-keys`)
  - Interactive Chat Playground (`/playground`)
  - Provider Settings & Discovered Models Table (`/providers`, BYOK mode)
  - Usage Analytics & Paginated Request Logs (`/analytics`)
  - Full-Screen Developer Documentation (`/docs`) with light/dark theme support

---

## Architecture Overview

```mermaid
flowchart TD
    A["Client App (POST /api/v1/chat/completions)"] --> B["API Key Auth & Redis Rate Limiter"]
    B --> C["Redis Cache Lookup (Tenant + Key-Permission Isolated)"]
    C -- "Cache Hit" --> H["Unified JSON Response + Usage Telemetry"]
    C -- "Cache Miss" --> D["Dynamic Model Discovery & Routing Engine"]
    D --> E["Execution Orchestrator (Retries + Circuit Breaker + Fallback)"]
    E --> F1["Groq SDK"]
    E --> F2["Google Gemini API"]
    E --> F3["OpenAI SDK"]
    E --> F4["Anthropic SDK"]
    F1 & F2 & F3 & F4 --> G["Normalized Response & PostgreSQL Telemetry"]
    G --> H
```

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **Backend** | Node.js, TypeScript, Express.js, Zod |
| **Database** | PostgreSQL, Prisma ORM |
| **Cache & Locks** | Redis (`redis` v5) |
| **LLM SDKs** | `groq-sdk`, `@google/generative-ai`, `openai`, `@anthropic-ai/sdk` |
| **Auth & Security** | JWT (`jose`), Argon2id (`argon2`), AES-256-GCM credential encryption, Helmet, CORS |
| **Frontend** | React 19, TypeScript, Vite, Tailwind CSS, TanStack Query, Zustand, Recharts, Framer Motion |
| **Deployment** | Docker, Render (Backend), Vercel (Frontend), Neon (PostgreSQL), Upstash (Redis) |

---

## Repository Structure

```text
ModelMesh/
├── backend/
│   ├── prisma/                # Prisma schema & PostgreSQL migrations
│   ├── src/
│   │   ├── config/            # Environment & provider configuration
│   │   ├── controllers/       # Chat controller
│   │   ├── middleware/        # Auth, rate limiting, error handling
│   │   ├── modules/           # auth, api-key, billing, cache, crypto, discovery,
│   │   │                      # execution, health, provider-config, quota, redis, tenant, usage
│   │   ├── routes/            # Express route definitions
│   │   ├── services/          # ChatService, RoutingEngine, ProviderFactory & Adapters
│   │   ├── app.ts             # Express app factory & dependency wiring
│   │   └── server.ts          # HTTP server & graceful shutdown
│   ├── Dockerfile
│   └── .env.example
├── frontend/
│   ├── public/                # Brand logos & favicon (light.png, dark.png, icon.png)
│   ├── src/
│   │   ├── components/        # landing/, docs/, layout/, ui/, brand-logo, protected-route
│   │   ├── data/              # Documentation articles & navigation data
│   │   ├── lib/               # API client, endpoint helpers, DTO types
│   │   ├── pages/             # landing, login, register, select-mode, api-keys,
│   │   │                      # playground, providers, analytics, docs
│   │   └── stores/            # Zustand auth store (with 24h auto-logout)
│   ├── vercel.json
│   └── .env.example
├── docker-compose.yml         # Local PostgreSQL & Redis services
├── render.yaml                # Render Blueprint reference
└── DEPLOYMENT.md              # Cloud deployment guide
```

---

## Quick Gateway API Example

With Auto Model Selection enabled on your ModelMesh API key, you do **not** need to hardcode a `provider` or `model`:

```bash
curl -X POST http://localhost:5001/api/v1/chat/completions \
  -H "Authorization: Bearer mm_dev_your_api_key" \
  -H "Content-Type: application/json" \
  -d '{
    "messages": [
      { "role": "user", "content": "Explain circuit breakers in 2 sentences." }
    ],
    "temperature": 0.4,
    "maxTokens": 200
  }'
```

### Main API Endpoints (`/api/v1`)
- `GET /health` & `GET /health/ready` — API, PostgreSQL, and Redis health checks
- `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/select-mode`
- `GET /keys`, `POST /keys`, `POST /keys/:id/rotate`, `POST /keys/:id/revoke`, `DELETE /keys/:id`
- `GET /providers`, `GET /providers/catalog`, `GET /providers/discovered`, `POST /providers/:provider/discover`, `PATCH /providers/:provider/models/:modelId`, BYOK credential endpoints
- `GET /billing/usage`, `GET /billing/summary`, `GET /billing/quota`
- `POST /chat/completions`

---

## Local Development Setup

### 1. Start PostgreSQL & Redis
Using Docker Compose (or configure Neon PostgreSQL & Upstash Redis URLs directly in `backend/.env`):
```bash
docker compose up -d
```

### 2. Configure & Start Backend (Port `5001`)
*(Port `5001` is used because macOS AirTunes occupies port `5000`.)*
```bash
cd backend
cp .env.example .env
# Fill DATABASE_URL, REDIS_URL, JWT_ACCESS_SECRET, CREDENTIALS_ENCRYPTION_KEY, and provider keys
npm install
npx prisma generate
npx prisma migrate deploy
npm run dev
```

### 3. Configure & Start Frontend (Port `5173`)
```bash
cd frontend
cp .env.example .env
# Set VITE_API_BASE_URL=http://localhost:5001/api/v1
npm install
npm run dev
```

Open `http://localhost:5173` in your browser (`http://localhost:5173/docs` for developer documentation).

---

## Production Deployment

See [DEPLOYMENT.md](file:///Users/varnikumarpatel/Study/ModelMesh/DEPLOYMENT.md) for full details. Recommended free-tier cloud stack:
- **Frontend**: Vercel (`Root Directory: frontend`, `VITE_API_BASE_URL=https://<your-backend>.onrender.com/api/v1`)
- **Backend**: Render Docker Web Service (`Dockerfile Path: backend/Dockerfile`, `Docker Context: backend`)
- **PostgreSQL**: Neon (`DATABASE_URL`)
- **Redis**: Upstash (`REDIS_URL` with `rediss://` TLS)
