export type CodeLang = "curl" | "typescript" | "python";

export const fadeUp = {
  initial: { opacity: 0, y: 14 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, amount: 0.15 },
  transition: { duration: 0.35, ease: "easeOut" as const },
};

export const CODE_SNIPPETS: Record<CodeLang, { label: string; code: string }> = {
  curl: {
    label: "cURL",
    code: `curl -X POST https://api.modelmesh.dev/api/v1/chat/completions \\
  -H "Authorization: Bearer mm_your_api_key" \\
  -H "Content-Type: application/json" \\
  -d '{
    "messages": [
      { "role": "user", "content": "Explain circuit breakers in 2 sentences." }
    ],
    "temperature": 0.4,
    "maxTokens": 200
  }'`,
  },
  typescript: {
    label: "TypeScript",
    code: `const res = await fetch("https://api.modelmesh.dev/api/v1/chat/completions", {
  method: "POST",
  headers: {
    Authorization: \`Bearer \${process.env.MODELMESH_API_KEY}\`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    messages: [
      { role: "user", content: "Explain circuit breakers in 2 sentences." },
    ],
    temperature: 0.4,
    maxTokens: 200,
  }),
});

const { data } = await res.json();
console.log(data.provider, data.model, data.content);`,
  },
  python: {
    label: "Python",
    code: `import os
import requests

res = requests.post(
    "https://api.modelmesh.dev/api/v1/chat/completions",
    headers={"Authorization": f"Bearer {os.environ['MODELMESH_API_KEY']}"},
    json={
        "messages": [
            {"role": "user", "content": "Explain circuit breakers in 2 sentences."}
        ],
        "temperature": 0.4,
        "maxTokens": 200,
    },
    timeout=30,
)
payload = res.json()["data"]
print(payload["provider"], payload["model"], payload["content"])`,
  },
};

export const PROVIDERS = [
  {
    name: "Groq",
    modes: "BYOK + Managed",
    description:
      "Ultra-low-latency inference with live model discovery via the official Groq SDK.",
    highlights: ["Live /models discovery", "Sub-second responses", "Tool calling"],
  },
  {
    name: "Google Gemini",
    modes: "BYOK + Managed",
    description:
      "Multimodal Gemini models with normalized system instructions and token accounting.",
    highlights: ["Live v1beta discovery", "Large context windows", "Structured config"],
  },
  {
    name: "OpenAI",
    modes: "BYOK",
    description:
      "GPT-series models connected through your own encrypted OpenAI credentials.",
    highlights: ["Live /models discovery", "Quota vs rate-limit detection", "Official SDK"],
  },
  {
    name: "Anthropic",
    modes: "BYOK",
    description:
      "Claude models integrated with separate system prompts and normalized content blocks.",
    highlights: ["Live /models discovery", "200k+ context support", "Official SDK"],
  },
];

export const HOW_IT_WORKS = [
  {
    step: "01",
    title: "Choose Your Account Mode",
    description:
      "Pick Managed mode to test immediately with Free Beta quota, or BYOK mode to connect your own provider API keys.",
  },
  {
    step: "02",
    title: "Discover Eligible Models",
    description:
      "ModelMesh validates credentials, discovers available models from each provider, and tracks availability status.",
  },
  {
    step: "03",
    title: "Create a ModelMesh Key",
    description:
      "Select allowed providers with Auto Model Selection (*) or apply granular model restrictions per key.",
  },
  {
    step: "04",
    title: "Call One Unified Endpoint",
    description:
      "Send prompts to /api/v1/chat/completions. Routing, caching, retries, and fallback happen automatically.",
  },
];

export const FAQS = [
  {
    q: "Do I have to specify a model name in every API request?",
    a: "No. When you create an API key with Auto Model Selection enabled, you can omit both provider and model in POST /api/v1/chat/completions. ModelMesh selects the highest-ranked eligible discovered model automatically.",
  },
  {
    q: "What is the difference between BYOK and Managed mode?",
    a: "In BYOK mode, you connect your own Groq, Gemini, OpenAI, or Anthropic API keys—encrypted at rest with AES-256-GCM and never exposed back to the browser. In Managed mode, you can immediately use server-configured Groq and Gemini credentials under the Free Beta 24-hour quota.",
  },
  {
    q: "What happens if a model is deprecated or hits a rate limit?",
    a: "ModelMesh distinguishes temporary HTTP 429 rate limits from permanent model-unavailable or quota-exhausted errors, marks the affected model accordingly, and automatically falls back to another eligible model allowed by your API key.",
  },
  {
    q: "Is ModelMesh free to use right now?",
    a: "Yes. ModelMesh is currently in Free Beta with no paid plans, no credit card requirement, and no payment collection.",
  },
  {
    q: "Are my prompts or provider API keys exposed in logs?",
    a: "No. Provider credentials are encrypted with AES-256-GCM in PostgreSQL and never returned in API responses or logs. Usage records store sanitized metadata such as provider, model, token counts, latency, and status.",
  },
];
