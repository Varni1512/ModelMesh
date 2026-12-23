import { API_BASE_URL } from "@/lib/api-client";
import type { DocPage } from "@/components/docs/docs-types";

export const GETTING_STARTED_PAGES: DocPage[] = [
  {
    slug: "overview",
    title: "Overview",
    description:
      "What ModelMesh is, how an LLM gateway works, supported providers, and the request lifecycle.",
    category: "Getting Started",
    blocks: [
      {
        type: "heading",
        id: "what-is-modelmesh",
        level: 2,
        text: "What is ModelMesh?",
      },
      {
        type: "paragraph",
        text: "ModelMesh is a centralized LLM gateway. Instead of writing separate SDK integrations, retry loops, and credential storage for every AI vendor in your application, your backend sends one standardized HTTP request to ModelMesh.",
      },
      {
        type: "paragraph",
        text: "ModelMesh authenticates your request, checks your API key permissions, selects an eligible provider and model using your configured routing strategy, executes the request with retries and automatic fallback, and records usage analytics.",
      },
      {
        type: "heading",
        id: "problems-solved",
        level: 2,
        text: "What Problems Does It Solve?",
      },
      {
        type: "list",
        items: [
          "**Single unified API:** Call Groq, Google Gemini, OpenAI, and Anthropic through one `POST /api/v1/chat/completions` endpoint.",
          "**Automatic model selection:** Send only `messages` and let ModelMesh choose the best permitted model automatically.",
          "**Automatic fallback & circuit breakers:** When a provider times out, hits a rate limit, or reports an unavailable model, ModelMesh automatically falls back to another permitted provider.",
          "**Per-key permissions:** Restrict each ModelMesh API key to specific providers and models.",
          "**BYOK and Managed modes:** Use your own encrypted provider keys (BYOK) or start immediately in Managed mode during Free Beta.",
          "**Response caching & rate limiting:** Redis-backed caching and per-tenant/per-provider rate limits protect latency and quotas.",
        ],
      },
      {
        type: "heading",
        id: "supported-providers",
        level: 2,
        text: "Supported Providers",
      },
      {
        type: "table",
        headers: ["Provider", "BYOK Mode", "Managed Mode (Free Beta)", "Example Catalog Models"],
        rows: [
          ["Groq", "Supported", "Supported", "`openai/gpt-oss-20b`, `openai/gpt-oss-120b`"],
          ["Google Gemini", "Supported", "Supported", "`gemini-3-flash-preview`, `gemini-3.1-pro-preview`"],
          ["OpenAI", "Supported", "Not exposed in Managed", "`gpt-4o-mini`, `gpt-4o`"],
          ["Anthropic", "Supported", "Not exposed in Managed", "`claude-3-5-haiku-latest`, `claude-3-5-sonnet-latest`"],
        ],
      },
      {
        type: "callout",
        variant: "note",
        title: "Free Beta Status",
        text: "ModelMesh is currently in Free Beta. Payment collection, wallet deductions, and paid subscriptions are disabled. Managed mode includes a 15 successful requests per 24-hour window quota per account for platform cost protection.",
      },
      {
        type: "heading",
        id: "request-lifecycle",
        level: 2,
        text: "Basic Request Lifecycle",
      },
      {
        type: "list",
        ordered: true,
        items: [
          "Your backend sends `POST /api/v1/chat/completions` with `Authorization: Bearer <MODELMESH_API_KEY>`.",
          "ModelMesh validates the API key, loads tenant mode (`BYOK` or `MANAGED`), `allowedModels`, and `defaultRoutingStrategy`.",
          "Redis cache is checked (unless `x-cache-bypass: true` or `cache.bypass: true` is set).",
          "The [Routing Engine](/docs/routing-and-fallback) filters operational, healthy, available, and permitted models and ranks candidates.",
          "The Execution Orchestrator calls the selected provider (using your encrypted BYOK key or ModelMesh's Managed key), retrying transient failures and falling back to another permitted model if needed.",
          "ModelMesh returns a standardized JSON response with `provider`, `model`, `content`, `usage`, `latencyMs`, `routing`, and `cache` metadata.",
        ],
      },
    ],
  },
  {
    slug: "quickstart",
    title: "Quickstart",
    description:
      "Go from zero to your first working ModelMesh API call in a few minutes.",
    category: "Getting Started",
    blocks: [
      {
        type: "heading",
        id: "step-1-account",
        level: 2,
        text: "1. Create an Account and Choose a Mode",
      },
      {
        type: "list",
        ordered: true,
        items: [
          "Open the ModelMesh dashboard and register an account (or sign in).",
          "Choose your execution mode on the mode selection screen: **Use Admin's API (Managed)** to test immediately with Groq and Gemini, or **Use My Own API Keys (BYOK)** to connect your own provider credentials.",
        ],
      },
      {
        type: "heading",
        id: "step-2-provider",
        level: 2,
        text: "2. Configure Providers (BYOK Only)",
      },
      {
        type: "paragraph",
        text: "If you selected **BYOK**, open **Provider Settings** in the dashboard, paste your provider API key (for Groq, Gemini, OpenAI, or Anthropic), and click **Validate** so ModelMesh marks the provider operational. If you selected **Managed**, skip this step.",
      },
      {
        type: "heading",
        id: "step-3-key",
        level: 2,
        text: "3. Create a ModelMesh API Key",
      },
      {
        type: "list",
        ordered: true,
        items: [
          "Open **API Key Creation** in the dashboard and click **Create API Key**.",
          "Give the key a name (for example, `my-backend-service`), pick an environment (`mm_live_...` or `mm_dev_...`), and select your **Preferred Routing Strategy** (`Balanced (Default)` is recommended).",
          "Select the providers and models this key is allowed to call.",
          "Copy the plaintext key immediately—ModelMesh stores only a SHA-256 hash and cannot display it again.",
        ],
      },
      {
        type: "heading",
        id: "step-4-request",
        level: 2,
        text: "4. Send Your First Request",
      },
      {
        type: "paragraph",
        text: "Store your key in an environment variable called `MODELMESH_API_KEY`. Notice that you only need to send `messages`—ModelMesh automatically chooses an eligible model from your key's allowed providers.",
      },
      {
        type: "code",
        title: "Minimal Automatic-Routing Request",
        snippets: [
          {
            language: "curl",
            code: `export MODELMESH_API_KEY="mm_dev_your_key_here"

curl -X POST "${API_BASE_URL}/chat/completions" \\
  -H "Authorization: Bearer $MODELMESH_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "messages": [
      { "role": "user", "content": "Explain how an LLM gateway works in 2 sentences." }
    ]
  }'`,
          },
          {
            language: "javascript",
            code: `const response = await fetch("${API_BASE_URL}/chat/completions", {
  method: "POST",
  headers: {
    "Authorization": \`Bearer \${process.env.MODELMESH_API_KEY}\`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    messages: [
      { role: "user", content: "Explain how an LLM gateway works in 2 sentences." },
    ],
  }),
});

const json = await response.json();
if (!response.ok) throw new Error(json.error?.message || "Gateway error");
console.log(json.data.provider, json.data.model, json.data.content);`,
          },
          {
            language: "python",
            code: `import os
import requests

resp = requests.post(
    "${API_BASE_URL}/chat/completions",
    headers={
        "Authorization": f"Bearer {os.environ['MODELMESH_API_KEY']}",
        "Content-Type": "application/json",
    },
    json={
        "messages": [
            {"role": "user", "content": "Explain how an LLM gateway works in 2 sentences."}
        ]
    },
    timeout=30,
)
resp.raise_for_status()
data = resp.json()["data"]
print(data["provider"], data["model"], data["content"])`,
          },
        ],
      },
      {
        type: "heading",
        id: "step-5-response",
        level: 2,
        text: "5. Understand the Response",
      },
      {
        type: "code",
        title: "Sample 200 OK Response",
        snippets: [
          {
            language: "json",
            code: `{
  "success": true,
  "data": {
    "provider": "groq",
    "model": "openai/gpt-oss-20b",
    "content": "An LLM gateway sits between your application and AI providers...",
    "usage": {
      "promptTokens": 19,
      "completionTokens": 42,
      "totalTokens": 61
    },
    "latencyMs": 384,
    "routing": {
      "strategy": "balanced",
      "provider": "groq",
      "model": "openai/gpt-oss-20b",
      "executionMode": "MANAGED",
      "originalProvider": "groq",
      "originalModel": "openai/gpt-oss-20b",
      "fallbackUsed": false,
      "attemptCount": 1,
      "retryCount": 0,
      "attemptedProviders": ["groq"],
      "attemptedModels": ["openai/gpt-oss-20b"],
      "totalLatencyMs": 386,
      "estimatedCost": { "amount": 0.00001402, "currency": "USD" },
      "selectionReason": "Best balanced score across cost, latency, and provider availability"
    }
  }
}`,
          },
        ],
      },
      {
        type: "callout",
        variant: "tip",
        title: "Next Steps",
        text: "Read [Understanding API Keys](/docs/api-keys) or jump directly to your language guide under Integration Guides.",
      },
    ],
  },
];
