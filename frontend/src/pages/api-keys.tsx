import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, KeyRound, Plus, RefreshCw, Trash2 } from "lucide-react";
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
import { keysApi } from "@/lib/api/endpoints";
import type { ApiKeyDto } from "@/lib/api/types";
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

export function ApiKeysPage() {
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const canWrite = user?.role === "OWNER" || user?.role === "ADMIN";

  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newEnv, setNewEnv] = useState<"live" | "dev">("live");
  const [renameTarget, setRenameTarget] = useState<ApiKeyDto | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const keysQuery = useQuery({
    queryKey: ["keys"],
    queryFn: keysApi.list,
  });

  const createMutation = useMutation({
    mutationFn: keysApi.create,
    onSuccess: (data) => {
      setCreateOpen(false);
      setNewName("");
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

  const renameMutation = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      keysApi.rename(id, name),
    onSuccess: () => {
      setRenameTarget(null);
      setRenameValue("");
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ["keys"] });
    },
    onError: (err) => {
      setActionError(
        err instanceof ApiClientError ? err.message : "Failed to rename API key."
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
    onSuccess: () => {
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ["keys"] });
    },
    onError: (err) => {
      setActionError(
        err instanceof ApiClientError ? err.message : "Failed to revoke API key."
      );
    },
  });

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    createMutation.mutate({ name: newName.trim(), environment: newEnv });
  };

  const handleRename = (e: FormEvent) => {
    e.preventDefault();
    if (!renameTarget || !renameValue.trim()) return;
    renameMutation.mutate({ id: renameTarget.id, name: renameValue.trim() });
  };

  const handleCopyRevealed = async () => {
    if (!revealedKey) return;
    await navigator.clipboard.writeText(revealedKey);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const keys = keysQuery.data?.keys ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold">Gateway API Keys</h2>
          <p className="text-xs text-muted-foreground">
            Issue and manage Bearer keys for{" "}
            <code className="font-mono">POST /api/v1/chat/completions</code>.
          </p>
        </div>
        {canWrite && (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            Create API Key
          </Button>
        )}
      </div>

      {actionError && <Alert variant="destructive">{actionError}</Alert>}
      {keysQuery.error && (
        <Alert variant="destructive">Failed to load API keys.</Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Active &amp; Historical Keys</CardTitle>
          <CardDescription>
            Plaintext secrets are hashed with SHA-256 on the server and cannot be
            retrieved after creation.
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
                Create a development or production key to authenticate gateway
                requests.
              </p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Prefix</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Last Used</TableHead>
                  <TableHead>Created</TableHead>
                  {canWrite && <TableHead className="text-right">Actions</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {keys.map((k) => {
                  const status = getKeyStatus(k);
                  return (
                  <TableRow key={k.id}>
                    <TableCell className="font-medium">{k.name}</TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">
                      {k.keyPrefix}...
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
                              setRenameTarget(k);
                              setRenameValue(k.name);
                            }}
                          >
                            Rename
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
                            <Trash2 className="h-3.5 w-3.5 text-destructive" />
                            Revoke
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
        title="Create API Key"
        description="Generate a new ModelMesh gateway secret key."
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="key-name">Key Name</Label>
            <Input
              id="key-name"
              placeholder="Production Backend"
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
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setCreateOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? "Creating..." : "Create Key"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Rename Key Dialog */}
      <Dialog
        open={Boolean(renameTarget)}
        onClose={() => setRenameTarget(null)}
        title="Rename API Key"
      >
        <form onSubmit={handleRename} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="rename-input">New Name</Label>
            <Input
              id="rename-input"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              required
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setRenameTarget(null)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={renameMutation.isPending}>
              Save
            </Button>
          </div>
        </form>
      </Dialog>

      {/* One-time Plaintext Key Reveal Dialog */}
      <Dialog
        open={Boolean(revealedKey)}
        onClose={() => setRevealedKey(null)}
        title="Save your API key"
        description="This plaintext key will only be shown once. Store it securely now."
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
