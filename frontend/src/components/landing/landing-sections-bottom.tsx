import { motion } from "framer-motion";
import { Activity, ArrowRight, ChevronDown } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAuthStore } from "@/stores/auth.store";
import { fadeUp, FAQS } from "./landing-data";

export function LandingWhyModelMesh() {
  return (
    <section className="border-b-2 border-border bg-background py-14 sm:py-16">
      <motion.div {...fadeUp} className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="mb-10 max-w-2xl space-y-2">
          <Badge variant="secondary">Why ModelMesh</Badge>
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Built to eliminate brittle single-provider integrations
          </h2>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base text-muted-foreground">
                Without ModelMesh
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5 text-xs text-muted-foreground">
              <p>• Hardcoded model IDs break when providers deprecate models.</p>
              <p>• Separate SDKs, auth headers, and response formats per vendor.</p>
              <p>• Rate limits and outages fail directly in user-facing features.</p>
              <p>• No unified usage, token, or latency visibility across teams.</p>
            </CardContent>
          </Card>

          <Card className="border-primary">
            <CardHeader>
              <CardTitle className="text-base text-primary">
                With ModelMesh
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5 text-xs text-foreground">
              <p>• Dynamic discovery keeps available models current automatically.</p>
              <p>• Single unified API across Groq, Gemini, OpenAI, and Anthropic.</p>
              <p>• Bounded retries, circuit breakers, and policy-enforced fallback.</p>
              <p>• Isolated BYOK encryption, Redis caching, and real-time analytics.</p>
            </CardContent>
          </Card>
        </div>
      </motion.div>
    </section>
  );
}

export function LandingFaq() {
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  return (
    <section
      id="faq"
      className="border-b-2 border-border bg-card py-14 sm:py-16"
    >
      <motion.div {...fadeUp} className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="mb-8 space-y-2 text-center">
          <Badge variant="secondary">FAQ</Badge>
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Frequently asked questions
          </h2>
        </div>

        <div className="mx-auto max-w-4xl space-y-3">
          {FAQS.map((item, idx) => {
            const isOpen = openFaq === idx;
            return (
              <Card key={item.q} className="bg-background">
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  aria-expanded={isOpen}
                  className="flex w-full items-center justify-between gap-4 p-4 text-left text-sm font-semibold cursor-pointer"
                >
                  <span>{item.q}</span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${
                      isOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>
                {isOpen && (
                  <div className="border-t border-border px-4 pb-4 pt-3 text-xs leading-relaxed text-muted-foreground">
                    {item.a}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      </motion.div>
    </section>
  );
}

export function LandingCtaAndFooter() {
  const isAuthenticated = useAuthStore((s) => Boolean(s.accessToken && s.user));

  return (
    <>
      <section className="bg-background py-14 sm:py-16">
        <motion.div {...fadeUp} className="mx-auto max-w-7xl px-4 sm:px-6">
          <Card className="bg-card">
            <CardContent className="flex flex-col items-start justify-between gap-6 p-6 sm:flex-row sm:items-center sm:p-8">
              <div className="space-y-2">
                <Badge variant="default">FREE BETA</Badge>
                <h2 className="text-xl font-bold tracking-tight sm:text-2xl">
                  Ready to route AI traffic with confidence?
                </h2>
                <p className="max-w-xl text-sm text-muted-foreground">
                  Create a workspace in seconds, connect your BYOK keys or use
                  Managed mode, and make your first model-less request.
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                <Link to={isAuthenticated ? "/api-keys" : "/register"}>
                  <Button size="lg">
                    {isAuthenticated ? "Open Dashboard" : "Get Started"}
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
                <Link to="/docs" target="_blank" rel="noopener noreferrer">
                  <Button variant="outline" size="lg">
                    Documentation
                  </Button>
                </Link>
              </div>
            </CardContent>
          </Card>
        </motion.div>
      </section>

      <footer className="border-t-2 border-border bg-card py-10">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 text-xs sm:grid-cols-2 sm:px-6 md:grid-cols-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2 font-bold text-foreground">
              <Activity className="h-4 w-4 text-primary" />
              <span>ModelMesh</span>
            </div>
            <p className="leading-relaxed text-muted-foreground">
              Multi-provider LLM gateway with dynamic model discovery, automatic
              routing, and isolated BYOK &amp; Managed execution.
            </p>
          </div>

          <div className="space-y-2">
            <p className="font-semibold text-foreground">Product</p>
            <div className="flex flex-col space-y-1.5 text-muted-foreground">
              <Link to="/register" className="hover:text-foreground">
                Get Started
              </Link>
              <Link to="/login" className="hover:text-foreground">
                Sign In
              </Link>
              <Link to="/api-keys" className="hover:text-foreground">
                API Keys
              </Link>
              <Link to="/playground" className="hover:text-foreground">
                Playground
              </Link>
            </div>
          </div>

          <div className="space-y-2">
            <p className="font-semibold text-foreground">Documentation</p>
            <div className="flex flex-col space-y-1.5 text-muted-foreground">
              <Link
                to="/docs"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-foreground"
              >
                Overview
              </Link>
              <Link
                to="/docs/quickstart"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-foreground"
              >
                Quickstart
              </Link>
              <Link
                to="/docs/api-reference"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-foreground"
              >
                API Reference
              </Link>
            </div>
          </div>

          <div className="space-y-2">
            <p className="font-semibold text-foreground">Status</p>
            <p className="text-muted-foreground">
              Currently in Free Beta. Payment collection is disabled.
            </p>
          </div>
        </div>
      </footer>
    </>
  );
}
