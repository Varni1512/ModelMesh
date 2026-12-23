import { API_BASE_URL } from "@/lib/api-client";
import type { DocPage } from "@/components/docs/docs-types";

export const PROVIDER_PAGES: DocPage[] = [
  {
    slug: "provider-groq",
    title: "Groq Provider Guide",
    description:
      "Configure, validate, route, and troubleshoot Groq models through ModelMesh.",
    category: "Provider Guides",
    blocks: [
      {
        type: "heading",
        id: "groq-overview",
        level: 2,
        text: "Overview",
      },
      {
        type: "paragraph",
        text: "Groq provides ultra-low-latency inference. It is supported in both **Managed Mode** (Free Beta) and **BYOK Mode** via the official `groq-sdk` adapter.",
      },
      {
        type: "heading",
        id: "groq-setup",
        level: 2,
        text: "Obtaining and Configuring a Groq API Key (BYOK)",
      },
      {
        type: "list",
        ordered: true,
        items: [
          "Sign in to the [Groq Console](https://console.groq.com/keys) and create an API key.",
          "In ModelMesh, open **Provider Settings → Groq**, paste the key, and click **Save & Validate**.",
          "ModelMesh verifies the key using `groq.models.list()` and marks it `VALID`.",
          "In **API Keys**, create or edit a ModelMesh key and select the Groq models you want to allow.",
        ],
      },
      {
        type: "heading",
        id: "groq-models",
        level: 2,
        text: "Catalog Models (Examples)",
      },
      {
        type: "table",
        headers: ["Model ID", "Max Context", "Max Output", "Capabilities"],
        rows: [
          ["`openai/gpt-oss-20b`", "131,072", "16,384", "text, streaming, structured_output, tool_calling"],
          ["`openai/gpt-oss-120b`", "131,072", "16,384", "text, streaming, structured_output, tool_calling"],
        ],
      },
      {
        type: "callout",
        variant: "note",
        title: "Model Access Depends on Account",
        text: "Available models and rate limits depend on your Groq account tier and may change over time. If a model is inaccessible on Groq, ModelMesh automatically marks it unavailable and falls back to another permitted provider such as Gemini.",
      },
      {
        type: "heading",
        id: "groq-explicit",
        level: 2,
        text: "Explicit Groq Request Example",
      },
      {
        type: "code",
        snippets: [
          {
            language: "curl",
            code: `curl -X POST "${API_BASE_URL}/chat/completions" \\
  -H "Authorization: Bearer $MODELMESH_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "provider": "groq",
    "model": "openai/gpt-oss-20b",
    "messages": [
      { "role": "user", "content": "Hello ModelMesh!" }
    ]
  }'`,
          },
        ],
      },
      {
        type: "heading",
        id: "groq-troubleshooting",
        level: 2,
        text: "Common Errors & Troubleshooting",
      },
      {
        type: "list",
        items: [
          "**`401 PROVIDER_AUTH_ERROR`:** Your BYOK Groq key is invalid or revoked. Rotate it in Provider Settings.",
          "**`400 PROVIDER_MODEL_UNAVAILABLE`:** The requested model is not accessible on Groq. In automatic routing, ModelMesh falls back to another permitted provider.",
          "**`429 PROVIDER_RATE_LIMIT`:** Upstream Groq rate limit reached; ModelMesh retries with backoff or falls back if another provider is permitted.",
        ],
      },
    ],
  },
  {
    slug: "provider-gemini",
    title: "Google Gemini Provider Guide",
    description:
      "Configure, validate, route, and troubleshoot Google Gemini models through ModelMesh.",
    category: "Provider Guides",
    blocks: [
      {
        type: "heading",
        id: "gemini-overview",
        level: 2,
        text: "Overview",
      },
      {
        type: "paragraph",
        text: "Google Gemini is supported in both **Managed Mode** (Free Beta) and **BYOK Mode** via the official `@google/generative-ai` SDK adapter. ModelMesh automatically maps `system` messages to `systemInstruction` and `assistant` roles to Gemini's `model` role.",
      },
      {
        type: "heading",
        id: "gemini-setup",
        level: 2,
        text: "Obtaining and Configuring a Gemini API Key (BYOK)",
      },
      {
        type: "list",
        ordered: true,
        items: [
          "Generate an API key in [Google AI Studio](https://aistudio.google.com/apikey).",
          "Open **Provider Settings → Google Gemini**, paste the key, and click **Save & Validate**.",
          "Select permitted Gemini models on your ModelMesh API key.",
        ],
      },
      {
        type: "heading",
        id: "gemini-models",
        level: 2,
        text: "Catalog Models (Examples)",
      },
      {
        type: "table",
        headers: ["Model ID", "Max Context", "Max Output", "Capabilities"],
        rows: [
          ["`gemini-3-flash-preview`", "1,000,000", "8,192", "text, streaming, structured_output, tool_calling, vision"],
          ["`gemini-3.1-pro-preview`", "1,000,000", "8,192", "text, streaming, structured_output, tool_calling, vision"],
        ],
      },
      {
        type: "heading",
        id: "gemini-explicit",
        level: 2,
        text: "Explicit Gemini Request Example",
      },
      {
        type: "code",
        snippets: [
          {
            language: "curl",
            code: `curl -X POST "${API_BASE_URL}/chat/completions" \\
  -H "Authorization: Bearer $MODELMESH_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "provider": "gemini",
    "model": "gemini-3-flash-preview",
    "messages": [
      { "role": "user", "content": "Summarize CAP theorem in 3 bullets." }
    ]
  }'`,
          },
        ],
      },
      {
        type: "heading",
        id: "gemini-troubleshooting",
        level: 2,
        text: "Common Errors & Troubleshooting",
      },
      {
        type: "list",
        items: [
          "**`402 PROVIDER_QUOTA_EXCEEDED` / `429 PROVIDER_RATE_LIMIT`:** Google AI Studio free-tier or billing quota exceeded.",
          "**`400 PROVIDER_MODEL_UNAVAILABLE`:** Requested Gemini model ID is not available for `generateContent` on your key.",
        ],
      },
    ],
  },
  {
    slug: "provider-openai",
    title: "OpenAI Provider Guide",
    description:
      "Configure and use OpenAI models in BYOK mode through ModelMesh.",
    category: "Provider Guides",
    blocks: [
      {
        type: "heading",
        id: "openai-overview",
        level: 2,
        text: "Overview",
      },
      {
        type: "paragraph",
        text: "OpenAI is supported in **BYOK Mode** via the official `openai` SDK adapter. It is not exposed in Managed Free Beta mode.",
      },
      {
        type: "heading",
        id: "openai-setup",
        level: 2,
        text: "Configuring OpenAI (BYOK)",
      },
      {
        type: "list",
        ordered: true,
        items: [
          "Create an API key in the [OpenAI Platform](https://platform.openai.com/api-keys) and ensure your OpenAI billing account has active credits.",
          "In ModelMesh, switch to BYOK mode if needed, open **Provider Settings → OpenAI**, paste your key, and validate it.",
          "Allow `gpt-4o-mini` or `gpt-4o` on your ModelMesh API key.",
        ],
      },
      {
        type: "heading",
        id: "openai-models",
        level: 2,
        text: "Catalog Models (Examples)",
      },
      {
        type: "table",
        headers: ["Model ID", "Max Context", "Max Output", "Capabilities"],
        rows: [
          ["`gpt-4o-mini`", "128,000", "16,384", "text, streaming, structured_output, tool_calling, vision"],
          ["`gpt-4o`", "128,000", "16,384", "text, streaming, structured_output, tool_calling, vision"],
        ],
      },
      {
        type: "heading",
        id: "openai-troubleshooting",
        level: 2,
        text: "Common Errors",
      },
      {
        type: "list",
        items: [
          "**`402 PROVIDER_QUOTA_EXCEEDED`:** OpenAI returned `insufficient_quota`. ModelMesh does not retry exhausted billing credits on the same provider.",
          "**`401 PROVIDER_AUTH_ERROR`:** Invalid or revoked OpenAI API key.",
        ],
      },
    ],
  },
  {
    slug: "provider-anthropic",
    title: "Anthropic Provider Guide",
    description:
      "Configure and use Anthropic Claude models in BYOK mode through ModelMesh.",
    category: "Provider Guides",
    blocks: [
      {
        type: "heading",
        id: "anthropic-overview",
        level: 2,
        text: "Overview",
      },
      {
        type: "paragraph",
        text: "Anthropic Claude is supported in **BYOK Mode** via the official `@anthropic-ai/sdk` adapter. ModelMesh extracts `system` messages into Anthropic's top-level `system` parameter and maps `user`/`assistant` messages automatically.",
      },
      {
        type: "heading",
        id: "anthropic-setup",
        level: 2,
        text: "Configuring Anthropic (BYOK)",
      },
      {
        type: "list",
        ordered: true,
        items: [
          "Create an API key in the [Anthropic Console](https://console.anthropic.com/settings/keys) with active API credits.",
          "Open **Provider Settings → Anthropic** in ModelMesh, save your key, and click **Validate**.",
          "Enable `claude-3-5-haiku-latest` or `claude-3-5-sonnet-latest` in your ModelMesh API key permissions.",
        ],
      },
      {
        type: "heading",
        id: "anthropic-models",
        level: 2,
        text: "Catalog Models (Examples)",
      },
      {
        type: "table",
        headers: ["Model ID", "Max Context", "Max Output", "Capabilities"],
        rows: [
          ["`claude-3-5-haiku-latest`", "200,000", "8,192", "text, streaming, tool_calling, vision"],
          ["`claude-3-5-sonnet-latest`", "200,000", "8,192", "text, streaming, tool_calling, vision"],
        ],
      },
      {
        type: "heading",
        id: "anthropic-troubleshooting",
        level: 2,
        text: "Common Errors",
      },
      {
        type: "list",
        items: [
          "**`402 PROVIDER_QUOTA_EXCEEDED`:** Anthropic credit balance is insufficient.",
          "**`401 PROVIDER_AUTH_ERROR`:** Invalid Anthropic `x-api-key`.",
        ],
      },
    ],
  },
];
