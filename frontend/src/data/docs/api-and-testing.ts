import { API_BASE_URL } from "@/lib/api-client";
import type { DocPage } from "@/components/docs/docs-types";

export const API_AND_TESTING_PAGES: DocPage[] = [
  {
    slug: "api-reference",
    title: "API Reference",
    description:
      "Complete reference for ModelMesh REST endpoints, headers, request schemas, response formats, and status codes.",
    category: "API Reference & Testing",
    blocks: [
      {
        type: "heading",
        id: "chat-completions",
        level: 2,
        text: "POST /api/v1/chat/completions",
      },
      {
        type: "paragraph",
        text: `Executes a chat completion request through ModelMesh. Endpoint URL: \`${API_BASE_URL}/chat/completions\`.`,
      },
      {
        type: "heading",
        id: "headers",
        level: 3,
        text: "Headers",
      },
      {
        type: "table",
        headers: ["Header", "Required", "Description"],
        rows: [
          ["`Authorization`", "Yes", "`Bearer <MODELMESH_API_KEY>` (`mm_live_...` or `mm_dev_...`)"],
          ["`Content-Type`", "Yes", "`application/json`"],
          ["`x-cache-bypass`", "No", "Set to `true` or `1` to bypass Redis response caching."],
        ],
      },
      {
        type: "heading",
        id: "request-body",
        level: 3,
        text: "Request Body Parameters",
      },
      {
        type: "table",
        headers: ["Field", "Type", "Required", "Description"],
        rows: [
          ["`messages`", "Array of `{ role, content }`", "Yes", "1–100 messages. `role` must be `system`, `user`, or `assistant`. Total content max 32,000 chars."],
          ["`provider`", "string", "No", "`\"auto\"` (default), `\"groq\"`, `\"gemini\"`, `\"openai\"`, or `\"anthropic\"`."],
          ["`model`", "string", "No", "Catalog model ID, `\"auto\"` (default when `provider` is omitted/`\"auto\"`), or `\"default\"`."],
          ["`routingStrategy`", "string", "No", "`balanced`, `cost_optimized`, `latency_optimized`, `availability_optimized`, or `explicit`."],
          ["`system`", "string", "No", "Optional top-level system prompt prepended to `messages`."],
          ["`temperature`", "number", "No", "Sampling temperature from `0` to `2`."],
          ["`maxTokens` / `max_tokens`", "integer", "No", "Maximum output tokens (`1` to `32768`)."],
          ["`cache`", "`{ bypass?: boolean }`", "No", "Set `cache.bypass: true` to skip cached responses."],
        ],
      },
      {
        type: "callout",
        variant: "note",
        title: "Streaming Support",
        text: "Server-Sent Events (SSE) streaming is not currently implemented. All completions return a single JSON response.",
      },
      {
        type: "heading",
        id: "minimal-and-explicit-examples",
        level: 3,
        text: "Minimal Automatic vs. Explicit Request",
      },
      {
        type: "code",
        title: "Automatic Routing (Recommended)",
        snippets: [
          {
            language: "json",
            code: `{
  "messages": [
    {
      "role": "user",
      "content": "Explain how an LLM gateway works."
    }
  ]
}`,
          },
        ],
      },
      {
        type: "code",
        title: "Explicit Provider & Model",
        snippets: [
          {
            language: "json",
            code: `{
  "provider": "groq",
  "model": "openai/gpt-oss-20b",
  "messages": [
    {
      "role": "user",
      "content": "Hello ModelMesh!"
    }
  ]
}`,
          },
        ],
      },
      {
        type: "heading",
        id: "error-format",
        level: 2,
        text: "Standard Error Format & Status Codes",
      },
      {
        type: "code",
        snippets: [
          {
            language: "json",
            code: `{
  "success": false,
  "error": {
    "code": "FORBIDDEN",
    "message": "API key is not authorized for provider 'openai'."
  }
}`,
          },
        ],
      },
      {
        type: "table",
        headers: ["HTTP Status", "Error Code(s)", "Meaning"],
        rows: [
          ["`400`", "`VALIDATION_ERROR`, `PROVIDER_BAD_REQUEST`, `PROVIDER_MODEL_UNAVAILABLE`", "Invalid request body, malformed provider parameters, or requested model unavailable."],
          ["`401`", "`UNAUTHORIZED`, `PROVIDER_AUTH_ERROR`", "Missing/revoked/deleted/expired ModelMesh key, or invalid upstream BYOK credential."],
          ["`402`", "`PROVIDER_QUOTA_EXCEEDED`", "Upstream provider reported exhausted account billing credits."],
          ["`403`", "`FORBIDDEN`", "API key is not authorized for the requested provider or model."],
          ["`429`", "`CLIENT_RATE_LIMIT`, `PROVIDER_RATE_LIMIT`", "Managed 15/24h quota reached, client rate limit exceeded, or upstream rate limit."],
          ["`502` / `504`", "`PROVIDER_SERVICE_ERROR`, `PROVIDER_TIMEOUT`, `EXECUTION_DEADLINE_EXCEEDED`", "Upstream provider error or execution timeout."],
        ],
      },
      {
        type: "heading",
        id: "other-endpoints",
        level: 2,
        text: "Other Implemented Backend Endpoints",
      },
      {
        type: "table",
        headers: ["Method & Path", "Auth", "Purpose"],
        rows: [
          ["`GET /api/v1/health`, `/health/ready`", "Public", "API, PostgreSQL, and Redis health checks."],
          ["`POST /api/v1/auth/register`, `/login`, `/refresh`, `/logout`", "Public / Cookie", "Dashboard user authentication."],
          ["`GET /api/v1/auth/me`, `PUT /api/v1/auth/mode`", "Dashboard JWT", "Fetch current user/tenant and set BYOK or MANAGED mode."],
          ["`GET/POST /api/v1/keys`, `PATCH/DELETE /api/v1/keys/:id`, `POST /keys/:id/rotate`, `DELETE /keys/:id/permanent`", "Dashboard JWT (`OWNER`/`ADMIN` for writes)", "Manage ModelMesh API keys."],
          ["`GET /api/v1/providers/catalog`, `GET /api/v1/providers`, `POST /api/v1/providers/:provider/credentials`, `/validate`, `/rotate`", "Dashboard JWT", "Inspect catalog and manage BYOK provider credentials."],
          ["`GET /api/v1/billing/usage`, `/summary`, `/quota`, `/pricing`, `/plans`", "Dashboard JWT", "Usage records, analytics summary, Managed quota, and Free Beta info."],
        ],
      },
    ],
  },
  {
    slug: "testing-guide",
    title: "Testing Your Integration",
    description:
      "Step-by-step guide to testing ModelMesh with Postman, cURL, and your application.",
    category: "API Reference & Testing",
    blocks: [
      {
        type: "heading",
        id: "postman",
        level: 2,
        text: "Testing with Postman",
      },
      {
        type: "list",
        ordered: true,
        items: [
          `Create a new **POST** request to \`${API_BASE_URL}/chat/completions\`.`,
          "Open the **Authorization** tab, choose **Bearer Token**, and paste your ModelMesh API key (`mm_dev_...` or `mm_live_...`).",
          "Open the **Headers** tab and ensure `Content-Type` is `application/json`.",
          "Open **Body → raw → JSON** and paste `{ \"messages\": [{ \"role\": \"user\", \"content\": \"Hello ModelMesh!\" }] }`.",
          "Click **Send** and verify `success: true`, `data.provider`, `data.model`, and `data.content`.",
        ],
      },
      {
        type: "heading",
        id: "terminal-curl",
        level: 2,
        text: "Testing with cURL",
      },
      {
        type: "code",
        snippets: [
          {
            language: "curl",
            code: `export MODELMESH_API_KEY="mm_dev_replace_with_your_key"

curl -i -X POST "${API_BASE_URL}/chat/completions" \\
  -H "Authorization: Bearer $MODELMESH_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"messages":[{"role":"user","content":"Hello ModelMesh!"}]}'`,
          },
        ],
      },
      {
        type: "heading",
        id: "app-testing",
        level: 2,
        text: "Application Testing (Python & JavaScript/TypeScript)",
      },
      {
        type: "paragraph",
        text: "When testing from your backend application, always inspect `data.provider`, `data.model`, and `data.routing` in the `200 OK` payload so you know which model handled the request and whether fallback was triggered.",
      },
      {
        type: "list",
        items: [
          "**JavaScript / TypeScript:** See [JavaScript Integration](/docs/integration-javascript) or [TypeScript Integration](/docs/integration-typescript) and log `result.provider`, `result.model`, and `result.routing`.",
          "**Python:** See [Python Integration](/docs/integration-python) and assert `response.status_code == 200` and `payload['success'] is True`.",
          "**Checking fallback:** If `data.routing.fallbackUsed` is `true`, `data.routing.originalProvider` shows the first choice and `data.provider` shows the provider that actually succeeded.",
        ],
      },
      {
        type: "heading",
        id: "debugging-status",
        level: 2,
        text: "Debugging Common HTTP Status Codes",
      },
      {
        type: "table",
        headers: ["Status", "Error Code(s)", "Cause & Resolution"],
        rows: [
          ["`400`", "`VALIDATION_ERROR`, `PROVIDER_BAD_REQUEST`, `PROVIDER_MODEL_UNAVAILABLE`", "Invalid `messages` or parameters, or the selected model is unavailable. Ensure `messages` is non-empty and your key allows at least one operational model."],
          ["`401`", "`UNAUTHORIZED`, `PROVIDER_AUTH_ERROR`", "Missing, revoked, deleted, or expired ModelMesh API key—or an invalid BYOK provider key in Provider Settings."],
          ["`403`", "`FORBIDDEN`", "Your ModelMesh API key's `allowedModels` does not permit the requested provider or model."],
          ["`404`", "`NOT_FOUND`", "Wrong endpoint path (verify `/api/v1/chat/completions`) or non-existent resource ID."],
          ["`429`", "`CLIENT_RATE_LIMIT`, `PROVIDER_RATE_LIMIT`", "Managed Free Beta 15/24h quota reached, client rate limit exceeded, or upstream provider rate limit hit."],
          ["`500` / `502` / `504`", "`INTERNAL_ERROR`, `PROVIDER_SERVICE_ERROR`, `PROVIDER_TIMEOUT`", "Unexpected server error, upstream provider 5xx outage, or execution deadline exceeded."],
        ],
      },
    ],
  },
  {
    slug: "usage-and-analytics",
    title: "Usage & Analytics",
    description:
      "Understand request metrics, token counts, latency, execution modes, and fallback tracking in the dashboard.",
    category: "API Reference & Testing",
    blocks: [
      {
        type: "heading",
        id: "metrics-tracked",
        level: 2,
        text: "Metrics & Fields Recorded Per Request",
      },
      {
        type: "paragraph",
        text: "Every logical client request to `POST /api/v1/chat/completions` persists one `UsageRecord` in PostgreSQL without storing prompt or completion text. The dashboard **Usage & Analytics** page displays real aggregated summaries (`GET /api/v1/billing/summary`) and request logs (`GET /api/v1/billing/usage`):",
      },
      {
        type: "table",
        headers: ["Metric / Field", "Source", "Description"],
        rows: [
          ["`totalRequests`, `successfulRequests`, `failedRequests`", "Summary", "Total, `SUCCESS`, and `FAILED` request counts for your tenant."],
          ["`totalInputTokens`, `totalOutputTokens`, `totalTokens`", "Summary & Record", "Normalized token counts across providers (`cachedInputTokens` also recorded)."],
          ["`provider`, `model`", "Record", "Provider-wise and model-wise attribution for each request."],
          ["`latencyMs`", "Record", "End-to-end execution latency in milliseconds."],
          ["`executionMode`", "Record", "`BYOK` or `MANAGED`."],
          ["`fallbackUsed`, `attemptCount`", "Record", "Whether automatic fallback was triggered and total provider attempts."],
          ["`cacheHits` / `cacheHit`", "Summary & Record", "Whether the response was served from Redis cache."],
          ["`status`, `errorCode`, `requestId`", "Record", "`SUCCESS` or `FAILED`, sanitized error code if failed, and correlation ID."],
        ],
      },
    ],
  },
  {
    slug: "security-best-practices",
    title: "Security Best Practices",
    description:
      "How to store keys safely, rotate credentials, and maintain tenant isolation in production.",
    category: "API Reference & Testing",
    blocks: [
      {
        type: "heading",
        id: "key-hygiene",
        level: 2,
        text: "API Key & Credential Hygiene",
      },
      {
        type: "list",
        items: [
          "**Use environment variables:** Load `MODELMESH_API_KEY` on your backend server only.",
          "**Never call ModelMesh directly from browser code:** Proxy AI requests through your own backend endpoint.",
          "**Scope permissions:** Limit each ModelMesh API key to the minimum providers and models that service needs.",
          "**Rotate regularly:** Use **Rotate** in the dashboard to replace keys without losing permissions.",
          "**Revoke vs. Delete:** Use **Revoke** to disable a key while keeping its audit row, or **Delete** to remove it permanently.",
        ],
      },
      {
        type: "heading",
        id: "gateway-protections",
        level: 2,
        text: "Built-in Gateway Protections",
      },
      {
        type: "list",
        items: [
          "**Hashed API keys:** ModelMesh stores only SHA-256 hashes of `mm_live_...` / `mm_dev_...` keys.",
          "**AES-256-GCM BYOK encryption:** Provider credentials are encrypted at rest with AAD binding and never returned in API responses or logs.",
          "**Strict tenant isolation:** Every key, provider configuration, cache entry, and usage record is scoped to its `tenantId`.",
        ],
      },
    ],
  },
  {
    slug: "troubleshooting-faq",
    title: "Troubleshooting & FAQ",
    description: "Answers to common questions about ModelMesh keys, routing, quotas, and Free Beta.",
    category: "API Reference & Testing",
    blocks: [
      {
        type: "heading",
        id: "faq-items",
        level: 2,
        text: "Frequently Asked Questions",
      },
      {
        type: "heading",
        id: "faq-key-diff",
        level: 3,
        text: "What is the difference between a provider API key and a ModelMesh API key?",
      },
      {
        type: "paragraph",
        text: "Your application sends the **ModelMesh API key** (`mm_...`) to ModelMesh. In BYOK mode, ModelMesh uses your encrypted **provider API key** (from Groq, Gemini, OpenAI, or Anthropic) to call the upstream provider.",
      },
      {
        type: "heading",
        id: "faq-managed",
        level: 3,
        text: "Can I use ModelMesh without providing my own provider API key?",
      },
      {
        type: "paragraph",
        text: "Yes. Select **Use Admin's API (Managed)** to use server-configured Groq and Gemini credentials up to 15 successful requests per 24 hours during Free Beta.",
      },
      {
        type: "heading",
        id: "faq-auto",
        level: 3,
        text: "Can ModelMesh automatically select a model?",
      },
      {
        type: "paragraph",
        text: "Yes. Send only `messages` to `POST /api/v1/chat/completions`, and ModelMesh will automatically choose an eligible, operational model from your API key's allowed providers.",
      },
      {
        type: "heading",
        id: "faq-unavailable",
        level: 3,
        text: "What happens if a provider model is unavailable?",
      },
      {
        type: "paragraph",
        text: "ModelMesh marks that `provider:model` pair unavailable and automatically falls back to another permitted, operational provider/model if one is configured on your API key.",
      },
      {
        type: "heading",
        id: "faq-billing",
        level: 3,
        text: "Does ModelMesh currently charge users?",
      },
      {
        type: "paragraph",
        text: "No. ModelMesh is currently in Free Beta with payment collection disabled. Estimated costs shown in analytics are informational only.",
      },
    ],
  },
];
