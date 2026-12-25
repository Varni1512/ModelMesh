import { motion } from "framer-motion";
import { ArrowRight, BookOpen, CheckCircle2, Sparkles, Terminal } from "lucide-react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { useAuthStore } from "@/stores/auth.store";

export function LandingHero() {
  const isAuthenticated = useAuthStore((s) => Boolean(s.accessToken && s.user));

  return (
    <section className="border-b-2 border-border bg-background py-14 sm:py-20">
      <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 sm:px-6 lg:grid-cols-2">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: "easeOut" }}
          className="space-y-6"
        >
          <div className="inline-flex items-center gap-2 rounded-md border-2 border-border bg-card px-3 py-1 text-xs font-medium shadow-[2px_2px_0px_0px_var(--shadow)]">
            <Sparkles className="h-3.5 w-3.5 text-primary" />
            <span>Dynamic Model Discovery · Free Beta</span>
          </div>

          <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-5xl sm:leading-[1.12]">
            One unified LLM gateway with automatic routing &amp; fallback.
          </h1>

          <p className="max-w-xl text-base leading-relaxed text-muted-foreground">
            Stop hardcoding model IDs or managing separate provider SDKs.
            ModelMesh discovers available models across Groq, Google Gemini,
            OpenAI, and Anthropic, picks the best eligible model at runtime, and
            handles retries, caching, and usage analytics for you.
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <Link to={isAuthenticated ? "/api-keys" : "/register"}>
              <Button size="lg">
                {isAuthenticated ? "Go to Dashboard" : "Get Started Free"}
                <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
            <Link to="/docs" target="_blank" rel="noopener noreferrer">
              <Button variant="outline" size="lg">
                <BookOpen className="h-4 w-4" />
                Read Documentation
              </Button>
            </Link>
          </div>

          <div className="flex flex-wrap gap-x-6 gap-y-2 pt-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
              BYOK (AES-256-GCM) &amp; Managed modes
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
              Model-less API requests
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
              Redis caching &amp; circuit breakers
            </span>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.08, ease: "easeOut" }}
        >
          <Card className="overflow-hidden">
            <CardHeader className="border-b-2 border-border bg-secondary/50 py-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 font-mono text-xs font-semibold">
                  <Terminal className="h-3.5 w-3.5 text-primary" />
                  POST /api/v1/chat/completions
                </span>
                <Badge variant="success">200 OK</Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-4 p-5 font-mono text-xs">
              <div>
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Request (no model required)
                </p>
                <pre className="overflow-x-auto rounded-md border border-border bg-secondary/40 p-3 text-foreground">
{`{
  "messages": [
    { "role": "user", "content": "Hello ModelMesh!" }
  ]
}`}
                </pre>
              </div>
              <div>
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Gateway Response
                </p>
                <pre className="overflow-x-auto rounded-md border border-border bg-secondary/40 p-3 text-foreground">
{`{
  "success": true,
  "data": {
    "provider": "groq",
    "model": "openai/gpt-oss-20b",
    "routing": {
      "strategy": "balanced",
      "executionMode": "BYOK",
      "fallbackUsed": false
    },
    "usage": { "promptTokens": 12, "completionTokens": 24, "totalTokens": 36 },
    "cache": { "hit": false }
  }
}`}
                </pre>
              </div>
            </CardContent>
          </Card>
        </motion.div>
      </div>
    </section>
  );
}
