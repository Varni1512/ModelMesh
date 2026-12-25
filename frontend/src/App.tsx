import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { ErrorBoundary } from "@/components/error-boundary";
import { DashboardLayout } from "@/components/layout/dashboard-layout";
import {
  AuthInitializer,
  ProtectedRoute,
  PublicOnlyRoute,
} from "@/components/protected-route";
import { ThemeProvider } from "@/components/theme-provider";
import { ApiKeysPage } from "@/pages/api-keys";
import { LoginPage } from "@/pages/login";
import { RegisterPage } from "@/pages/register";

const UsageAnalyticsPage = lazy(() =>
  import("@/pages/analytics").then((m) => ({ default: m.UsageAnalyticsPage }))
);
const DocsPage = lazy(() =>
  import("@/pages/docs").then((m) => ({ default: m.DocsPage }))
);
const ProvidersPage = lazy(() =>
  import("@/pages/providers").then((m) => ({ default: m.ProvidersPage }))
);
const PlaygroundPage = lazy(() =>
  import("@/pages/playground").then((m) => ({ default: m.PlaygroundPage }))
);
const LandingPage = lazy(() =>
  import("@/pages/landing").then((m) => ({ default: m.LandingPage }))
);
const SelectModePage = lazy(() =>
  import("@/pages/select-mode").then((m) => ({ default: m.SelectModePage }))
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

export function AppRoutes() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
          Loading...
        </div>
      }
    >
      <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route
        path="/login"
        element={
          <PublicOnlyRoute>
            <>
              <LandingPage />
              <LoginPage />
            </>
          </PublicOnlyRoute>
        }
      />
      <Route
        path="/register"
        element={
          <PublicOnlyRoute>
            <>
              <LandingPage />
              <RegisterPage />
            </>
          </PublicOnlyRoute>
        }
      />
      <Route
        path="/select-mode"
        element={
          <ProtectedRoute requireMode={false}>
            <>
              <LandingPage />
              <SelectModePage />
            </>
          </ProtectedRoute>
        }
      />
      <Route
        path="/api-keys"
        element={
          <ProtectedRoute>
            <DashboardLayout>
              <ApiKeysPage />
            </DashboardLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/analytics"
        element={
          <ProtectedRoute>
            <DashboardLayout>
              <UsageAnalyticsPage />
            </DashboardLayout>
          </ProtectedRoute>
        }
      />
      <Route path="/docs" element={<DocsPage />} />
      <Route path="/docs/:slug" element={<DocsPage />} />
      <Route
        path="/providers"
        element={
          <ProtectedRoute>
            <DashboardLayout>
              <ProvidersPage />
            </DashboardLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/playground"
        element={
          <ProtectedRoute>
            <DashboardLayout>
              <PlaygroundPage />
            </DashboardLayout>
          </ProtectedRoute>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="light">
        <QueryClientProvider client={queryClient}>
          <BrowserRouter>
            <AuthInitializer>
              <AppRoutes />
            </AuthInitializer>
          </BrowserRouter>
        </QueryClientProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
