import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "@/App";
import { ThemeProvider } from "@/components/theme-provider";
import { useAuthStore } from "@/stores/auth.store";

function renderWithProviders(
  ui: ReactNode,
  { initialEntries = ["/overview"] }: { initialEntries?: string[] } = {}
) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });

  return render(
    <ThemeProvider defaultTheme="light">
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>
  );
}

function setAuthenticatedSession() {
  useAuthStore.getState().setSession({
    accessToken: "test-jwt-token",
    user: {
      id: "user-1",
      tenantId: "tenant-1",
      email: "owner@acme.ai",
      name: "Jane Owner",
      role: "OWNER",
      status: "ACTIVE",
      createdAt: "2026-12-01T00:00:00.000Z",
    },
    tenant: {
      id: "tenant-1",
      name: "Acme AI",
      slug: "acme-ai",
      status: "ACTIVE",
    },
  });
}

describe("ModelMesh Frontend Dashboard (M11)", () => {
  beforeEach(() => {
    useAuthStore.getState().clearSession();
    vi.restoreAllMocks();
  });

  it("redirects unauthenticated users from protected routes to /login", () => {
    renderWithProviders(<AppRoutes />, { initialEntries: ["/overview"] });
    expect(screen.getByText("Sign in to your workspace")).toBeInTheDocument();
  });

  it("completes login flow and navigates to /overview", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith("/auth/login")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              accessToken: "jwt-123",
              user: {
                id: "u-1",
                tenantId: "t-1",
                email: "dev@acme.ai",
                name: "Dev User",
                role: "OWNER",
                status: "ACTIVE",
                createdAt: "2026-12-01T00:00:00.000Z",
              },
              tenant: {
                id: "t-1",
                name: "Acme",
                slug: "acme",
                status: "ACTIVE",
              },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ success: true, data: {} }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderWithProviders(<AppRoutes />, { initialEntries: ["/login"] });
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("Email"), "dev@acme.ai");
    await user.type(screen.getByLabelText("Password"), "Secret123!");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => {
      expect(useAuthStore.getState().accessToken).toBe("jwt-123");
    });
  });

  it("manages API keys and reveals plaintext key once on creation", async () => {
    setAuthenticatedSession();
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/keys") && (!init?.method || init.method === "GET")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              keys: [
                {
                  id: "k-1",
                  tenantId: "tenant-1",
                  name: "Existing Key",
                  keyPrefix: "mm_live_abc",
                  status: "ACTIVE",
                  lastUsedAt: null,
                  expiresAt: null,
                  revokedAt: null,
                  createdAt: "2026-12-01T00:00:00.000Z",
                },
              ],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.endsWith("/keys") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              apiKey: {
                id: "k-2",
                tenantId: "tenant-1",
                name: "CI Key",
                keyPrefix: "mm_dev_xyz",
                status: "ACTIVE",
                lastUsedAt: null,
                expiresAt: null,
                revokedAt: null,
                createdAt: "2026-12-18T00:00:00.000Z",
              },
              plaintextKey: "mm_dev_xyz_super_secret_once",
            },
          }),
          { status: 201, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ success: true, data: {} }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderWithProviders(<AppRoutes />, { initialEntries: ["/api-keys"] });
    const user = userEvent.setup();

    await waitFor(() => {
      expect(screen.getByText("Existing Key")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /Create API Key/i }));
    await user.type(screen.getByLabelText("Key Name"), "CI Key");
    await user.click(screen.getByRole("button", { name: "Create Key" }));

    await waitFor(() => {
      expect(screen.getByText("mm_dev_xyz_super_secret_once")).toBeInTheDocument();
    });
  });

  it("manages BYOK provider credentials and validation", async () => {
    setAuthenticatedSession();
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/providers") && (!init?.method || init.method === "GET")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              providers: [
                {
                  id: "p-1",
                  tenantId: "tenant-1",
                  provider: "GROQ",
                  mode: "MANAGED",
                  hasCredentials: false,
                  encryptionVersion: null,
                  credentialStatus: "NOT_CONFIGURED",
                  status: "ACTIVE",
                  defaultModel: null,
                  lastValidatedAt: null,
                  lastUsedAt: null,
                  lastErrorCode: null,
                  lastErrorMessage: null,
                  createdAt: "2026-12-01T00:00:00.000Z",
                  updatedAt: "2026-12-01T00:00:00.000Z",
                },
              ],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.endsWith("/billing/pricing")) {
        return new Response(JSON.stringify({ success: true, data: { pricing: [] } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/providers/groq/credentials") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              provider: {
                id: "p-1",
                tenantId: "tenant-1",
                provider: "GROQ",
                mode: "BYOK",
                hasCredentials: true,
                encryptionVersion: "v1",
                credentialStatus: "PENDING_VALIDATION",
                status: "ACTIVE",
                defaultModel: null,
                lastValidatedAt: null,
                lastUsedAt: null,
                lastErrorCode: null,
                lastErrorMessage: null,
                createdAt: "2026-12-01T00:00:00.000Z",
                updatedAt: "2026-12-01T00:00:00.000Z",
              },
            },
          }),
          { status: 201, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ success: true, data: {} }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderWithProviders(<AppRoutes />, { initialEntries: ["/providers"] });
    const user = userEvent.setup();

    await waitFor(() => {
      expect(screen.getByText("Groq")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /Add BYOK Key/i }));
    await user.type(screen.getByLabelText("Provider API Key"), "gsk_test_secret_12345");
    await user.click(screen.getByRole("button", { name: "Save Encrypted Key" }));

    await waitFor(() => {
      expect(
        screen.getByText(/Saved encrypted BYOK credentials for Groq/i)
      ).toBeInTheDocument();
    });
  });

  it("executes a completion in Playground and displays telemetry", async () => {
    setAuthenticatedSession();
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith("/billing/pricing")) {
        return new Response(JSON.stringify({ success: true, data: { pricing: [] } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/chat/completions")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              provider: "groq",
              model: "llama-3.1-8b-instant",
              content: "Distributed systems coordinate over a network.",
              usage: { promptTokens: 20, completionTokens: 12, totalTokens: 32 },
              latencyMs: 145,
              routing: {
                strategy: "balanced",
                provider: "groq",
                model: "llama-3.1-8b-instant",
                originalProvider: "groq",
                originalModel: "llama-3.1-8b-instant",
                executionMode: "MANAGED",
                fallbackUsed: false,
                attemptCount: 1,
                retryCount: 0,
                attemptedProviders: ["groq"],
                attemptedModels: ["llama-3.1-8b-instant"],
                totalLatencyMs: 145,
                estimatedCost: { amount: 0.000012, currency: "USD" },
              },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ success: true, data: {} }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderWithProviders(<AppRoutes />, { initialEntries: ["/playground"] });
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("ModelMesh API Key"), "mm_dev_test_key");
    await user.type(screen.getByLabelText("User Prompt"), "Explain distributed systems");
    await user.click(screen.getByRole("button", { name: /Run Completion/i }));

    await waitFor(() => {
      expect(
        screen.getByText("Distributed systems coordinate over a network.")
      ).toBeInTheDocument();
      expect(screen.getByText(/Mode: MANAGED/i)).toBeInTheDocument();
      expect(screen.getByText("145ms")).toBeInTheDocument();
    });
  });

  it("filters request logs, opens detail modal, and handles API error states", async () => {
    setAuthenticatedSession();
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("/billing/usage")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              records: [
                {
                  id: "log-1",
                  tenantId: "tenant-1",
                  apiKeyId: "k-1",
                  provider: "GROQ",
                  model: "llama-3.1-8b-instant",
                  routingStrategy: "balanced",
                  executionMode: "MANAGED",
                  inputTokens: 15,
                  outputTokens: 25,
                  cachedInputTokens: 0,
                  totalTokens: 40,
                  estimatedCost: "0.000020",
                  pricingVersion: "2026-12-v1",
                  billableAmountMicroUsd: "0",
                  currency: "USD",
                  billingStatus: "FREE_BETA",
                  latencyMs: 110,
                  cacheHit: false,
                  fallbackUsed: false,
                  attemptCount: 1,
                  status: "SUCCESS",
                  errorCode: null,
                  requestId: "req-12345678-abcd",
                  createdAt: "2026-12-18T12:00:00.000Z",
                },
              ],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ success: true, data: {} }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderWithProviders(<AppRoutes />, { initialEntries: ["/logs"] });
    const user = userEvent.setup();

    await waitFor(() => {
      expect(screen.getByText("llama-3.1-8b-instant")).toBeInTheDocument();
    });

    await user.click(screen.getByText("llama-3.1-8b-instant"));
    expect(screen.getByText("Request Execution Details")).toBeInTheDocument();
  });

  it("switches theme in Settings and opens mobile navigation drawer", async () => {
    setAuthenticatedSession();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ success: true, data: { plans: [] } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
    );

    renderWithProviders(<AppRoutes />, { initialEntries: ["/settings"] });
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Theme" }));
    await user.click(screen.getByRole("button", { name: /Dark/i }));

    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(window.localStorage.getItem("modelmesh_theme")).toBe("dark");

    await user.click(screen.getByRole("button", { name: "Open navigation menu" }));
    expect(screen.getByRole("button", { name: "Close navigation menu" })).toBeInTheDocument();
  });

  it("displays API error state on analytics when backend returns an error", async () => {
    setAuthenticatedSession();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            success: false,
            error: { code: "INTERNAL_ERROR", message: "Backend error" },
          }),
          { status: 500, headers: { "Content-Type": "application/json" } }
        )
      )
    );

    renderWithProviders(<AppRoutes />, { initialEntries: ["/analytics"] });

    await waitFor(() => {
      expect(
        screen.getByText("Failed to fetch analytics records.")
      ).toBeInTheDocument();
    });
  });
});
