import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Ban,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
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
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ApiClientError } from "@/lib/api-client";
import { billingApi, keysApi, providersApi } from "@/lib/api/endpoints";
import type {
  ApiKeyAllowedModels,
  ApiKeyDto,
  CatalogProviderDto,
  ProviderType,
  RoutingStrategyType,
} from "@/lib/api/types";
import { formatDateTime } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth.store";

function getKeyStatus(k: ApiKeyDto): "ACTIVE" | "REVOKED" | "EXPIRED" {
  if (k.status) return k.status;
  if (k.revokedAt) return "REVOKED";
  if (k.expiresAt && new Date(k.expiresAt).getTime() <= Date.now()) {
    return "EXPIRED";
  }
  return "ACTIVE";
}

function summarizePermissions(allowed?: ApiKeyAllowedModels | null): string[] {
  if (!allowed) return [];
  return Object.entries(allowed)
    .filter(([, models]) => Array.isArray(models) && models.length > 0)
    .map(([provider, models]) =>
      models!.includes("*")
        ? `${provider}: Auto (All eligible)`
        : `${provider}: ${models!.length} model(s)`
    );
}

export function ApiKeysPage() {
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const tenant = useAuthStore((s) => s.tenant);
  const canWrite = user?.role === "OWNER" || user?.role === "ADMIN";
  const accountMode = tenant?.accountMode ?? "MANAGED";

  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newEnv, setNewEnv] = useState<"live" | "dev">("live");
  const [newRoutingStrategy, setNewRoutingStrategy] =
    useState<RoutingStrategyType>("balanced");
  const [selectedModels, setSelectedModels] = useState<ApiKeyAllowedModels>({});

  const [editTarget, setEditTarget] = useState<ApiKeyDto | null>(null);
  const [editName, setEditName] = useState("");
  const [editRoutingStrategy, setEditRoutingStrategy] =
    useState<RoutingStrategyType>("balanced");
  const [editModels, setEditModels] = useState<ApiKeyAllowedModels>({});

  const [deleteTarget, setDeleteTarget] = useState<ApiKeyDto | null>(null);

  const [byokQuickProvider, setByokQuickProvider] =
    useState<ProviderType | null>(null);
  const [byokQuickKey, setByokQuickKey] = useState("");
  const [byokQuickStatus, setByokQuickStatus] = useState<string | null>(null);

  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const keysQuery = useQuery({
    queryKey: ["keys"],
    queryFn: keysApi.list,
  });

  const catalogQuery = useQuery({
    queryKey: ["providers", "catalog"],
    queryFn: providersApi.getCatalog,
  });

  const quotaQuery = useQuery({
    queryKey: ["billing", "quota"],
    queryFn: billingApi.getQuota,
    enabled: accountMode === "MANAGED",
  });

  const operationalProviders = (catalogQuery.data?.providers ?? []).filter(
    (p) => p.operational
  );

  const createMutation = useMutation({
    mutationFn: keysApi.create,
    onSuccess: (data) => {
      setCreateOpen(false);
      setNewName("");
      setNewRoutingStrategy("balanced");
      setSelectedModels({});
      setRevealedKey(data.plaintextKey);
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ["keys"] });
    },
    onError: (err) => {
      setActionError(
        err instanceof ApiClientError ? err.message : "Failed to create API key."
      );
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({
      id,
      name,
      allowedModels,
      defaultRoutingStrategy,
    }: {
      id: string;
      name?: string;
      allowedModels?: ApiKeyAllowedModels;
      defaultRoutingStrategy?: RoutingStrategyType;
    }) => keysApi.update(id, { name, allowedModels, defaultRoutingStrategy }),
    onSuccess: () => {
      setEditTarget(null);
      setEditName("");
      setEditRoutingStrategy("balanced");
      setEditModels({});
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ["keys"] });
    },
    onError: (err) => {
      setActionError(
        err instanceof ApiClientError ? err.message : "Failed to update API key."
      );
    },
  });

  const rotateMutation = useMutation({
    mutationFn: keysApi.rotate,
    onSuccess: (data) => {
      setRevealedKey(data.plaintextKey);
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ["keys"] });
    },
    onError: (err) => {
      setActionError(
        err instanceof ApiClientError ? err.message : "Failed to rotate API key."
      );
    },
  });

  const revokeMutation = useMutation({
    mutationFn: keysApi.revoke,
    onSuccess: (data) => {
      setActionError(null);
      setActionSuccess(
        `API key "${data.apiKey.name}" has been revoked and disabled.`
      );
      void queryClient.invalidateQueries({ queryKey: ["keys"] });
    },
    onError: (err) => {
      setActionSuccess(null);
      setActionError(
        err instanceof ApiClientError ? err.message : "Failed to revoke API key."
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: keysApi.deletePermanently,
    onSuccess: (data) => {
      setDeleteTarget(null);
      setActionError(null);
      setActionSuccess(
        `API key "${data.apiKey.name}" has been permanently deleted.`
      );
      void queryClient.invalidateQueries({ queryKey: ["keys"] });
    },
    onError: (err) => {
      setActionSuccess(null);
      setActionError(
        err instanceof ApiClientError ? err.message : "Failed to delete API key."
      );
    },
  });

  const quickByokMutation = useMutation({
    mutationFn: async ({
      provider,
      apiKey,
    }: {
      provider: ProviderType;
      apiKey: string;
    }) => {
      await providersApi.setCredentials(provider, { apiKey });
      return providersApi.validateCredentials(provider);
    },
    onSuccess: (res) => {
      setByokQuickKey("");
      setByokQuickProvider(null);
      setByokQuickStatus(
        `${res.provider.provider} validation status: ${res.provider.credentialStatus}`
      );
      void queryClient.invalidateQueries({ queryKey: ["providers"] });
    },
    onError: (err) => {
      setByokQuickStatus(
        err instanceof ApiClientError
          ? err.message
          : "Failed to configure & validate provider key."
      );
    },
  });

  const toggleModelSelection = (
    current: ApiKeyAllowedModels,
    setter: (next: ApiKeyAllowedModels) => void,
    provider: CatalogProviderDto["provider"],
    modelId: string
  ) => {
    const existing = current[provider] ?? [];
    const nextList = existing.includes(modelId)
      ? existing.filter((m) => m !== modelId)
      : [...existing, modelId];
    const next: ApiKeyAllowedModels = { ...current };
    if (nextList.length > 0) {
      next[provider] = nextList;
    } else {
      delete next[provider];
    }
    setter(next);
  };

  const hasSelectedModels = (map: ApiKeyAllowedModels) =>
    Object.values(map).some((arr) => Array.isArray(arr) && arr.length > 0);

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !hasSelectedModels(selectedModels)) {
      setActionError(
        "Provide a key name and select at least one provider model."
      );
      return;
    }
    createMutation.mutate({
      name: newName.trim(),
      environment: newEnv,
      allowedModels: selectedModels,
      defaultRoutingStrategy: newRoutingStrategy,
    });
  };

  const handleEditSave = (e: FormEvent) => {
    e.preventDefault();
    if (!editTarget || !editName.trim() || !hasSelectedModels(editModels)) {
      setActionError(
        "Provide a key name and select at least one provider model."
      );
      return;
    }
    updateMutation.mutate({
      id: editTarget.id,
      name: editName.trim(),
      allowedModels: editModels,
      defaultRoutingStrategy: editRoutingStrategy,
    });
  };

  const handleCopyRevealed = async () => {
    if (!revealedKey) return;
    await navigator.clipboard.writeText(revealedKey);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const keys = keysQuery.data?.keys ?? [];
  const quota = quotaQuery.data?.quota;

  const renderPermissionPicker = (
    value: ApiKeyAllowedModels,
    onChange: (next: ApiKeyAllowedModels) => void
  ) => {
    if (catalogQuery.isLoading) {
      return <Skeleton className="h-24 w-full" />;
    }

    if (operationalProviders.length === 0) {
      return (
        <Alert variant="warning" className="text-xs">
          {accountMode === "BYOK" ? (
            <span>
              No validated BYOK providers configured yet. Add &amp; validate a
              provider key in{" "}
              <Link to="/providers" className="font-semibold underline">
                Provider Settings
              </Link>{" "}
              or below first.
            </span>
          ) : (
            <span>
              No operational admin-managed providers are configured on the
              backend.
            </span>
          )}
        </Alert>
      );
    }

    return (
      <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
        {operationalProviders.map((prov) => {
          const currentModels = value[prov.provider] ?? [];
          const isAutoProvider = currentModels.includes("*");
          const isProviderSelected = currentModels.length > 0;

          return (
            <div
              key={prov.provider}
              className="rounded-md border border-border bg-secondary/30 p-3 space-y-2.5"
            >
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isProviderSelected}
                    onChange={() => {
                      const next: ApiKeyAllowedModels = { ...value };
                      if (isProviderSelected) {
                        delete next[prov.provider];
                      } else {
                        next[prov.provider] = ["*"];
                      }
                      onChange(next);
                    }}
                    className="accent-[var(--primary)]"
                  />
                  <span className="text-xs font-semibold">
                    {prov.displayName}
                  </span>
                </label>
                <div className="flex items-center gap-1.5">
                  {isAutoProvider && (
                    <Badge variant="secondary">Auto Model Selection</Badge>
                  )}
                  <Badge variant="success">Operational</Badge>
                </div>
              </div>

              {isProviderSelected && (
                <div className="space-y-2 pl-5">
                  <label className="flex items-center gap-2 text-[11px] text-muted-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={!isAutoProvider}
                      onChange={() => {
                        const next: ApiKeyAllowedModels = { ...value };
                        if (isAutoProvider) {
                          const firstModel = prov.models[0]?.modelId;
                          next[prov.provider] = firstModel ? [firstModel] : [];
                        } else {
                          next[prov.provider] = ["*"];
                        }
                        onChange(next);
                      }}
                      className="accent-[var(--primary)]"
                    />
                    Advanced: Restrict to specific models ({prov.models.length}{" "}
                    discovered)
                  </label>

                  {!isAutoProvider && (
                    <div className="grid gap-1.5 sm:grid-cols-2">
                      {prov.models.map((m) => {
                        const checked = currentModels.includes(m.modelId);
                        return (
                          <label
                            key={m.modelId}
                            className="flex items-center gap-2 rounded border border-border bg-card px-2.5 py-1.5 text-xs cursor-pointer hover:bg-secondary/60"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                toggleModelSelection(
                                  value,
                                  onChange,
                                  prov.provider,
                                  m.modelId
                                )
                              }
                              className="accent-[var(--primary)]"
                            />
                            <span className="truncate font-mono text-[11px]">
                              {m.modelId}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold">
            ModelMesh API Key Creation
          </h2>
          <p className="text-xs text-muted-foreground">
            {accountMode === "BYOK"
              ? "Issue ModelMesh keys scoped to your validated BYOK providers and models."
              : "Issue ModelMesh keys scoped to admin-managed Groq & Google Gemini models."}
          </p>
        </div>
        {canWrite && (
          <Button
            onClick={() => {
              setActionError(null);
              setSelectedModels({});
              setCreateOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Create API Key
          </Button>
        )}
      </div>

      {/* Managed Mode 15/24h Quota Banner */}
      {accountMode === "MANAGED" && quota && (
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-4 py-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold">
                  Managed Free Beta Quota
                </span>
                <Badge variant="default">
                  {quota.used} / {quota.limit} used ({quota.windowHours}h)
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Shared across all API keys in your workspace. Failed calls do
                not consume quota. Resets {formatDateTime(quota.resetsAt)}.
              </p>
            </div>
            <div className="text-right">
              <div className="text-xl font-semibold text-primary">
                {quota.remaining} remaining
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* BYOK Quick Provider Setup Hint if none validated yet */}
      {accountMode === "BYOK" &&
        !catalogQuery.isLoading &&
        operationalProviders.length === 0 && (
          <Card>
            <CardHeader>
              <CardTitle>Connect a Provider Key First</CardTitle>
              <CardDescription>
                In BYOK mode, connect &amp; validate at least one provider API
                key before creating a scoped ModelMesh API key.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {byokQuickStatus && <Alert>{byokQuickStatus}</Alert>}
              <div className="flex flex-wrap gap-2">
                {(["GROQ", "GEMINI", "OPENAI", "ANTHROPIC"] as ProviderType[]).map(
                  (p) => (
                    <Button
                      key={p}
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setByokQuickProvider(p);
                        setByokQuickKey("");
                      }}
                    >
                      Configure {p}
                    </Button>
                  )
                )}
                <Link to="/providers">
                  <Button size="sm">Open Provider Settings</Button>
                </Link>
              </div>
            </CardContent>
          </Card>
        )}

      {actionSuccess && <Alert variant="success">{actionSuccess}</Alert>}
      {actionError && <Alert variant="destructive">{actionError}</Alert>}
      {keysQuery.error && (
        <Alert variant="destructive">Failed to load API keys.</Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Your ModelMesh API Keys</CardTitle>
          <CardDescription>
            Requests to <code className="font-mono">POST /api/v1/chat/completions</code>{" "}
            are strictly restricted to each key&apos;s allowed providers and
            models. <strong>Revoke</strong> disables a key while retaining its
            audit record; <strong>Delete</strong> permanently removes the key.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {keysQuery.isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : keys.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <KeyRound className="h-8 w-8 text-muted-foreground" />
              <p className="mt-2 text-sm font-medium">No API keys yet</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Create a ModelMesh API key and select which providers/models it
                can access.
              </p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Prefix</TableHead>
                  <TableHead>Permissions</TableHead>
                  <TableHead>Routing</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Last Used</TableHead>
                  <TableHead>Created</TableHead>
                  {canWrite && (
                    <TableHead className="text-right">Actions</TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {keys.map((k) => {
                  const status = getKeyStatus(k);
                  const perms = summarizePermissions(k.allowedModels);
                  return (
                    <TableRow key={k.id}>
                      <TableCell className="font-medium">{k.name}</TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">
                        {k.keyPrefix}...
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {perms.length > 0 ? (
                            perms.map((p) => (
                              <Badge key={p} variant="secondary">
                                <ShieldCheck className="h-3 w-3" />
                                {p}
                              </Badge>
                            ))
                          ) : (
                            <Badge variant="outline">None configured</Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="font-mono text-[11px]">
                          {k.defaultRoutingStrategy ?? "balanced"}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            status === "ACTIVE"
                              ? "success"
                              : status === "REVOKED"
                              ? "destructive"
                              : "warning"
                          }
                        >
                          {status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatDateTime(k.lastUsedAt)}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatDateTime(k.createdAt)}
                      </TableCell>
                      {canWrite && (
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1.5">
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={status !== "ACTIVE"}
                              onClick={() => {
                                setActionError(null);
                                setEditTarget(k);
                                setEditName(k.name);
                                setEditRoutingStrategy(
                                  k.defaultRoutingStrategy ?? "balanced"
                                );
                                setEditModels(k.allowedModels ?? {});
                              }}
                            >
                              <SlidersHorizontal className="h-3.5 w-3.5" />
                              Edit
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={
                                status !== "ACTIVE" || rotateMutation.isPending
                              }
                              onClick={() => rotateMutation.mutate(k.id)}
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              Rotate
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={
                                status !== "ACTIVE" || revokeMutation.isPending
                              }
                              onClick={() => revokeMutation.mutate(k.id)}
                            >
                              <Ban className="h-3.5 w-3.5 text-warning" />
                              Revoke
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={deleteMutation.isPending}
                              onClick={() => {
                                setActionError(null);
                                setActionSuccess(null);
                                setDeleteTarget(k);
                              }}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-destructive" />
                              Delete
                            </Button>
                          </div>
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Create Key Dialog */}
      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create ModelMesh API Key"
        description="Select which operational providers and models this key is allowed to call."
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="key-name">API Key Name</Label>
              <Input
                id="key-name"
                placeholder="My Website"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="key-env">Environment</Label>
              <Select
                id="key-env"
                value={newEnv}
                onChange={(e) => setNewEnv(e.target.value as "live" | "dev")}
              >
                <option value="live">Production (mm_live_...)</option>
                <option value="dev">Development (mm_dev_...)</option>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="key-routing-strategy">
              Preferred Routing Strategy
            </Label>
            <Select
              id="key-routing-strategy"
              value={newRoutingStrategy}
              onChange={(e) =>
                setNewRoutingStrategy(e.target.value as RoutingStrategyType)
              }
            >
              <option value="balanced">Balanced (Default)</option>
              <option value="cost_optimized">Cost Optimized</option>
              <option value="latency_optimized">Latency Optimized</option>
              <option value="availability_optimized">
                Availability Optimized
              </option>
              <option value="explicit">Explicit Provider Selection</option>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label>Allowed Providers &amp; Models</Label>
            <p className="text-xs text-muted-foreground">
              Your application only needs to send a question. ModelMesh
              automatically chooses an eligible model from your selected
              providers.
            </p>
            {renderPermissionPicker(selectedModels, setSelectedModels)}
          </div>

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setCreateOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={
                createMutation.isPending || !hasSelectedModels(selectedModels)
              }
            >
              {createMutation.isPending ? "Creating..." : "Create Key"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Edit Name & Permissions Dialog */}
      <Dialog
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title="Edit API Key & Permissions"
        description="Changes take effect immediately on the gateway."
      >
        <form onSubmit={handleEditSave} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="edit-key-name">API Key Name</Label>
            <Input
              id="edit-key-name"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              required
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="edit-key-routing-strategy">
              Preferred Routing Strategy
            </Label>
            <Select
              id="edit-key-routing-strategy"
              value={editRoutingStrategy}
              onChange={(e) =>
                setEditRoutingStrategy(e.target.value as RoutingStrategyType)
              }
            >
              <option value="balanced">Balanced (Default)</option>
              <option value="cost_optimized">Cost Optimized</option>
              <option value="latency_optimized">Latency Optimized</option>
              <option value="availability_optimized">
                Availability Optimized
              </option>
              <option value="explicit">Explicit Provider Selection</option>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label>Allowed Providers &amp; Models</Label>
            <p className="text-xs text-muted-foreground">
              Your application only needs to send a question. ModelMesh
              automatically chooses an eligible model from your selected
              providers.
            </p>
            {renderPermissionPicker(editModels, setEditModels)}
          </div>

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditTarget(null)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={
                updateMutation.isPending || !hasSelectedModels(editModels)
              }
            >
              {updateMutation.isPending ? "Saving..." : "Save Changes"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Permanent Delete Confirmation Dialog */}
      <Dialog
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!deleteMutation.isPending) setDeleteTarget(null);
        }}
        title="Permanently Delete API Key"
        description="This action cannot be undone."
      >
        {deleteTarget && (
          <div className="space-y-4">
            <Alert variant="destructive">
              Deleting this API key permanently removes it from your workspace
              and immediately blocks any application using it. Historical usage
              analytics are preserved.
            </Alert>
            <div className="rounded-md border border-border bg-secondary/40 p-3 text-sm space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Key Name</span>
                <span className="font-medium">{deleteTarget.name}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Identifier</span>
                <code className="font-mono text-xs">
                  {deleteTarget.keyPrefix}...
                </code>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={deleteMutation.isPending}
                onClick={() => setDeleteTarget(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={deleteMutation.isPending}
                onClick={() => deleteMutation.mutate(deleteTarget.id)}
              >
                {deleteMutation.isPending ? "Deleting..." : "Delete Key"}
              </Button>
            </div>
          </div>
        )}
      </Dialog>

      {/* Quick BYOK Setup Dialog */}
      <Dialog
        open={Boolean(byokQuickProvider)}
        onClose={() => setByokQuickProvider(null)}
        title={`Configure ${byokQuickProvider ?? ""} BYOK Key`}
        description="Your key is encrypted with AES-256-GCM and validated immediately."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!byokQuickProvider || !byokQuickKey.trim()) return;
            quickByokMutation.mutate({
              provider: byokQuickProvider,
              apiKey: byokQuickKey.trim(),
            });
          }}
          className="space-y-4"
        >
          <div className="space-y-1.5">
            <Label htmlFor="quick-byok-key">Provider API Key</Label>
            <Input
              id="quick-byok-key"
              type="password"
              placeholder="Paste your provider key"
              value={byokQuickKey}
              onChange={(e) => setByokQuickKey(e.target.value)}
              autoComplete="off"
              required
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setByokQuickProvider(null)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={quickByokMutation.isPending}>
              <CheckCircle2 className="h-4 w-4" />
              {quickByokMutation.isPending
                ? "Validating..."
                : "Save & Validate"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* One-time Plaintext Key Reveal Dialog */}
      <Dialog
        open={Boolean(revealedKey)}
        onClose={() => setRevealedKey(null)}
        title="Save your ModelMesh API key"
        description="This plaintext key will only be shown once. Store it in a backend environment variable."
      >
        <div className="space-y-4">
          <Alert variant="warning">
            You will not be able to view this secret key again after closing this
            dialog.
          </Alert>
          <div className="flex items-center gap-2 rounded-md border border-border bg-muted/40 p-2.5">
            <code className="flex-1 break-all font-mono text-xs">
              {revealedKey}
            </code>
            <Button variant="outline" size="sm" onClick={handleCopyRevealed}>
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-success" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </>
              )}
            </Button>
          </div>
          <div className="flex justify-end">
            <Button onClick={() => setRevealedKey(null)}>Done</Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
