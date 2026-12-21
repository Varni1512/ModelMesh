import type { LLMProvider } from "../../services/providers/interfaces/llm-provider.interface.js";
import type { ProviderId } from "../../types/llm.types.js";

/**
 * Bounded per-tenant SDK adapter cache keyed by tenantId, providerId, mode,
 * and credential version/timestamp so SDK clients are never shared across tenants
 * and are immediately invalidated on credential rotation or revocation.
 */
export class TenantProviderClientCache {
  private readonly cache = new Map<string, LLMProvider>();
  private readonly maxEntries: number;

  constructor(maxEntries = 200) {
    this.maxEntries = Math.max(10, maxEntries);
  }

  public static buildKey(params: {
    tenantId: string;
    providerId: ProviderId;
    mode: "BYOK" | "MANAGED";
    credentialFingerprint: string;
  }): string {
    return `${params.tenantId}:${params.providerId}:${params.mode}:${params.credentialFingerprint}`;
  }

  public get(key: string): LLMProvider | undefined {
    const existing = this.cache.get(key);
    if (existing) {
      // Refresh LRU order
      this.cache.delete(key);
      this.cache.set(key, existing);
    }
    return existing;
  }

  public set(key: string, adapter: LLMProvider): void {
    if (this.cache.has(key)) {
      this.cache.delete(key);
    } else if (this.cache.size >= this.maxEntries) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) {
        this.cache.delete(oldest);
      }
    }
    this.cache.set(key, adapter);
  }

  public invalidateTenantProvider(
    tenantId: string,
    providerId: ProviderId
  ): void {
    const prefix = `${tenantId}:${providerId}:`;
    for (const key of this.cache.keys()) {
      if (key.startsWith(prefix)) {
        this.cache.delete(key);
      }
    }
  }

  public clear(): void {
    this.cache.clear();
  }
}
