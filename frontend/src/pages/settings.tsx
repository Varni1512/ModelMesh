import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Moon, Sun } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTheme, type Theme } from "@/components/theme-provider";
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
import { authApi, billingApi } from "@/lib/api/endpoints";
import type { AccountMode } from "@/lib/api/types";
import { cn, formatDateTime } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth.store";

type SettingsTab = "profile" | "account" | "theme" | "security" | "free-beta";

export function SettingsPage() {
  const [tab, setTab] = useState<SettingsTab>("account");
  const [modeLoading, setModeLoading] = useState(false);
  const [modeFeedback, setModeFeedback] = useState<{
    type: "success" | "destructive";
    message: string;
  } | null>(null);

  const { theme, resolvedTheme, setTheme } = useTheme();
  const user = useAuthStore((s) => s.user);
  const tenant = useAuthStore((s) => s.tenant);
  const setTenant = useAuthStore((s) => s.setTenant);
  const clearSession = useAuthStore((s) => s.clearSession);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const quotaQuery = useQuery({
    queryKey: ["billing", "quota"],
    queryFn: billingApi.getQuota,
    enabled: tenant?.accountMode === "MANAGED",
  });

  const handleModeSwitch = async (nextMode: AccountMode) => {
    if (tenant?.accountMode === nextMode) return;
    setModeFeedback(null);
    setModeLoading(true);
    try {
      const res = await authApi.setMode(nextMode);
      setTenant(res.tenant);
      await queryClient.invalidateQueries();
      setModeFeedback({
        type: "success",
        message: `Switched workspace mode to ${nextMode}.`,
      });
    } catch (err) {
      setModeFeedback({
        type: "destructive",
        message:
          err instanceof ApiClientError
            ? err.message
            : "Failed to switch account mode.",
      });
    } finally {
      setModeLoading(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await authApi.logout();
    } catch {
      // ignore
    } finally {
      clearSession();
      navigate("/login", { replace: true });
    }
  };

  const tabs: Array<{ id: SettingsTab; label: string }> = [
    { id: "account", label: "Account & Mode" },
    { id: "profile", label: "Profile" },
    { id: "theme", label: "Theme" },
    { id: "security", label: "Security" },
    { id: "free-beta", label: "Free Beta" },
  ];

  const themeOptions: Array<{
    value: Theme;
    label: string;
    description: string;
    icon: typeof Sun;
  }> = [
    {
      value: "light",
      label: "Light (Default)",
      description: "Warm minimal surfaces, crisp borders, and muted teal accents.",
      icon: Sun,
    },
    {
      value: "dark",
      label: "Dark",
      description: "Dark charcoal surfaces with high-contrast text and teal accents.",
      icon: Moon,
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold">Account &amp; Settings</h2>
        <p className="text-xs text-muted-foreground">
          Manage your usage mode (BYOK vs Admin Managed), profile, theme, and
          session security.
        </p>
      </div>

      <div className="flex flex-wrap gap-1.5 border-b border-border pb-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={cn(
              "rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
              tab === t.id
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "account" && (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Workspace Account</CardTitle>
              <CardDescription>Tenant isolation &amp; usage mode</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 text-sm sm:grid-cols-2">
              <div>
                <span className="text-xs text-muted-foreground">
                  Workspace Name
                </span>
                <p className="mt-0.5 font-medium">{tenant?.name ?? "—"}</p>
              </div>
              <div>
                <span className="text-xs text-muted-foreground">
                  Workspace Slug
                </span>
                <p className="mt-0.5 font-mono text-xs">
                  {tenant?.slug ?? "—"}
                </p>
              </div>
              <div>
                <span className="text-xs text-muted-foreground">
                  Current Usage Mode
                </span>
                <div className="mt-1">
                  <Badge variant="default">
                    {tenant?.accountMode ?? "Not Selected"}
                  </Badge>
                </div>
              </div>
              <div>
                <span className="text-xs text-muted-foreground">Tenant ID</span>
                <p className="mt-0.5 font-mono text-xs">
                  {tenant?.id ?? user?.tenantId ?? "—"}
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Switch Usage Mode</CardTitle>
              <CardDescription>
                Switching modes never exposes or transfers provider credentials
                between modes.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {modeFeedback && (
                <Alert variant={modeFeedback.type}>{modeFeedback.message}</Alert>
              )}
              <div className="flex flex-wrap gap-3">
                <Button
                  variant={
                    tenant?.accountMode === "BYOK" ? "default" : "outline"
                  }
                  disabled={modeLoading || tenant?.accountMode === "BYOK"}
                  onClick={() => void handleModeSwitch("BYOK")}
                >
                  Use My Own API Keys (BYOK)
                </Button>
                <Button
                  variant={
                    tenant?.accountMode === "MANAGED" ? "default" : "outline"
                  }
                  disabled={modeLoading || tenant?.accountMode === "MANAGED"}
                  onClick={() => void handleModeSwitch("MANAGED")}
                >
                  Use Admin&apos;s API (Managed)
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "profile" && (
        <Card>
          <CardHeader>
            <CardTitle>Developer Profile</CardTitle>
            <CardDescription>
              Authenticated user identity for this workspace
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <span className="text-xs text-muted-foreground">Name</span>
              <p className="mt-0.5 font-medium">{user?.name ?? "—"}</p>
            </div>
            <div>
              <span className="text-xs text-muted-foreground">Email</span>
              <p className="mt-0.5 font-medium">{user?.email ?? "—"}</p>
            </div>
            <div>
              <span className="text-xs text-muted-foreground">Role</span>
              <div className="mt-1">
                <Badge variant="default">{user?.role ?? "—"}</Badge>
              </div>
            </div>
            <div>
              <span className="text-xs text-muted-foreground">Member Since</span>
              <p className="mt-0.5 text-xs">{formatDateTime(user?.createdAt)}</p>
            </div>
          </CardContent>
        </Card>
      )}

      {tab === "theme" && (
        <Card>
          <CardHeader>
            <CardTitle>Theme Preferences</CardTitle>
            <CardDescription>
              Currently active:{" "}
              <span className="capitalize">{resolvedTheme}</span> mode
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-3">
            {themeOptions.map(({ value, label, description, icon: Icon }) => (
              <button
                key={value}
                type="button"
                onClick={() => setTheme(value)}
                className={cn(
                  "flex flex-col items-start gap-2 rounded-md border p-4 text-left transition-colors cursor-pointer",
                  theme === value
                    ? "border-primary bg-primary/5"
                    : "border-border hover:bg-muted/50"
                )}
              >
                <Icon className="h-4 w-4 text-primary" />
                <div>
                  <div className="text-sm font-medium">{label}</div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {description}
                  </p>
                </div>
              </button>
            ))}
          </CardContent>
        </Card>
      )}

      {tab === "security" && (
        <Card>
          <CardHeader>
            <CardTitle>Session &amp; Security</CardTitle>
            <CardDescription>
              Short-lived JWT access tokens with HttpOnly refresh token rotation
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            <div className="rounded-md border border-border bg-muted/20 p-3 space-y-1.5">
              <p className="font-medium text-foreground">Active Session</p>
              <p className="text-muted-foreground">
                Your access token is held in memory only and automatically
                rotated via HttpOnly cookies. Signing out revokes your refresh
                token family on the server.
              </p>
            </div>
            <Button variant="destructive" size="sm" onClick={handleSignOut}>
              Sign out of this session
            </Button>
          </CardContent>
        </Card>
      )}

      {tab === "free-beta" && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle>Free Beta</CardTitle>
                <CardDescription>
                  No payment, wallet, or subscription required
                </CardDescription>
              </div>
              <Badge variant="default">FREE BETA</Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="grid gap-3 rounded-md border border-border bg-muted/20 p-3 sm:grid-cols-2">
              <div>
                <span className="text-muted-foreground">Active Mode</span>
                <div className="mt-0.5 font-medium">
                  {tenant?.accountMode ?? "Unset"}
                </div>
              </div>
              <div>
                <span className="text-muted-foreground">Managed Quota</span>
                <div className="mt-0.5 font-medium">
                  {tenant?.accountMode === "MANAGED" && quotaQuery.data?.quota
                    ? `${quotaQuery.data.quota.used} / ${quotaQuery.data.quota.limit} per ${quotaQuery.data.quota.windowHours}h`
                    : "15 successful requests / 24h (Managed only)"}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
