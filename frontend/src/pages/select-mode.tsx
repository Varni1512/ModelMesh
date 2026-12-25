import { useQueryClient } from "@tanstack/react-query";
import { Cpu, KeyRound, ShieldCheck, Zap } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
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
import { ApiClientError } from "@/lib/api-client";
import { authApi } from "@/lib/api/endpoints";
import type { AccountMode } from "@/lib/api/types";
import { useAuthStore } from "@/stores/auth.store";

export function SelectModePage() {
  const [loadingMode, setLoadingMode] = useState<AccountMode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const setTenant = useAuthStore((s) => s.setTenant);

  const handleSelectMode = async (mode: AccountMode) => {
    setError(null);
    setLoadingMode(mode);
    try {
      const { tenant } = await authApi.setMode(mode);
      setTenant(tenant);
      await queryClient.invalidateQueries();
      navigate("/api-keys", { replace: true });
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to save account usage mode."
      );
    } finally {
      setLoadingMode(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-[2px]">
      <div className="w-full max-w-3xl rounded-lg border-2 border-border bg-card p-6 shadow-[6px_6px_0px_0px_var(--shadow)] space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Choose how you want to use ModelMesh
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            You can switch modes later from the user menu at any time.
          </p>
        </div>

        {error && <Alert variant="destructive">{error}</Alert>}

        <div className="grid gap-5 md:grid-cols-2">
          <Card className="flex flex-col justify-between">
            <CardHeader>
              <div className="mb-2 flex items-center justify-between">
                <div className="flex h-9 w-9 items-center justify-center rounded-md border border-border bg-secondary">
                  <KeyRound className="h-4 w-4 text-primary" />
                </div>
                <Badge variant="secondary">BYOK</Badge>
              </div>
              <CardTitle className="text-base">Use My Own API Keys</CardTitle>
              <CardDescription>
                Connect your own AI provider accounts and use your provider
                credits.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <ul className="space-y-2 text-xs text-muted-foreground">
                <li className="flex items-center gap-2">
                  <ShieldCheck className="h-3.5 w-3.5 text-success shrink-0" />
                  Groq, Google Gemini, OpenAI, and Anthropic supported
                </li>
                <li className="flex items-center gap-2">
                  <ShieldCheck className="h-3.5 w-3.5 text-success shrink-0" />
                  AES-256-GCM encrypted credential storage per workspace
                </li>
                <li className="flex items-center gap-2">
                  <ShieldCheck className="h-3.5 w-3.5 text-success shrink-0" />
                  No ModelMesh 15-request daily cap on your own keys
                </li>
              </ul>
              <Button
                className="w-full"
                disabled={loadingMode !== null}
                onClick={() => void handleSelectMode("BYOK")}
              >
                {loadingMode === "BYOK"
                  ? "Configuring BYOK..."
                  : "Continue with My Own Keys"}
              </Button>
            </CardContent>
          </Card>

          <Card className="flex flex-col justify-between">
            <CardHeader>
              <div className="mb-2 flex items-center justify-between">
                <div className="flex h-9 w-9 items-center justify-center rounded-md border border-border bg-secondary">
                  <Cpu className="h-4 w-4 text-primary" />
                </div>
                <Badge variant="default">MANAGED</Badge>
              </div>
              <CardTitle className="text-base">Use Admin&apos;s API</CardTitle>
              <CardDescription>
                Start immediately with the AI models provided by ModelMesh.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <ul className="space-y-2 text-xs text-muted-foreground">
                <li className="flex items-center gap-2">
                  <Zap className="h-3.5 w-3.5 text-primary shrink-0" />
                  Instant access to operational Groq &amp; Google Gemini models
                </li>
                <li className="flex items-center gap-2">
                  <Zap className="h-3.5 w-3.5 text-primary shrink-0" />
                  Up to 15 successful requests per 24-hour window (Free Beta)
                </li>
                <li className="flex items-center gap-2">
                  <Zap className="h-3.5 w-3.5 text-primary shrink-0" />
                  No provider API key setup or billing required
                </li>
              </ul>
              <Button
                // variant="outline"
                className="w-full"
                disabled={loadingMode !== null}
                onClick={() => void handleSelectMode("MANAGED")}
              >
                {loadingMode === "MANAGED"
                  ? "Configuring Managed..."
                  : "Continue with Admin's API"}
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
