import { motion } from "framer-motion";
import {
  BarChart3,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { fadeUp, HOW_IT_WORKS } from "./landing-data";

const FEATURES = [
  {
    icon: RefreshCw,
    title: "Dynamic Model Discovery",
    description:
      "Automatically queries provider APIs, caches eligibility in PostgreSQL, and uses Redis locks to prevent duplicate refreshes.",
  },
  {
    icon: Sparkles,
    title: "Auto Model Selection",
    description:
      "Send requests with only messages—no hardcoded model IDs required. ModelMesh ranks eligible models by your strategy.",
  },
  {
    icon: ShieldCheck,
    title: "Retries & Circuit Breakers",
    description:
      "Handles HTTP 429 rate limits, 5xx errors, and timeouts with bounded retries, cooldowns, and automatic fallback.",
  },
  {
    icon: Lock,
    title: "BYOK & Managed Modes",
    description:
      "Bring your own AES-256-GCM encrypted provider keys or start immediately in Managed Free Beta mode.",
  },
  {
    icon: Zap,
    title: "Redis Caching & Rate Limits",
    description:
      "Deterministic SHA-256 response caching isolated per tenant and API key permissions, plus distributed rate limiting.",
  },
  {
    icon: BarChart3,
    title: "Usage Analytics & Logs",
    description:
      "Track requests, token usage, latency, cache hits, and fallback events per provider and model in real time.",
  },
];

export function LandingFeatures() {
  return (
    <>
      <section
        id="features"
        className="border-b-2 border-border bg-card py-14 sm:py-16"
      >
        <motion.div {...fadeUp} className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="mb-10 max-w-2xl space-y-2">
            <Badge variant="secondary">Features &amp; Capabilities</Badge>
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
              Production infrastructure built for AI teams
            </h2>
            <p className="text-sm text-muted-foreground">
              Everything needed to route, cache, isolate, and monitor LLM
              traffic across multiple tenants and keys.
            </p>
          </div>

          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ icon: Icon, title, description }) => (
              <Card key={title}>
                <CardHeader>
                  <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-md border border-border bg-secondary text-primary">
                    <Icon className="h-4 w-4" />
                  </div>
                  <CardTitle className="text-base">{title}</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {description}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>
        </motion.div>
      </section>

      <section className="border-b-2 border-border bg-background py-14 sm:py-16">
        <motion.div {...fadeUp} className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="mb-10 max-w-2xl space-y-2">
            <Badge variant="secondary">How It Works</Badge>
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
              From signup to live gateway calls in minutes
            </h2>
          </div>

          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {HOW_IT_WORKS.map((item) => (
              <Card key={item.step} className="bg-card">
                <CardHeader>
                  <span className="font-mono text-xs font-bold text-primary">
                    STEP {item.step}
                  </span>
                  <CardTitle className="text-base">{item.title}</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {item.description}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>
        </motion.div>
      </section>
    </>
  );
}
