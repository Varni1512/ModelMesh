import {
  Activity,
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Cpu,
  KeyRound,
  LogOut,
  Menu,
  Moon,
  Sun,
  Terminal,
  User,
  X,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { useTheme } from "@/components/theme-provider";
import { Badge } from "@/components/ui/badge";
import { authApi } from "@/lib/api/endpoints";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth.store";

const PAGE_TITLES: Record<string, string> = {
  "/api-keys": "API Key Creation",
  "/playground": "Playground",
  "/analytics": "Usage & Analytics",
  "/docs": "Documentation",
  "/providers": "Provider Settings",
};

export function DashboardLayout({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const location = useLocation();
  const navigate = useNavigate();
  const { theme, setTheme } = useTheme();
  const user = useAuthStore((s) => s.user);
  const tenant = useAuthStore((s) => s.tenant);
  const clearSession = useAuthStore((s) => s.clearSession);

  const accountMode = tenant?.accountMode ?? null;
  const pageTitle = PAGE_TITLES[location.pathname] ?? "ModelMesh";

  const navItems: Array<{
    to: string;
    label: string;
    icon: typeof KeyRound;
    newTab?: boolean;
  }> = [
    { to: "/api-keys", label: "API Key Creation", icon: KeyRound },
    { to: "/playground", label: "Playground", icon: Terminal },
    { to: "/analytics", label: "Usage & Analytics", icon: BarChart3 },
    { to: "/docs", label: "Documentation", icon: BookOpen, newTab: true },
    ...(accountMode === "BYOK"
      ? [{ to: "/providers", label: "Provider Settings", icon: Cpu }]
      : []),
  ];

  const handleLogout = async () => {
    try {
      await authApi.logout();
    } catch {
      // Clear local session regardless
    } finally {
      clearSession();
      navigate("/login", { replace: true });
    }
  };

  const cycleTheme = () => {
    setTheme(theme === "light" ? "dark" : "light");
  };

  const ThemeIcon = theme === "dark" ? Moon : Sun;

  const sidebarContent = (isMobile = false) => (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex h-14 items-center justify-between border-b-2 border-border px-4">
        <div className="flex items-center gap-2.5 overflow-hidden">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Activity className="h-4 w-4" />
          </div>
          {(!collapsed || isMobile) && (
            <span className="truncate text-sm font-semibold tracking-tight">
              ModelMesh
            </span>
          )}
        </div>
        {isMobile ? (
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation menu"
            className="rounded-md p-1 text-muted-foreground hover:bg-muted cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="hidden rounded-md p-1 text-muted-foreground hover:bg-muted lg:inline-flex cursor-pointer"
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </button>
        )}
      </div>

      <nav className="flex-1 space-y-1 p-2.5" aria-label="Primary navigation">
        {navItems.map(({ to, label, icon: Icon, newTab }) => (
          <NavLink
            key={to}
            to={to}
            target={newTab ? "_blank" : undefined}
            rel={newTab ? "noopener noreferrer" : undefined}
            onClick={() => {
              if (isMobile) setMobileOpen(false);
            }}
            className={({ isActive }) =>
              cn(
                "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
                isActive
                  ? "border border-border bg-primary/15 text-foreground font-semibold shadow-[2px_2px_0px_0px_var(--shadow)]"
                  : "text-muted-foreground hover:bg-secondary/70 hover:text-foreground",
                collapsed && !isMobile && "justify-center px-2"
              )
            }
            title={collapsed && !isMobile ? label : undefined}
          >
            <Icon className="h-4 w-4 shrink-0" />
            {(!collapsed || isMobile) && <span className="truncate">{label}</span>}
          </NavLink>
        ))}
      </nav>

      {(!collapsed || isMobile) && (
        <div className="border-t border-border p-3">
          <div className="rounded-md border border-border bg-muted/40 p-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-foreground">
                {accountMode === "BYOK" ? "BYOK Mode" : "Admin Managed"}
              </span>
              <Badge variant="default">FREE BETA</Badge>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {accountMode === "BYOK"
                ? "Using your own encrypted provider API keys."
                : "15 successful requests / 24h free quota."}
            </p>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          "hidden shrink-0 border-r-2 border-border bg-sidebar transition-all duration-150 lg:block",
          collapsed ? "w-16" : "w-60"
        )}
      >
        <div className="sticky top-0 h-screen">{sidebarContent(false)}</div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-64 border-r-2 border-border bg-sidebar">
            {sidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b-2 border-border bg-card px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-md p-1.5 text-muted-foreground hover:bg-muted lg:hidden cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm">
              <span className="hidden text-muted-foreground sm:inline">
                {tenant?.name ?? "Workspace"}
              </span>
              <span className="hidden text-muted-foreground sm:inline">/</span>
              <h1 className="font-semibold text-foreground">{pageTitle}</h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {accountMode && (
              <Badge variant="secondary" className="hidden sm:inline-flex">
                {accountMode}
              </Badge>
            )}
            <Badge variant="default" className="hidden md:inline-flex">
              FREE BETA
            </Badge>

            <button
              type="button"
              onClick={cycleTheme}
              aria-label={`Switch theme (current: ${theme})`}
              title={`Theme: ${theme === "light" ? "Light" : "Dark"}`}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 text-xs font-medium text-foreground shadow-[2px_2px_0px_0px_var(--shadow)] hover:bg-secondary cursor-pointer"
            >
              <ThemeIcon className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {theme === "light" ? "Light" : "Dark"}
              </span>
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setProfileOpen((o) => !o)}
                aria-label="User menu"
                className="flex items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs shadow-[2px_2px_0px_0px_var(--shadow)] hover:bg-secondary cursor-pointer"
              >
                <div className="flex h-5 w-5 items-center justify-center rounded-full bg-primary/15 text-primary">
                  <User className="h-3 w-3" />
                </div>
                <span className="hidden max-w-[140px] truncate font-medium sm:inline">
                  {user?.name ?? "Developer"}
                </span>
              </button>

              {profileOpen && (
                <div
                  className="absolute right-0 mt-1.5 w-56 rounded-md border-2 border-border bg-card p-1.5 shadow-[3px_3px_0px_0px_var(--shadow)]"
                  onMouseLeave={() => setProfileOpen(false)}
                >
                  <div className="border-b border-border px-2.5 py-2">
                    <p className="truncate text-xs font-medium text-foreground">
                      {user?.name}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {user?.email}
                    </p>
                    <p className="mt-1 text-[11px] font-medium text-primary">
                      Role: {user?.role} · Mode: {accountMode ?? "Unset"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      navigate("/select-mode");
                    }}
                    className="mt-1 flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-foreground hover:bg-secondary cursor-pointer"
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5" />
                    Switch Mode
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      void handleLogout();
                    }}
                    className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-destructive hover:bg-destructive/10 cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sign out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
