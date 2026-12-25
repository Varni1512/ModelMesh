import { zodResolver } from "@hookform/resolvers/zod";
import { X } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router-dom";
import { z } from "zod";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiClientError } from "@/lib/api-client";
import { authApi } from "@/lib/api/endpoints";
import { useAuthStore } from "@/stores/auth.store";

const registerSchema = z.object({
  tenantName: z.string().trim().min(1, "Workspace name is required.").max(120),
  tenantSlug: z
    .string()
    .trim()
    .min(2, "Workspace slug must be at least 2 characters.")
    .max(80)
    .regex(
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
      "Use lowercase letters, numbers, and hyphens only."
    ),
  name: z.string().trim().min(1, "Your name is required.").max(120),
  email: z.string().trim().email("Enter a valid email address."),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .max(128),
});

type RegisterFormValues = z.infer<typeof registerSchema>;

export function RegisterPage() {
  const [serverError, setServerError] = useState<string | null>(null);
  const navigate = useNavigate();
  const setSession = useAuthStore((s) => s.setSession);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
  });

  const onSubmit = async (values: RegisterFormValues) => {
    setServerError(null);
    try {
      const data = await authApi.register(values);
      setSession({
        accessToken: data.accessToken,
        user: data.user,
        tenant: data.tenant,
      });
      navigate(data.tenant?.accountMode ? "/api-keys" : "/select-mode", {
        replace: true,
      });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setServerError(err.message);
      } else {
        setServerError("Registration failed. Check that the backend is running.");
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
            <CardTitle className="text-lg">Create your workspace</CardTitle>
            <CardDescription>
              Start routing across Groq, OpenAI, Gemini, and Anthropic for free.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
              {serverError && <Alert variant="destructive">{serverError}</Alert>}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="tenantName">Workspace Name</Label>
                  <Input
                    id="tenantName"
                    placeholder="Acme AI"
                    {...register("tenantName", {
                      onChange: (e) => {
                        const slug = String(e.target.value)
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, "-")
                          .replace(/^-+|-+$/g, "");
                        setValue("tenantSlug", slug, { shouldValidate: false });
                      },
                    })}
                  />
                  {errors.tenantName && (
                    <p className="text-xs text-destructive">
                      {errors.tenantName.message}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="tenantSlug">Workspace Slug</Label>
                  <Input
                    id="tenantSlug"
                    placeholder="acme-ai"
                    {...register("tenantSlug")}
                  />
                  {errors.tenantSlug && (
                    <p className="text-xs text-destructive">
                      {errors.tenantSlug.message}
                    </p>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="name">Full Name</Label>
                <Input id="name" placeholder="Jane Doe" {...register("name")} />
                {errors.name && (
                  <p className="text-xs text-destructive">{errors.name.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="email">Work Email</Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  placeholder="jane@acme.ai"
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
                  autoComplete="new-password"
                  placeholder="At least 8 characters"
                  {...register("password")}
                />
                {errors.password && (
                  <p className="text-xs text-destructive">
                    {errors.password.message}
                  </p>
                )}
              </div>

              <Button type="submit" className="w-full" disabled={isSubmitting}>
                {isSubmitting ? "Creating workspace..." : "Create workspace"}
              </Button>
            </form>

            <p className="mt-4 text-center text-xs text-muted-foreground">
              Already have a workspace?{" "}
              <Link to="/login" className="font-medium text-primary hover:underline">
                Sign in
              </Link>
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
