import { motion } from "framer-motion";
import { CheckCircle2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { fadeUp, PROVIDERS } from "./landing-data";

export function LandingProviders() {
  return (
    <section
      id="providers"
      className="border-b-2 border-border bg-card py-14 sm:py-16"
    >
      <motion.div {...fadeUp} className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="mb-10 max-w-2xl space-y-2">
          <Badge variant="secondary">Provider Integrations</Badge>
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Four leading LLM providers behind one contract
          </h2>
          <p className="text-sm text-muted-foreground">
            Each adapter uses its official SDK, normalizes responses and token
            counts, and supports live model discovery.
          </p>
        </div>

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {PROVIDERS.map((p) => (
            <Card key={p.name} className="flex flex-col justify-between">
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-base">{p.name}</CardTitle>
                  <Badge variant="outline">{p.modes}</Badge>
                </div>
                <CardDescription className="pt-1 text-xs leading-relaxed">
                  {p.description}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-1.5 pt-0">
                {p.highlights.map((item) => (
                  <div
                    key={item}
                    className="flex items-center gap-2 text-xs text-muted-foreground"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-primary" />
                    <span>{item}</span>
                  </div>
                ))}
              </CardContent>
            </Card>
          ))}
        </div>
      </motion.div>
    </section>
  );
}
