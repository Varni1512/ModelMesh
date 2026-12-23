import Groq from "groq-sdk";
import { env } from "../../config/env.js";
import type { ProviderId } from "../../types/llm.types.js";

export interface ModelAvailabilityTracker {
  isModelAvailable(providerId: string, modelId: string, nowMs?: number): boolean;
  markUnavailable(
    providerId: string,
    modelId: string,
    ttlMs?: number,
    nowMs?: number
  ): void;
  clearUnavailable(providerId: string, modelId: string): void;
  getLiveAvailableModels?(providerId: ProviderId): Promise<Set<string> | null>;
}

const DEFAULT_UNAVAILABLE_TTL_MS = 10 * 60 * 1000;
const LIVE_CACHE_TTL_MS = 5 * 60 * 1000;

interface LiveModelCacheEntry {
  models: Set<string> | null;
  expiresAtMs: number;
}

/**
 * Tracks runtime model unavailability (e.g. 404/model-not-found from a provider)
 * and optionally caches live provider model listings for Managed credentials.
 */
export class InMemoryModelAvailabilityTracker implements ModelAvailabilityTracker {
  private readonly unavailableUntil = new Map<string, number>();
  private readonly liveModelCache = new Map<string, LiveModelCacheEntry>();

  private static makeKey(providerId: string, modelId: string): string {
    return `${providerId.toLowerCase()}:${modelId}`;
  }

  public isModelAvailable(
    providerId: string,
    modelId: string,
    nowMs: number = Date.now()
  ): boolean {
    const key = InMemoryModelAvailabilityTracker.makeKey(providerId, modelId);
    const expiresAt = this.unavailableUntil.get(key);
    if (expiresAt === undefined) {
      return true;
    }
    if (nowMs >= expiresAt) {
      this.unavailableUntil.delete(key);
      return true;
    }
    return false;
  }

  public markUnavailable(
    providerId: string,
    modelId: string,
    ttlMs: number = DEFAULT_UNAVAILABLE_TTL_MS,
    nowMs: number = Date.now()
  ): void {
    const key = InMemoryModelAvailabilityTracker.makeKey(providerId, modelId);
    this.unavailableUntil.set(key, nowMs + Math.max(1_000, ttlMs));
  }

  public clearUnavailable(providerId: string, modelId: string): void {
    this.unavailableUntil.delete(
      InMemoryModelAvailabilityTracker.makeKey(providerId, modelId)
    );
  }

  public async getLiveAvailableModels(
    providerId: ProviderId
  ): Promise<Set<string> | null> {
  if (process.env.NODE_ENV === "test") {
      return null;
    }

    const now = Date.now();
    const cached = this.liveModelCache.get(providerId);
    if (cached && now < cached.expiresAtMs) {
      return cached.models;
    }

    let models: Set<string> | null = null;
    try {
      if (providerId === "groq" && env.groqApiKey) {
        const client = new Groq({ apiKey: env.groqApiKey, timeout: 4000 });
        const list = await client.models.list();
        models = new Set(
          (list.data ?? [])
            .map((m) => m.id)
            .filter((id): id is string => typeof id === "string" && id.length > 0)
        );
      } else if (providerId === "gemini" && env.geminiApiKey) {
        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(env.geminiApiKey)}`,
          { signal: AbortSignal.timeout(4000) }
        );
        if (resp.ok) {
          const data = (await resp.json()) as {
            models?: Array<{
              name?: string;
              supportedGenerationMethods?: string[];
            }>;
          };
          models = new Set(
            (data.models ?? [])
              .filter(
                (m) =>
                  typeof m.name === "string" &&
                  (m.supportedGenerationMethods ?? []).includes("generateContent")
              )
              .map((m) => m.name!.replace(/^models\//, ""))
          );
        }
      }
    } catch {
      // Safe fallback: if live listing fails, do not falsely block configured models.
      models = null;
    }

    this.liveModelCache.set(providerId, {
      models,
      expiresAtMs: now + (models ? LIVE_CACHE_TTL_MS : 30_000),
    });
    return models;
  }
}
