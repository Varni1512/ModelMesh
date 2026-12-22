import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Cpu, Key, RefreshCw, ShieldAlert, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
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
import { billingApi, providersApi } from "@/lib/api/endpoints";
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
  const canWrite = user?.role === "OWNER" || user?.role === "ADMIN";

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

  const pricingQuery = useQuery({
    queryKey: ["billing", "pricing"],
    queryFn: billingApi.getPricing,
  });

  const setCredsMutation = useMutation({
    mutationFn: ({
      provider,
      mode,
      apiKey,
      defaultModel,
    }: {
      provider: ProviderType;
      mode: "set" | "rotate";
      apiKey: string;
      defaultModel?: string | null;
    }) =>
      mode === "rotate"
        ? providersApi.rotateCredentials(provider, { apiKey, defaultModel })
        : providersApi.setCredentials(provider, { apiKey, defaultModel }),
    onSuccess: (res) => {
      setCredDialog(null);
      setApiKeyInput("");
      setDefaultModelInput("");
      setFeedback({
        type: "success",
        message: `Saved encrypted BYOK credentials for ${PROVIDER_LABELS[res.provider.provider]}.`,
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

  const toggleModeMutation = useMutation({
    mutationFn: ({
      provider,
      mode,
    }: {
      provider: ProviderType;
      mode: "BYOK" | "MANAGED";
    }) => providersApi.updateConfig(provider, { mode }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["providers"] });
    },
    onError: (err) => {
      setFeedback({
        type: "destructive",
        message:
          err instanceof ApiClientError
            ? err.message
            : "Failed to update provider mode.",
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

  const providers = providersQuery.data?.providers ?? [];
  const pricing = pricingQuery.data?.pricing ?? [];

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
        <h2 className="text-base font-semibold">LLM Providers &amp; BYOK</h2>
        <p className="text-xs text-muted-foreground">
          Configure Bring Your Own Key (AES-256-GCM encrypted at rest) or use
          Free Beta Managed routing.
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
            const models = pricing.filter((m) => m.provider === p.provider);
            return (
              <Card key={p.provider}>
                <CardHeader className="flex flex-row items-start justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 items-center justify-center rounded-md border border-border bg-muted/40">
                      <Cpu className="h-4 w-4 text-primary" />
                    </div>
                    <div>
                      <CardTitle className="text-base">
                        {PROVIDER_LABELS[p.provider]}
                      </CardTitle>
                      <CardDescription>
                        Mode: <span className="font-medium">{p.mode}</span> ·
                        Status: {p.status}
                      </CardDescription>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {renderStatusBadge(p)}
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-2 rounded-md border border-border bg-muted/20 p-3 text-xs sm:grid-cols-2">
                    <div>
                      <span className="text-muted-foreground">Credentials</span>
                      <div className="mt-0.5 font-medium">
                        {p.hasCredentials
                          ? `Encrypted (${p.encryptionVersion ?? "v1"})`
                          : "Managed / Not configured"}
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
                        Catalog Models
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {models.map((m) => (
                          <Badge key={m.model} variant="secondary" className="font-mono text-[11px]">
                            {m.model}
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
                        {p.hasCredentials ? "Rotate Key" : "Add BYOK Key"}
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
                            disabled={toggleModeMutation.isPending}
                            onClick={() =>
                              toggleModeMutation.mutate({
                                provider: p.provider,
                                mode: p.mode === "BYOK" ? "MANAGED" : "BYOK",
                              })
                            }
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            Switch to {p.mode === "BYOK" ? "MANAGED" : "BYOK"}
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
        description="Your key is encrypted with AES-256-GCM before storage and never exposed back."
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
              placeholder="e.g. gpt-4o-mini"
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
              {setCredsMutation.isPending ? "Saving..." : "Save Encrypted Key"}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
