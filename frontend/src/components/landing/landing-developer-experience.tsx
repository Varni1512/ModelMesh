import { motion } from "framer-motion";
import { BookOpen, Check, Copy, Layers, Terminal } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { CODE_SNIPPETS, type CodeLang, fadeUp } from "./landing-data";

export function LandingDeveloperExperience() {
  const [activeLang, setActiveLang] = useState<CodeLang>("curl");
  const [copied, setCopied] = useState(false);

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(CODE_SNIPPETS[activeLang].code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in non-HTTPS context
    }
  };

  return (
    <section
      id="developers"
      className="border-b-2 border-border bg-background py-14 sm:py-16"
    >
      <motion.div
        {...fadeUp}
        className="mx-auto grid max-w-7xl items-start gap-8 px-4 sm:px-6 lg:grid-cols-5"
      >
        <div className="space-y-4 lg:col-span-2">
          <Badge variant="secondary">Developer Experience</Badge>
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Clean HTTP contract, zero vendor lock-in
          </h2>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Integrate once with standard REST JSON. Switch providers, rotate
            keys, or change routing strategies from the dashboard without
            redeploying your application.
          </p>
          <div className="space-y-2 pt-2 text-xs text-muted-foreground">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-primary" />
              <span>Consistent usage &amp; error schema across providers</span>
            </div>
            <div className="flex items-center gap-2">
              <Terminal className="h-4 w-4 text-primary" />
              <span>Built-in Playground for live key testing</span>
            </div>
          </div>
          <div className="pt-2">
            <Link to="/docs" target="_blank" rel="noopener noreferrer">
              <Button variant="outline" size="sm">
                <BookOpen className="h-3.5 w-3.5" />
                Explore Full API Reference
              </Button>
            </Link>
          </div>
        </div>

        <Card className="overflow-hidden lg:col-span-3">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b-2 border-border bg-secondary/50 py-3">
            <div className="flex gap-1.5">
              {(["curl", "typescript", "python"] as CodeLang[]).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => setActiveLang(lang)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                    activeLang === lang
                      ? "border-border bg-primary text-primary-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {CODE_SNIPPETS[lang].label}
                </button>
              ))}
            </div>
            <Button size="sm" variant="outline" onClick={handleCopyCode}>
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-primary" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </>
              )}
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            <pre className="overflow-x-auto p-5 font-mono text-xs leading-relaxed text-foreground">
              {CODE_SNIPPETS[activeLang].code}
            </pre>
          </CardContent>
        </Card>
      </motion.div>
    </section>
  );
}
