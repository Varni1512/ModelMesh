import { zodResolver } from "@hookform/resolvers/zod";
import { X } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { z } from "zod";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiClientError } from "@/lib/api-client";
import { authApi } from "@/lib/api/endpoints";
import { useAuthStore } from "@/stores/auth.store";

const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(1, "Password is required."),
  tenantSlug: z.string().trim().optional(),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const [serverError, setServerError] = useState<string | null>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const setSession = useAuthStore((s) => s.setSession);

  const from =
    (location.state as { from?: string } | null)?.from || "/api-keys";

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);
    try {
      const data = await authApi.login({
        email: values.email,
        password: values.password,
        ...(values.tenantSlug ? { tenantSlug: values.tenantSlug } : {}),
      });
      setSession({
        accessToken: data.accessToken,
        user: data.user,
        tenant: data.tenant,
      });
      navigate(data.tenant?.accountMode ? from : "/select-mode", {
        replace: true,
      });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setServerError(err.message);
      } else {
        setServerError("Unable to sign in. Check that the backend is running.");
      }
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-[2px]">
      <div className="w-full max-w-md">
        <Card className="relative shadow-[6px_6px_0px_0px_var(--shadow)]">
          <Link
            to="/"
            aria-label="Close"
            className="absolute right-4 top-4 rounded-md border border-border bg-background p-1.5 text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </Link>
          <CardHeader className="pr-12">
            <CardTitle className="text-lg">Sign in to your workspace</CardTitle>
            <CardDescription>
              Access your multi-provider LLM gateway, API keys, and usage logs.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
              {serverError && <Alert variant="destructive">{serverError}</Alert>}

              <div className="space-y-1.5">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  placeholder="developer@company.com"
                  {...register("email")}
                />
                {errors.email && (
                  <p className="text-xs text-destructive">{errors.email.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="••••••••"
                  {...register("password")}
                />
                {errors.password && (
                  <p className="text-xs text-destructive">
                    {errors.password.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="tenantSlug">
                  Workspace Slug{" "}
                  <span className="text-muted-foreground">(optional)</span>
                </Label>
                <Input
                  id="tenantSlug"
                  placeholder="acme-ai"
                  {...register("tenantSlug")}
                />
              </div>

              <Button type="submit" className="w-full" disabled={isSubmitting}>
                {isSubmitting ? "Signing in..." : "Sign in"}
              </Button>
            </form>

            <p className="mt-4 text-center text-xs text-muted-foreground">
              Don&apos;t have an account?{" "}
              <Link to="/register" className="font-medium text-primary hover:underline">
                Create workspace
              </Link>
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
