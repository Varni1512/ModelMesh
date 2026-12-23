import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Cpu,
  Key,
  Power,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiClientError } from "@/lib/api-client";
import { providersApi } from "@/lib/api/endpoints";
import type { ProviderConfigDto, ProviderType } from "@/lib/api/types";
import { formatDateTime } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth.store";

const PROVIDER_LABELS: Record<ProviderType, string> = {
  GROQ: "Groq",
  OPENAI: "OpenAI",
  GEMINI: "Google Gemini",
  ANTHROPIC: "Anthropic",
};

export function ProvidersPage() {
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const tenant = useAuthStore((s) => s.tenant);
  const canWrite = user?.role === "OWNER" || user?.role === "ADMIN";
  const accountMode = tenant?.accountMode ?? "MANAGED";

  const [credDialog, setCredDialog] = useState<{
    provider: ProviderType;
    mode: "set" | "rotate";
    defaultModel: string;
  } | null>(null);
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [defaultModelInput, setDefaultModelInput] = useState("");
  const [feedback, setFeedback] = useState<{
    type: "success" | "destructive";
    message: string;
  } | null>(null);

  const providersQuery = useQuery({
    queryKey: ["providers"],
    queryFn: providersApi.list,
  });

  const catalogQuery = useQuery({
    queryKey: ["providers", "catalog"],
    queryFn: providersApi.getCatalog,
  });

  const setCredsMutation = useMutation({
    mutationFn: async ({
      provider,
      mode,
      apiKey,
      defaultModel,
    }: {
      provider: ProviderType;
      mode: "set" | "rotate";
      apiKey: string;
      defaultModel?: string | null;
    }) => {
      if (mode === "rotate") {
        await providersApi.rotateCredentials(provider, { apiKey, defaultModel });
      } else {
        await providersApi.setCredentials(provider, { apiKey, defaultModel });
      }
      // Automatically revalidate after saving new credentials
      return providersApi.validateCredentials(provider);
    },
    onSuccess: (res) => {
      setCredDialog(null);
      setApiKeyInput("");
      setDefaultModelInput("");
      setFeedback({
        type:
          res.provider.credentialStatus === "VALID" ? "success" : "destructive",
        message: `${PROVIDER_LABELS[res.provider.provider]} credentials saved & validated: ${res.provider.credentialStatus}${
          res.provider.lastErrorMessage
            ? ` — ${res.provider.lastErrorMessage}`
            : ""
        }`,
      });
      void queryClient.invalidateQueries({ queryKey: ["providers"] });
    },
    onError: (err) => {
      setFeedback({
        type: "destructive",
        message:
          err instanceof ApiClientError
            ? err.message
            : "Failed to save provider credentials.",
      });
    },
  });

  const validateMutation = useMutation({
    mutationFn: providersApi.validateCredentials,
    onSuccess: (res) => {
      setFeedback({
        type:
          res.provider.credentialStatus === "VALID" ? "success" : "destructive",
        message: `${PROVIDER_LABELS[res.provider.provider]} validation status: ${res.provider.credentialStatus}${
          res.provider.lastErrorMessage
            ? ` — ${res.provider.lastErrorMessage}`
            : ""
        }`,
      });
      void queryClient.invalidateQueries({ queryKey: ["providers"] });
    },
    onError: (err) => {
      setFeedback({
        type: "destructive",
        message:
          err instanceof ApiClientError
            ? err.message
            : "Credential validation failed.",
      });
    },
  });

  const revokeMutation = useMutation({
    mutationFn: providersApi.deleteCredentials,
    onSuccess: (res) => {
      setFeedback({
        type: "success",
        message: `Revoked BYOK credentials for ${PROVIDER_LABELS[res.provider.provider]}.`,
      });
      void queryClient.invalidateQueries({ queryKey: ["providers"] });
    },
    onError: (err) => {
      setFeedback({
        type: "destructive",
        message:
          err instanceof ApiClientError
            ? err.message
            : "Failed to revoke credentials.",
      });
    },
  });

  const toggleStatusMutation = useMutation({
    mutationFn: ({
      provider,
      status,
    }: {
      provider: ProviderType;
      status: "ACTIVE" | "INACTIVE";
    }) => providersApi.updateConfig(provider, { status }),
    onSuccess: (res) => {
      setFeedback({
        type: "success",
        message: `${PROVIDER_LABELS[res.provider.provider]} is now ${res.provider.status}.`,
      });
      void queryClient.invalidateQueries({ queryKey: ["providers"] });
    },
    onError: (err) => {
      setFeedback({
        type: "destructive",
        message:
          err instanceof ApiClientError
            ? err.message
            : "Failed to update provider status.",
      });
    },
  });

  const handleSaveCreds = (e: FormEvent) => {
    e.preventDefault();
    if (!credDialog || !apiKeyInput.trim()) return;
    setCredsMutation.mutate({
      provider: credDialog.provider,
      mode: credDialog.mode,
      apiKey: apiKeyInput.trim(),
      defaultModel: defaultModelInput.trim() || null,
    });
  };

  if (accountMode !== "BYOK") {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Provider Settings (BYOK Only)</CardTitle>
          <CardDescription>
            Your workspace is currently in Admin Managed mode.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-xs">
          <p className="text-muted-foreground">
            In Admin Managed mode, ModelMesh uses server-side Groq and Google
            Gemini credentials. Switch to BYOK mode in Settings if you want to
            connect your own provider keys.
          </p>
          <div className="flex gap-2">
            <Link to="/api-keys">
              <Button size="sm">Go to API Key Creation</Button>
            </Link>
            <Link to="/settings">
              <Button variant="outline" size="sm">
                Switch Mode in Settings
              </Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    );
  }

  const existingByProvider = new Map(
    (providersQuery.data?.providers ?? []).map((p) => [p.provider, p])
  );
  const providers: ProviderConfigDto[] = (
    ["GROQ", "GEMINI", "OPENAI", "ANTHROPIC"] as ProviderType[]
  ).map(
    (prov) =>
      existingByProvider.get(prov) ?? {
        id: prov,
        tenantId: tenant?.id ?? "",
        provider: prov,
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
        createdAt: "",
        updatedAt: "",
      }
  );
  const catalogProviders = catalogQuery.data?.providers ?? [];

  const renderStatusBadge = (p: ProviderConfigDto) => {
    if (p.credentialStatus === "VALID") {
      return <Badge variant="success">VALID</Badge>;
    }
    if (
      p.credentialStatus === "INVALID" ||
      p.credentialStatus === "QUOTA_EXHAUSTED"
    ) {
      return <Badge variant="destructive">{p.credentialStatus}</Badge>;
    }
    return <Badge variant="outline">{p.credentialStatus}</Badge>;
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold">Provider Settings (BYOK)</h2>
        <p className="text-xs text-muted-foreground">
          Add, rotate, validate, enable/disable, or revoke your own provider
          API keys. Credentials are AES-256-GCM encrypted and never exposed back.
        </p>
      </div>

      {feedback && <Alert variant={feedback.type}>{feedback.message}</Alert>}
      {providersQuery.error && (
        <Alert variant="destructive">Failed to load provider configurations.</Alert>
      )}

      {providersQuery.isLoading ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-52 w-full" />
          <Skeleton className="h-52 w-full" />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {providers.map((p) => {
            const catEntry = catalogProviders.find(
              (c) => c.provider === p.provider.toLowerCase()
            );
            const models = catEntry?.models ?? [];

            return (
              <Card key={p.provider}>
                <CardHeader className="flex flex-row items-start justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 items-center justify-center rounded-md border border-border bg-secondary">
                      <Cpu className="h-4 w-4 text-primary" />
                    </div>
                    <div>
                      <CardTitle className="text-base">
                        {PROVIDER_LABELS[p.provider]}
                      </CardTitle>
                      <CardDescription>
                        Connection: {p.status} · Mode: {p.mode}
                      </CardDescription>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {renderStatusBadge(p)}
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-2 rounded-md border border-border bg-secondary/30 p-3 text-xs sm:grid-cols-2">
                    <div>
                      <span className="text-muted-foreground">Credentials</span>
                      <div className="mt-0.5 font-medium">
                        {p.hasCredentials
                          ? `Encrypted (${p.encryptionVersion ?? "v1"})`
                          : "Not configured"}
                      </div>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Last Validated</span>
                      <div className="mt-0.5 font-medium">
                        {formatDateTime(p.lastValidatedAt)}
                      </div>
                    </div>
                  </div>

                  {p.lastErrorMessage && (
                    <Alert variant="warning" className="text-xs">
                      <ShieldAlert className="h-4 w-4 shrink-0" />
                      <span>{p.lastErrorMessage}</span>
                    </Alert>
                  )}

                  {models.length > 0 && (
                    <div>
                      <p className="mb-1.5 text-xs font-medium text-muted-foreground">
                        Supported Catalog Models
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {models.map((m) => (
                          <Badge
                            key={m.modelId}
                            variant="secondary"
                            className="font-mono text-[11px]"
                          >
                            {m.modelId}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  )}

                  {canWrite && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setApiKeyInput("");
                          setDefaultModelInput(p.defaultModel ?? "");
                          setCredDialog({
                            provider: p.provider,
                            mode: p.hasCredentials ? "rotate" : "set",
                            defaultModel: p.defaultModel ?? "",
                          });
                        }}
                      >
                        <Key className="h-3.5 w-3.5" />
                        {p.hasCredentials ? "Update / Rotate Key" : "Add API Key"}
                      </Button>

                      {p.hasCredentials && (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={validateMutation.isPending}
                            onClick={() => validateMutation.mutate(p.provider)}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Validate
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={toggleStatusMutation.isPending}
                            onClick={() =>
                              toggleStatusMutation.mutate({
                                provider: p.provider,
                                status:
                                  p.status === "ACTIVE" ? "INACTIVE" : "ACTIVE",
                              })
                            }
                          >
                            <Power className="h-3.5 w-3.5" />
                            {p.status === "ACTIVE" ? "Disable" : "Enable"}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={revokeMutation.isPending}
                            onClick={() => revokeMutation.mutate(p.provider)}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-destructive" />
                            Revoke
                          </Button>
                        </>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Set / Rotate BYOK Credentials Dialog */}
      <Dialog
        open={Boolean(credDialog)}
        onClose={() => {
          setCredDialog(null);
          setApiKeyInput("");
        }}
        title={
          credDialog
            ? `${credDialog.mode === "rotate" ? "Rotate" : "Add"} ${
                PROVIDER_LABELS[credDialog.provider]
              } API Key`
            : ""
        }
        description="Your key is encrypted with AES-256-GCM, cached clients are invalidated, and credentials are validated immediately."
      >
        <form onSubmit={handleSaveCreds} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="byok-key">Provider API Key</Label>
            <Input
              id="byok-key"
              type="password"
              placeholder="Paste your provider API key"
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              autoComplete="off"
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="byok-model">Default Model (optional)</Label>
            <Input
              id="byok-model"
              placeholder="e.g. openai/gpt-oss-20b"
              value={defaultModelInput}
              onChange={(e) => setDefaultModelInput(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setCredDialog(null);
                setApiKeyInput("");
              }}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={setCredsMutation.isPending}>
              {setCredsMutation.isPending
                ? "Saving & Validating..."
                : "Save & Validate Key"}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
