import type { DocPage } from "@/components/docs/docs-types";

export const CORE_CONCEPT_PAGES: DocPage[] = [
  {
    slug: "api-keys",
    title: "Understanding API Keys",
    description:
      "The difference between ModelMesh API keys and Provider API keys, permissions, rotation, revocation, and permanent deletion.",
    category: "Core Concepts",
    blocks: [
      {
        type: "heading",
        id: "two-key-types",
        level: 2,
        text: "ModelMesh API Keys vs. Provider API Keys",
      },
      {
        type: "paragraph",
        text: "ModelMesh separates the credential your application uses from the credentials ModelMesh uses to talk to upstream AI vendors.",
      },
      {
        type: "table",
        headers: ["Key Type", "Where Created", "Who Uses It", "Purpose"],
        rows: [
          [
            "**ModelMesh API Key** (`mm_live_...` or `mm_dev_...`)",
            "ModelMesh Dashboard → API Keys",
            "Your backend application",
            "Authenticates requests to `POST /api/v1/chat/completions` and enforces allowed providers, models, and default routing strategy.",
          ],
          [
            "**Provider API Key** (Groq, Gemini, OpenAI, Anthropic)",
            "Vendor console (entered in Provider Settings for BYOK)",
            "ModelMesh Gateway server",
            "Authenticates upstream LLM requests in BYOK mode. Encrypted at rest with AES-256-GCM.",
          ],
        ],
      },
      {
        type: "callout",
        variant: "important",
        title: "Never Expose Keys in Frontend Code",
        text: "Never embed either a ModelMesh API key or a provider API key in browser JavaScript, React components, or mobile app bundles. Always call ModelMesh from your own backend server using environment variables.",
      },
      {
        type: "heading",
        id: "key-configuration",
        level: 2,
        text: "Creating and Configuring a Key",
      },
      {
        type: "list",
        items: [
          "**Name:** A human-readable label (up to 120 characters) to identify which service or environment uses the key.",
          "**Environment prefix:** `mm_live_...` for production or `mm_dev_...` for development.",
          "**Provider & model permissions (`allowedModels`):** Every key must select at least one operational provider and model. Requests to unpermitted providers or models are rejected with `403 FORBIDDEN`.",
          "**Default routing strategy (`defaultRoutingStrategy`):** Used whenever a request omits `provider` and `model`. Defaults to `balanced`.",
        ],
      },
      {
        type: "heading",
        id: "lifecycle-actions",
        level: 2,
        text: "Rotate, Revoke, and Permanently Delete",
      },
      {
        type: "table",
        headers: ["Action", "Effect on Key", "Historical Usage Records", "When to Use"],
        rows: [
          [
            "**Rotate**",
            "Revokes the old secret and generates a new key with the same name, permissions, and routing strategy.",
            "Preserved",
            "Scheduled secret rotation or suspected exposure.",
          ],
          [
            "**Revoke**",
            "Immediately sets `revokedAt` and blocks authentication, while keeping the key metadata row visible in your audit history.",
            "Preserved",
            "Decommissioning a service while keeping an audit trail of past keys.",
          ],
          [
            "**Delete**",
            "Permanently removes the key record from the database and active view. Immediately blocks authentication.",
            "Preserved (`apiKeyId` becomes `null`)",
            "Removing unused or test keys permanently.",
          ],
        ],
      },
    ],
  },
  {
    slug: "execution-modes",
    title: "Execution Modes (BYOK & Managed)",
    description:
      "How BYOK and Managed API modes work, how credentials are isolated, and Free Beta quota rules.",
    category: "Core Concepts",
    blocks: [
      {
        type: "heading",
        id: "byok-mode",
        level: 2,
        text: "BYOK — Bring Your Own Key",
      },
      {
        type: "paragraph",
        text: "In BYOK mode, you connect your own Groq, Google Gemini, OpenAI, or Anthropic API keys. ModelMesh encrypts your keys with AES-256-GCM, validates them against the provider, and executes upstream LLM requests on your behalf.",
      },
      {
        type: "list",
        ordered: true,
        items: [
          "Select **Use My Own API Keys (BYOK)** during onboarding or in **Settings**.",
          "Open **Provider Settings**, choose a provider, and paste your vendor API key.",
          "Click **Validate** so ModelMesh verifies the credential and marks it `VALID`.",
          "Create a ModelMesh API key and select the validated providers/models you want that key to access.",
          "Send requests from your application to ModelMesh using your ModelMesh API key—never directly to the provider.",
        ],
      },
      {
        type: "callout",
        variant: "note",
        title: "Upstream Provider Billing",
        text: "In BYOK mode, usage is billed directly by your LLM provider on your provider account. ModelMesh does not charge or deduct wallet credits.",
      },
      {
        type: "heading",
        id: "managed-mode",
        level: 2,
        text: "Managed API (Free Beta)",
      },
      {
        type: "paragraph",
        text: "In Managed mode, ModelMesh uses administrator-configured server credentials so you can test and integrate immediately without creating provider accounts first.",
      },
      {
        type: "list",
        items: [
          "**Available providers:** Groq and Google Gemini (when configured and operational on the server). OpenAI and Anthropic are not exposed in Managed mode.",
          "**Free Beta quota:** Managed accounts are limited to **15 successful chat requests per 24-hour window** across all API keys belonging to the account.",
          "**Failed requests do not consume quota:** If all eligible providers fail, the slot is released.",
          "**Cached hits:** Cached successful responses count consistently toward the 15/24h quota.",
          "**No payments:** ModelMesh is in Free Beta; payment collection, wallet top-ups, and paid subscriptions are disabled.",
        ],
      },
    ],
  },
  {
    slug: "routing-and-fallback",
    title: "Routing and Fallback",
    description:
      "How ModelMesh selects models automatically, supported routing strategies, model availability checks, and permission-scoped fallback.",
    category: "Core Concepts",
    blocks: [
      {
        type: "heading",
        id: "automatic-vs-explicit",
        level: 2,
        text: "Automatic Selection vs. Explicit Selection",
      },
      {
        type: "paragraph",
        text: "When your request omits `provider` and `model` (or passes `\"auto\"`), ModelMesh enters automatic routing mode. Before ranking candidates, the Routing Engine filters the catalog by:",
      },
      {
        type: "list",
        items: [
          "**API key permissions:** Only providers and models listed in the key's `allowedModels` are eligible.",
          "**Execution mode:** Managed mode only permits server-configured Groq and Gemini; BYOK mode only permits your tenant's validated BYOK providers.",
          "**Provider & model availability:** Unconfigured providers, providers in health cooldown, and models marked unavailable (`404` / not accessible) are excluded.",
          "**Constraints:** Models exceeding context-window limits, `maxOutputTokens`, `maxEstimatedCost`, or `maxLatencyMs` are excluded.",
        ],
      },
      {
        type: "heading",
        id: "routing-strategies",
        level: 2,
        text: "Routing Strategies",
      },
      {
        type: "table",
        headers: ["Strategy", "Behavior", "Best For"],
        rows: [
          ["`balanced` (default)", "Weighted score combining estimated cost, observed/initial latency, and provider availability.", "General-purpose production traffic."],
          ["`cost_optimized`", "Selects the eligible model with the lowest estimated request cost.", "High-volume, budget-sensitive tasks."],
          ["`latency_optimized`", "Selects the eligible model with the lowest rolling average observed latency.", "Interactive chat and real-time UX."],
          ["`availability_optimized`", "Prioritizes providers with the highest observed success rate and closed circuit breakers.", "Reliability-critical workloads."],
          ["`explicit`", "Executes the exact `provider` and `model` specified in the request (if permitted).", "When a specific model is required."],
        ],
      },
      {
        type: "heading",
        id: "fallback-behavior",
        level: 2,
        text: "How Fallback Works",
      },
      {
        type: "paragraph",
        text: "If the primary selected candidate fails with a retryable error (timeout, `429` rate limit, `5xx` upstream error) or a model-availability error (`404` / model not accessible), ModelMesh advances to the next eligible candidate in the ranked list—strictly within your API key's `allowedModels`.",
      },
      {
        type: "callout",
        variant: "warning",
        title: "When Fallback Does NOT Trigger",
        text: "Invalid API keys (`401`/`403`), malformed request payloads (`PROVIDER_BAD_REQUEST` / `VALIDATION_ERROR`), and unauthorized explicit model requests (`403 FORBIDDEN`) never trigger fallback to another provider.",
      },
    ],
  },
];
