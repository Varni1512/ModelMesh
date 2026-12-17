import {
  isProviderConfigured,
  REGISTERED_PROVIDERS,
} from "../../config/providers.js";
import type { ProviderId } from "../../types/llm.types.js";
import { UnsupportedProviderError } from "../../utils/errors.js";
import type { LLMProvider } from "./interfaces/llm-provider.interface.js";
import { ProviderFactory } from "./provider-factory.js";

export type ProviderCreator = () => LLMProvider;

/**
 * Registry for looking up and lazily initializing LLM providers by ID.
 */
export class ProviderRegistry {
  private readonly providers = new Map<string, LLMProvider>();
  private readonly factories = new Map<string, ProviderCreator>();
  private readonly availabilityChecks = new Map<string, () => boolean>();

  public register(provider: LLMProvider): void {
    this.providers.set(provider.providerId, provider);
  }

  public registerFactory(
    providerId: ProviderId,
    creator: ProviderCreator,
    isConfigured?: () => boolean
  ): void {
    this.factories.set(providerId, creator);
    if (isConfigured) {
      this.availabilityChecks.set(providerId, isConfigured);
    }
  }

  public has(providerId: string): boolean {
    return this.providers.has(providerId) || this.factories.has(providerId);
  }

  /**
   * Returns true only when the provider is registered and configured for execution.
   */
  public isAvailable(providerId: string): boolean {
    if (this.providers.has(providerId)) {
      return true;
    }

    if (!this.factories.has(providerId)) {
      return false;
    }

    const check = this.availabilityChecks.get(providerId);
    return check ? check() : true;
  }

  public get(providerId: string): LLMProvider {
    const existing = this.providers.get(providerId);
    if (existing) {
      return existing;
    }

    const creator = this.factories.get(providerId);
    if (creator) {
      const created = creator();
      this.providers.set(providerId, created);
      return created;
    }

    throw new UnsupportedProviderError(providerId);
  }

  public listProviders(): string[] {
    return Array.from(
      new Set([...this.providers.keys(), ...this.factories.keys()])
    );
  }
}

export function createDefaultProviderRegistry(
  factory: ProviderFactory = new ProviderFactory()
): ProviderRegistry {
  const registry = new ProviderRegistry();

  for (const providerId of REGISTERED_PROVIDERS) {
    registry.registerFactory(
      providerId,
      () => factory.createProvider(providerId),
      () => isProviderConfigured(providerId)
    );
  }

  return registry;
}
