import { motion } from "framer-motion";
import { ArrowDown, ArrowRight, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { fadeUp } from "./landing-data";

export function LandingArchitecture() {
  return (
    <section
      id="architecture"
      className="border-b-2 border-border bg-card py-14 sm:py-16"
    >
      <motion.div {...fadeUp} className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="mb-10 max-w-2xl space-y-2">
          <Badge variant="secondary">Architecture Overview</Badge>
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
            End-to-end request lifecycle
          </h2>
          <p className="text-sm text-muted-foreground">
            Every request flows through isolated authentication, caching,
            eligibility ranking, and fault-tolerant execution.
          </p>
        </div>

        <Card>
          <CardContent className="p-6 sm:p-8">
            <div className="flex flex-col items-center gap-4">
              {/* Layer 1: Client -> Auth -> Cache -> Discovery & Router */}
              <div className="grid w-full grid-cols-1 items-center gap-3 lg:grid-cols-[1fr_auto_1fr_auto_1fr_auto_1fr]">
                <div className="rounded-md border-2 border-border bg-secondary/50 p-4 shadow-[3px_3px_0px_0px_var(--shadow)]">
                  <p className="font-mono text-[11px] font-bold text-primary">
                    CLIENT
                  </p>
                  <p className="mt-1 text-sm font-semibold">Your App</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Sends <code>POST /chat/completions</code> with Bearer key
                  </p>
                </div>

                <div className="flex justify-center text-primary">
                  <ArrowRight className="hidden h-5 w-5 lg:block" />
                  <ArrowDown className="h-5 w-5 lg:hidden" />
                </div>

                <div className="rounded-md border-2 border-border bg-background p-4 shadow-[3px_3px_0px_0px_var(--shadow)]">
                  <p className="font-mono text-[11px] font-bold text-primary">
                    01 · GATEWAY AUTH
                  </p>
                  <p className="mt-1 text-sm font-semibold">
                    Auth &amp; Rate Limit
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Verifies API key, tenant scope &amp; Redis rate limits
                  </p>
                </div>

                <div className="flex justify-center text-primary">
                  <ArrowRight className="hidden h-5 w-5 lg:block" />
                  <ArrowDown className="h-5 w-5 lg:hidden" />
                </div>

                <div className="rounded-md border-2 border-border bg-background p-4 shadow-[3px_3px_0px_0px_var(--shadow)]">
                  <p className="font-mono text-[11px] font-bold text-primary">
                    02 · REDIS CACHE
                  </p>
                  <p className="mt-1 text-sm font-semibold">Cache Lookup</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Instant hit if identical prompt &amp; key permissions
                  </p>
                </div>

                <div className="flex justify-center text-primary">
                  <ArrowRight className="hidden h-5 w-5 lg:block" />
                  <ArrowDown className="h-5 w-5 lg:hidden" />
                </div>

                <div className="rounded-md border-2 border-border bg-background p-4 shadow-[3px_3px_0px_0px_var(--shadow)]">
                  <p className="font-mono text-[11px] font-bold text-primary">
                    03 · ROUTING ENGINE
                  </p>
                  <p className="mt-1 text-sm font-semibold">
                    Discovery &amp; Rank
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Picks best eligible model on cache miss
                  </p>
                </div>
              </div>

              {/* Connector Down to Execution */}
              <div className="flex flex-col items-center">
                <div className="h-4 w-0.5 bg-border" />
                <div className="flex items-center gap-1.5 rounded-full border-2 border-border bg-secondary px-3 py-1 font-mono text-[11px] font-semibold text-primary">
                  <ArrowDown className="h-3.5 w-3.5" />
                  <span>Ranked Model Candidates</span>
                </div>
                <div className="h-4 w-0.5 bg-border" />
              </div>

              {/* Layer 2: Execution Orchestrator + 4 Connected Providers */}
              <div className="w-full rounded-md border-2 border-border bg-secondary/30 p-5 shadow-[3px_3px_0px_0px_var(--shadow)]">
                <div className="flex flex-col items-start justify-between gap-2 border-b-2 border-border pb-3 sm:flex-row sm:items-center">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-primary" />
                    <span className="font-mono text-xs font-bold text-primary">
                      04 · EXECUTION ORCHESTRATOR
                    </span>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    Bounded Retries · Circuit Breakers · Automatic Fallback
                  </span>
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {[
                    { name: "Groq", note: "BYOK & Managed" },
                    { name: "Google Gemini", note: "BYOK & Managed" },
                    { name: "OpenAI", note: "BYOK" },
                    { name: "Anthropic", note: "BYOK" },
                  ].map((prov) => (
                    <div
                      key={prov.name}
                      className="rounded-md border-2 border-border bg-card px-3.5 py-2.5"
                    >
                      <p className="text-xs font-semibold text-foreground">
                        {prov.name}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {prov.note}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Connector Down to Output & Telemetry */}
              <div className="flex flex-col items-center">
                <div className="h-4 w-0.5 bg-border" />
                <div className="flex items-center gap-1.5 rounded-full border-2 border-border bg-secondary px-3 py-1 font-mono text-[11px] font-semibold text-primary">
                  <ArrowDown className="h-3.5 w-3.5" />
                  <span>Normalized Output &amp; Metrics</span>
                </div>
                <div className="h-4 w-0.5 bg-border" />
              </div>

              {/* Layer 3: Output -> Client + PostgreSQL Telemetry */}
              <div className="grid w-full gap-4 md:grid-cols-2">
                <div className="rounded-md border-2 border-border bg-background p-4 shadow-[3px_3px_0px_0px_var(--shadow)]">
                  <p className="font-mono text-[11px] font-bold text-primary">
                    05A · UNIFIED RESPONSE
                  </p>
                  <p className="mt-1 text-sm font-semibold">
                    Returned to Your App
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Consistent JSON with selected provider, model, content, and
                    token usage.
                  </p>
                </div>

                <div className="rounded-md border-2 border-border bg-background p-4 shadow-[3px_3px_0px_0px_var(--shadow)]">
                  <p className="font-mono text-[11px] font-bold text-primary">
                    05B · POSTGRESQL TELEMETRY
                  </p>
                  <p className="mt-1 text-sm font-semibold">
                    Analytics &amp; Request Logs
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Saves tenant-isolated usage, latency, fallback state, and
                    sanitized status.
                  </p>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </motion.div>
    </section>
  );
}
