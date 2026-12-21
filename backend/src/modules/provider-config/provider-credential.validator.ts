import Anthropic from "@anthropic-ai/sdk";
import type { CredentialValidationStatus, ProviderType } from "@prisma/client";
import Groq from "groq-sdk";
import OpenAI from "openai";

export interface CredentialValidationOutcome {
  status: CredentialValidationStatus;
  errorCode?: string;
  errorMessage?: string;
}

export interface ProviderValidationClients {
  validateGroq?: (apiKey: string, timeoutMs: number) => Promise<void>;
  validateOpenAI?: (apiKey: string, timeoutMs: number) => Promise<void>;
  validateGemini?: (apiKey: string, timeoutMs: number) => Promise<void>;
  validateAnthropic?: (apiKey: string, timeoutMs: number) => Promise<void>;
}

interface HttpStatusError {
  status?: number;
  statusCode?: number;
  code?: string;
  type?: string;
  name?: string;
  message?: string;
}

function classifyValidationError(error: unknown): CredentialValidationOutcome {
  const err =
    typeof error === "object" && error !== null
      ? (error as HttpStatusError)
      : {};
  const status = err.status ?? err.statusCode;
  const msg = err.message ?? "";

  if (status === 401 || status === 403 || err.name === "AuthenticationError") {
    return {
      status: "INVALID",
      errorCode: "INVALID_CREDENTIALS",
      errorMessage: "Provider rejected the API key.",
    };
  }

  if (
    status === 400 &&
    /credit balance|billing|purchase credits|insufficient/i.test(msg)
  ) {
    return {
      status: "QUOTA_EXHAUSTED",
      errorCode: "QUOTA_EXHAUSTED",
      errorMessage: "Provider account credit balance or quota is exhausted.",
    };
  }

  if (status === 429) {
    if (/quota|credit|billing|insufficient/i.test(msg) || err.code === "credit_balance_exhausted") {
      return {
        status: "QUOTA_EXHAUSTED",
        errorCode: "QUOTA_EXHAUSTED",
        errorMessage: "Provider account credit balance or quota is exhausted.",
      };
    }
    return {
      status: "TEMPORARILY_UNAVAILABLE",
      errorCode: "RATE_LIMITED",
      errorMessage: "Provider rate limit reached during validation.",
    };
  }

  if (status === 400 || status === 404) {
    return {
      status: "INVALID",
      errorCode: "INVALID_REQUEST",
      errorMessage: "Provider rejected the validation request.",
    };
  }

  return {
    status: "TEMPORARILY_UNAVAILABLE",
    errorCode: "PROVIDER_UNAVAILABLE",
    errorMessage: "Provider could not be reached for validation.",
  };
}

/**
 * Validates customer BYOK credentials using lightweight, low-cost official SDK calls.
 */
export class ProviderCredentialValidator {
  private readonly clients: ProviderValidationClients;
  private readonly timeoutMs: number;

  constructor(
    clients: ProviderValidationClients = {},
    timeoutMs = 8000
  ) {
    this.clients = clients;
    this.timeoutMs = timeoutMs;
  }

  public async validate(
    provider: ProviderType,
    apiKey: string
  ): Promise<CredentialValidationOutcome> {
    try {
      switch (provider) {
        case "GROQ":
          await this.runGroqValidation(apiKey);
          break;
        case "OPENAI":
          await this.runOpenAIValidation(apiKey);
          break;
        case "GEMINI":
          await this.runGeminiValidation(apiKey);
          break;
        case "ANTHROPIC":
          await this.runAnthropicValidation(apiKey);
          break;
      }

      return { status: "VALID" };
    } catch (error) {
      return classifyValidationError(error);
    }
  }

  private async runGroqValidation(apiKey: string): Promise<void> {
    if (this.clients.validateGroq) {
      return this.clients.validateGroq(apiKey, this.timeoutMs);
    }
    const client = new Groq({ apiKey, timeout: this.timeoutMs });
    await client.models.list();
  }

  private async runOpenAIValidation(apiKey: string): Promise<void> {
    if (this.clients.validateOpenAI) {
      return this.clients.validateOpenAI(apiKey, this.timeoutMs);
    }
    const client = new OpenAI({ apiKey, timeout: this.timeoutMs });
    await client.models.list();
  }

  private async runGeminiValidation(apiKey: string): Promise<void> {
    if (this.clients.validateGemini) {
      return this.clients.validateGemini(apiKey, this.timeoutMs);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1",
        {
          headers: { "x-goog-api-key": apiKey },
          signal: controller.signal,
        }
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        throw Object.assign(new Error(body?.error?.message || "Gemini error"), {
          status: res.status,
        });
      }
    } finally {
      clearTimeout(timer);
    }
  }

  private async runAnthropicValidation(apiKey: string): Promise<void> {
    if (this.clients.validateAnthropic) {
      return this.clients.validateAnthropic(apiKey, this.timeoutMs);
    }
    const client = new Anthropic({ apiKey, timeout: this.timeoutMs });
    await client.models.list({ limit: 1 });
  }
}
