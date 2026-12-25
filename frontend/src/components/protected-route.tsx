import { useEffect, type ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { Skeleton } from "@/components/ui/skeleton";
import { refreshAccessToken } from "@/lib/api-client";
import { authApi } from "@/lib/api/endpoints";
import { isSessionExpired, useAuthStore } from "@/stores/auth.store";

export function AuthInitializer({ children }: { children: ReactNode }) {
  const isInitialized = useAuthStore((s) => s.isInitialized);
  const accessToken = useAuthStore((s) => s.accessToken);
  const setInitialized = useAuthStore((s) => s.setInitialized);

  useEffect(() => {
    if (isSessionExpired()) {
      void authApi.logout().catch(() => undefined);
      useAuthStore.getState().clearSession();
      return;
    }

    if (isInitialized) return;
    if (accessToken) {
      setInitialized(true);
      return;
    }

    let cancelled = false;
    void refreshAccessToken().finally(() => {
      if (!cancelled) {
        useAuthStore.getState().setInitialized(true);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [isInitialized, accessToken, setInitialized]);

  useEffect(() => {
    if (!accessToken) return;
    const interval = window.setInterval(() => {
      if (isSessionExpired()) {
        void authApi.logout().catch(() => undefined);
        useAuthStore.getState().clearSession();
      }
    }, 60_000);
    return () => window.clearInterval(interval);
  }, [accessToken]);

  if (!isInitialized) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-6">
        <div className="w-full max-w-sm space-y-3">
          <Skeleton className="h-6 w-36" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

export function ProtectedRoute({
  children,
  requireMode = true,
}: {
  children: ReactNode;
  requireMode?: boolean;
}) {
  const accessToken = useAuthStore((s) => s.accessToken);
  const user = useAuthStore((s) => s.user);
  const tenant = useAuthStore((s) => s.tenant);
  const location = useLocation();

  if (!accessToken || !user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  if (requireMode && !tenant?.accountMode && location.pathname !== "/select-mode") {
    return <Navigate to="/select-mode" replace />;
  }

  return <>{children}</>;
}

export function PublicOnlyRoute({ children }: { children: ReactNode }) {
  const accessToken = useAuthStore((s) => s.accessToken);
  const user = useAuthStore((s) => s.user);
  const tenant = useAuthStore((s) => s.tenant);

  if (accessToken && user) {
    return (
      <Navigate
        to={tenant?.accountMode ? "/api-keys" : "/select-mode"}
        replace
      />
    );
  }

  return <>{children}</>;
}
