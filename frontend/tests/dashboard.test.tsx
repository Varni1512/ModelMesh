import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "@/App";
import { ThemeProvider } from "@/components/theme-provider";
import type { AccountMode } from "@/lib/api/types";
import { useAuthStore } from "@/stores/auth.store";

function renderWithProviders(
  ui: ReactNode,
  { initialEntries = ["/api-keys"] }: { initialEntries?: string[] } = {}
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

function setAuthenticatedSession(accountMode: AccountMode | null = "BYOK") {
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
      accountMode,
    },
  });
}

describe("ModelMesh Dual-Mode Dashboard", () => {
  beforeEach(() => {
    useAuthStore.getState().clearSession();
    vi.restoreAllMocks();
  });

  it("redirects unauthenticated users to /login", () => {
    renderWithProviders(<AppRoutes />, { initialEntries: ["/api-keys"] });
    expect(screen.getByText("Sign in to your workspace")).toBeInTheDocument();
  });

  it("redirects authenticated users without accountMode to /select-mode and saves selection", async () => {
    setAuthenticatedSession(null);
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/auth/mode") && init?.method === "PUT") {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              tenant: {
                id: "tenant-1",
                name: "Acme AI",
                slug: "acme-ai",
                accountMode: "MANAGED",
              },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            keys: [],
            providers: [],
            quota: {
              limit: 15,
              used: 0,
              remaining: 15,
              windowHours: 24,
              resetsAt: "2026-12-23T00:00:00.000Z",
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    renderWithProviders(<AppRoutes />, { initialEntries: ["/api-keys"] });
    expect(
      screen.getByText("Choose how you want to use ModelMesh")
    ).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: /Continue with Admin's API/i })
    );

    await waitFor(() => {
      expect(useAuthStore.getState().tenant?.accountMode).toBe("MANAGED");
    });
  });

  it("shows simplified sidebar: hides Provider Settings in Managed mode and shows it in BYOK mode", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            success: true,
            data: {
              keys: [],
              providers: [],
              quota: {
                limit: 15,
                used: 2,
                remaining: 13,
                windowHours: 24,
                resetsAt: "2026-12-23T00:00:00.000Z",
              },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
    );

    setAuthenticatedSession("MANAGED");
    const { unmount } = renderWithProviders(<AppRoutes />, {
      initialEntries: ["/api-keys"],
    });

    expect(screen.getByRole("link", { name: "API Key Creation" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Usage & Analytics" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Documentation" })).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Provider Settings" })
    ).not.toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText("13 remaining")).toBeInTheDocument();
    });

    unmount();

    setAuthenticatedSession("BYOK");
    renderWithProviders(<AppRoutes />, { initialEntries: ["/api-keys"] });
    expect(
      screen.getByRole("link", { name: "Provider Settings" })
    ).toBeInTheDocument();
  });

  it("creates a scoped API key with selected provider/models and reveals plaintext once", async () => {
    setAuthenticatedSession("BYOK");
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/providers/catalog")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              accountMode: "BYOK",
              providers: [
                {
                  provider: "groq",
                  displayName: "Groq",
                  operational: true,
                  availableInManaged: false,
                  hasCredentials: true,
                  credentialStatus: "VALID",
                  status: "ACTIVE",
                  models: [
                    {
                      modelId: "openai/gpt-oss-20b",
                      displayName: "GPT-OSS 20B",
                      maxContextWindow: 131072,
                      maxOutputTokens: 16384,
                      capabilities: ["text"],
                    },
                  ],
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
                id: "k-new",
                tenantId: "tenant-1",
                name: "My Website",
                keyPrefix: "mm_live_abc",
                allowedModels: { groq: ["openai/gpt-oss-20b"] },
                lastUsedAt: null,
                expiresAt: null,
                revokedAt: null,
                createdAt: "2026-12-22T00:00:00.000Z",
              },
              plaintextKey: "mm_live_abc_once_only_secret",
            },
          }),
          { status: 201, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ success: true, data: { keys: [] } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderWithProviders(<AppRoutes />, { initialEntries: ["/api-keys"] });
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: /Create API Key/i }));
    await user.type(screen.getByLabelText("API Key Name"), "My Website");

    await waitFor(() => {
      expect(screen.getByText("openai/gpt-oss-20b")).toBeInTheDocument();
    });
    await user.click(screen.getByText("openai/gpt-oss-20b"));
    await user.click(screen.getByRole("button", { name: "Create Key" }));

    await waitFor(() => {
      expect(screen.getByText("mm_live_abc_once_only_secret")).toBeInTheDocument();
    });
  });

  it("opens permanent delete confirmation dialog and deletes an API key", async () => {
    setAuthenticatedSession("MANAGED");
    let deletedCalled = false;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/providers/catalog")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: { accountMode: "MANAGED", providers: [] },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.endsWith("/billing/quota")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              quota: {
                limit: 15,
                used: 0,
                remaining: 15,
                windowHours: 24,
                resetsAt: "2026-12-23T00:00:00.000Z",
              },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.endsWith("/keys/k-del-1/permanent") && init?.method === "DELETE") {
        deletedCalled = true;
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              deleted: true,
              apiKey: {
                id: "k-del-1",
                tenantId: "tenant-1",
                name: "Old Staging Key",
                keyPrefix: "mm_dev_old12",
                allowedModels: { groq: ["openai/gpt-oss-20b"] },
                defaultRoutingStrategy: "balanced",
                lastUsedAt: null,
                expiresAt: null,
                revokedAt: null,
                createdAt: "2026-12-22T00:00:00.000Z",
              },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.endsWith("/keys")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              keys: deletedCalled
                ? []
                : [
                    {
                      id: "k-del-1",
                      tenantId: "tenant-1",
                      name: "Old Staging Key",
                      keyPrefix: "mm_dev_old12",
                      allowedModels: { groq: ["openai/gpt-oss-20b"] },
                      defaultRoutingStrategy: "balanced",
                      lastUsedAt: null,
                      expiresAt: null,
                      revokedAt: null,
                      createdAt: "2026-12-22T00:00:00.000Z",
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

    renderWithProviders(<AppRoutes />, { initialEntries: ["/api-keys"] });
    const user = userEvent.setup();

    await waitFor(() => {
      expect(screen.getByText("Old Staging Key")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /^Delete$/i }));

    expect(screen.getByText("Permanently Delete API Key")).toBeInTheDocument();
    expect(screen.getAllByText("Old Staging Key").length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText("mm_dev_old12...").length).toBeGreaterThanOrEqual(2);

    await user.click(screen.getByRole("button", { name: "Delete Key" }));

    await waitFor(() => {
      expect(
        screen.getByText(/Old Staging Key" has been permanently deleted/i)
      ).toBeInTheDocument();
    });
    expect(deletedCalled).toBe(true);
  });

  it("renders BYOK Provider Settings and saves/validates credentials", async () => {
    setAuthenticatedSession("BYOK");
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/providers")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              providers: [
                {
                  id: "p-1",
                  tenantId: "tenant-1",
                  provider: "GROQ",
                  mode: "BYOK",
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
      if (url.endsWith("/providers/catalog")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: { accountMode: "BYOK", providers: [] },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.endsWith("/providers/groq/credentials") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            success: true,
            data: { provider: { provider: "GROQ", credentialStatus: "PENDING_VALIDATION" } },
          }),
          { status: 201, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.endsWith("/providers/groq/validate") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            success: true,
            data: { provider: { provider: "GROQ", credentialStatus: "VALID" } },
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

    renderWithProviders(<AppRoutes />, { initialEntries: ["/providers"] });
    const user = userEvent.setup();

    await waitFor(() => {
      expect(screen.getByText("Groq")).toBeInTheDocument();
    });

    await user.click(screen.getAllByRole("button", { name: /Add API Key/i })[0]);
    await user.type(screen.getByLabelText("Provider API Key"), "gsk_test_12345");
    await user.click(screen.getByRole("button", { name: /Save & Validate Key/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/Groq credentials saved & validated: VALID/i)
      ).toBeInTheDocument();
    });
  });

  it("renders dedicated Documentation portal with search, sidebar, and language tabs", async () => {
    window.scrollTo = vi.fn();
    setAuthenticatedSession("MANAGED");
    renderWithProviders(<AppRoutes />, { initialEntries: ["/docs"] });
    const user = userEvent.setup();

    // Dedicated portal layout (no dashboard sidebar links like API Key Creation)
    expect(screen.getByText("Docs")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Overview" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "API Key Creation" })).not.toBeInTheDocument();

    // Navigate to Quickstart via sidebar
    await user.click(screen.getByRole("link", { name: "Quickstart" }));
    expect(screen.getByRole("heading", { name: "Quickstart" })).toBeInTheDocument();

    // Switch code language tab from cURL to Python
    await user.click(screen.getByRole("button", { name: "Python" }));
    expect(screen.getByText(/requests\.post\(/i)).toBeInTheDocument();

    // Test theme toggle in /docs (Light <-> Dark, no System)
    const docsThemeBtn = screen.getByRole("button", { name: /Switch theme/i });
    await user.click(docsThemeBtn);
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    await user.click(docsThemeBtn);
    expect(document.documentElement.classList.contains("light")).toBe(true);

    // Test live search
    const searchInput = screen.getByRole("combobox", { name: /Search documentation/i });
    await user.type(searchInput, "BYOK");
    const options = await screen.findAllByRole("option", { name: /Execution Modes/i });
    await user.click(options[0]);
    expect(screen.getByRole("heading", { name: /Execution Modes/i })).toBeInTheDocument();
  });

  it("shows Managed quota and empty state on Usage & Analytics", async () => {
    setAuthenticatedSession("MANAGED");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/billing/quota")) {
          return new Response(
            JSON.stringify({
              success: true,
              data: {
                quota: {
                  limit: 15,
                  used: 3,
                  remaining: 12,
                  windowHours: 24,
                  resetsAt: "2026-12-23T00:00:00.000Z",
                },
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response(
          JSON.stringify({ success: true, data: { records: [] } }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      })
    );

    renderWithProviders(<AppRoutes />, { initialEntries: ["/analytics"] });

    await waitFor(() => {
      expect(screen.getByText("3 / 15 used")).toBeInTheDocument();
      expect(screen.getByText("No API requests yet")).toBeInTheDocument();
    });
  });

  it("switches theme and opens mobile navigation drawer", async () => {
    setAuthenticatedSession("BYOK");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ success: true, data: {} }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
    );

    renderWithProviders(<AppRoutes />, { initialEntries: ["/settings"] });
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: /^Theme$/i }));
    expect(screen.queryByRole("button", { name: /System/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Dark charcoal surfaces/i }));
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    await user.click(screen.getByRole("button", { name: "Open navigation menu" }));
    expect(
      screen.getByRole("button", { name: "Close navigation menu" })
    ).toBeInTheDocument();
  });
});
