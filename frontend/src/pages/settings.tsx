import { useQuery } from "@tanstack/react-query";
import { Monitor, Moon, Sun } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTheme, type Theme } from "@/components/theme-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { authApi, billingApi } from "@/lib/api/endpoints";
import { cn, formatDateTime } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth.store";

type SettingsTab = "profile" | "account" | "theme" | "security" | "free-beta";

export function SettingsPage() {
  const [tab, setTab] = useState<SettingsTab>("profile");
  const { theme, resolvedTheme, setTheme } = useTheme();
  const user = useAuthStore((s) => s.user);
  const tenant = useAuthStore((s) => s.tenant);
  const clearSession = useAuthStore((s) => s.clearSession);
  const navigate = useNavigate();

  const plansQuery = useQuery({
    queryKey: ["billing", "plans"],
    queryFn: billingApi.getPlans,
  });

  const walletQuery = useQuery({
    queryKey: ["billing", "wallet"],
    queryFn: billingApi.getWallet,
  });

  const subscriptionQuery = useQuery({
    queryKey: ["billing", "subscription"],
    queryFn: billingApi.getSubscription,
  });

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
    { id: "profile", label: "Profile" },
    { id: "account", label: "Account" },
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
      label: "Retro Neobrutalism (Default)",
      description: "Warm cream surfaces, solid borders, and muted teal accents.",
      icon: Sun,
    },
    {
      value: "dark",
      label: "Dark Retro",
      description: "Warm dark slate surfaces with sage and cream contrast.",
      icon: Moon,
    },
    {
      value: "system",
      label: "System",
      description: "Automatically match your OS appearance.",
      icon: Monitor,
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold">Settings</h2>
        <p className="text-xs text-muted-foreground">
          Manage your profile, workspace details, appearance, and Free Beta
          status.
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

      {tab === "account" && (
        <Card>
          <CardHeader>
            <CardTitle>Workspace Account</CardTitle>
            <CardDescription>Tenant isolation &amp; identifiers</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <span className="text-xs text-muted-foreground">Workspace Name</span>
              <p className="mt-0.5 font-medium">{tenant?.name ?? "—"}</p>
            </div>
            <div>
              <span className="text-xs text-muted-foreground">Workspace Slug</span>
              <p className="mt-0.5 font-mono text-xs">{tenant?.slug ?? "—"}</p>
            </div>
            <div>
              <span className="text-xs text-muted-foreground">Tenant ID</span>
              <p className="mt-0.5 font-mono text-xs">
                {tenant?.id ?? user?.tenantId ?? "—"}
              </p>
            </div>
            <div>
              <span className="text-xs text-muted-foreground">Status</span>
              <div className="mt-1">
                <Badge variant="success">{tenant?.status ?? "ACTIVE"}</Badge>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {tab === "theme" && (
        <Card>
          <CardHeader>
            <CardTitle>Theme Preferences</CardTitle>
            <CardDescription>
              Currently active: <span className="capitalize">{resolvedTheme}</span>{" "}
              mode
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
                <CardTitle>Free Beta Plan</CardTitle>
                <CardDescription>
                  Monetization and payment processing are disabled
                </CardDescription>
              </div>
              <Badge variant="default">FREE BETA</Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            <div className="grid gap-3 rounded-md border border-border bg-muted/20 p-3 sm:grid-cols-2">
              <div>
                <span className="text-muted-foreground">Plan Code</span>
                <div className="mt-0.5 font-medium">
                  {subscriptionQuery.data?.subscription.planCode ??
                    plansQuery.data?.plans?.[0]?.code ??
                    "FREE_BETA"}
                </div>
              </div>
              <div>
                <span className="text-muted-foreground">Payment Required</span>
                <div className="mt-0.5 font-medium text-success">
                  {walletQuery.data?.wallet.paymentRequired ? "Yes" : "No ($0.00)"}
                </div>
              </div>
              <div>
                <span className="text-muted-foreground">Rate Limit</span>
                <div className="mt-0.5 font-medium">
                  {plansQuery.data?.plans?.[0]?.requestsPerMinute ?? 60} req/min
                </div>
              </div>
              <div>
                <span className="text-muted-foreground">Execution Modes</span>
                <div className="mt-0.5 font-medium">
                  MANAGED (Free Beta) &amp; BYOK
                </div>
              </div>
            </div>
            <p className="text-muted-foreground">
              {walletQuery.data?.wallet.message ??
                "ModelMesh is currently in Free Beta. No credits, wallet top-ups, or subscriptions are required."}
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
