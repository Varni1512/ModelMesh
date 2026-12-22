import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Play, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ApiClientError } from "@/lib/api-client";
import { billingApi, chatApi } from "@/lib/api/endpoints";
import type {
  ChatCompletionResponseDto,
  ProviderId,
  RoutingStrategy,
} from "@/lib/api/types";
import { formatUsdEstimate } from "@/lib/utils";

const PROVIDERS: Array<{ value: ProviderId; label: string }> = [
  { value: "auto", label: "Auto (Intelligent Routing)" },
  { value: "groq", label: "Groq" },
  { value: "openai", label: "OpenAI" },
  { value: "gemini", label: "Google Gemini" },
  { value: "anthropic", label: "Anthropic" },
];

const STRATEGIES: Array<{ value: RoutingStrategy; label: string }> = [
  { value: "balanced", label: "Balanced" },
  { value: "cost_optimized", label: "Cost Optimized" },
  { value: "latency_optimized", label: "Latency Optimized" },
  { value: "availability_optimized", label: "Availability Optimized" },
  { value: "explicit", label: "Explicit" },
];

export function PlaygroundPage() {
  const queryClient = useQueryClient();

  const [apiKey, setApiKey] = useState("");
  const [provider, setProvider] = useState<ProviderId>("auto");
  const [model, setModel] = useState("auto");
  const [routingStrategy, setRoutingStrategy] =
    useState<RoutingStrategy>("balanced");
  const [systemPrompt, setSystemPrompt] = useState(
    "You are a helpful engineering assistant."
  );
  const [userPrompt, setUserPrompt] = useState("");
  const [temperature, setTemperature] = useState("0.7");
  const [maxTokens, setMaxTokens] = useState("300");

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ChatCompletionResponseDto | null>(null);
  const [copied, setCopied] = useState(false);

  const pricingQuery = useQuery({
    queryKey: ["billing", "pricing"],
    queryFn: billingApi.getPricing,
  });

  const pricingList = pricingQuery.data?.pricing ?? [];
  const filteredModels = pricingList.filter((item) =>
    provider === "auto" ? true : item.provider.toLowerCase() === provider
  );

  const handleProviderChange = (next: ProviderId) => {
    setProvider(next);
    if (next === "auto") {
      setModel("auto");
      if (routingStrategy === "explicit") {
        setRoutingStrategy("balanced");
      }
    } else {
      setModel("default");
      setRoutingStrategy("explicit");
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!apiKey.trim()) {
      setError(
        "Enter a ModelMesh API key (mm_live_... or mm_dev_...) to execute requests."
      );
      return;
    }

    if (!userPrompt.trim()) {
      setError("User prompt cannot be empty.");
      return;
    }

    const messages: Array<{ role: "system" | "user"; content: string }> = [];
    if (systemPrompt.trim()) {
      messages.push({ role: "system", content: systemPrompt.trim() });
    }
    messages.push({ role: "user", content: userPrompt.trim() });

    setIsLoading(true);
    try {
      const response = await chatApi.complete(apiKey.trim(), {
        provider,
        model: model.trim() || "default",
        routingStrategy,
        messages,
        temperature: Number(temperature),
        maxTokens: Number(maxTokens),
      });
      setResult(response);
      void queryClient.invalidateQueries({ queryKey: ["billing"] });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(`${err.code}: ${err.message}`);
      } else {
        setError("Failed to execute completion request.");
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!result?.content) return;
    await navigator.clipboard.writeText(result.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleClear = () => {
    setUserPrompt("");
    setResult(null);
    setError(null);
  };

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <Card className="lg:col-span-5">
        <CardHeader>
          <CardTitle>Request Configuration</CardTitle>
          <CardDescription>
            Test routing, fallback, and BYOK/Managed execution against{" "}
            <code className="font-mono">POST /api/v1/chat/completions</code>.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="pg-apikey">ModelMesh API Key</Label>
                <Link
                  to="/api-keys"
                  className="text-[11px] font-medium text-primary hover:underline"
                >
                  Manage keys
                </Link>
              </div>
              <Input
                id="pg-apikey"
                type="password"
                placeholder="mm_live_... or mm_dev_..."
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                autoComplete="off"
              />
              <p className="text-[11px] text-muted-foreground">
                Held in memory only for this session. Never stored in localStorage.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="pg-provider">Provider</Label>
                <Select
                  id="pg-provider"
                  value={provider}
                  onChange={(e) =>
                    handleProviderChange(e.target.value as ProviderId)
                  }
                >
                  {PROVIDERS.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="pg-strategy">Routing Strategy</Label>
                <Select
                  id="pg-strategy"
                  value={routingStrategy}
                  onChange={(e) =>
                    setRoutingStrategy(e.target.value as RoutingStrategy)
                  }
                >
                  {STRATEGIES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pg-model">Model</Label>
              <Select
                id="pg-model"
                value={model}
                onChange={(e) => setModel(e.target.value)}
              >
                <option value="auto">auto</option>
                <option value="default">default</option>
                {filteredModels.map((m) => (
                  <option key={`${m.provider}-${m.model}`} value={m.model}>
                    {m.provider}: {m.model}
                  </option>
                ))}
              </Select>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="pg-temp">Temperature (0 – 2)</Label>
                <Input
                  id="pg-temp"
                  type="number"
                  step="0.1"
                  min="0"
                  max="2"
                  value={temperature}
                  onChange={(e) => setTemperature(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="pg-tokens">Max Output Tokens</Label>
                <Input
                  id="pg-tokens"
                  type="number"
                  min="1"
                  max="8192"
                  value={maxTokens}
                  onChange={(e) => setMaxTokens(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pg-system">System Prompt</Label>
              <Textarea
                id="pg-system"
                rows={2}
                value={systemPrompt}
                onChange={(e) => setSystemPrompt(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pg-user">User Prompt</Label>
              <Textarea
                id="pg-user"
                rows={4}
                placeholder="Ask something to test ModelMesh routing..."
                value={userPrompt}
                onChange={(e) => setUserPrompt(e.target.value)}
              />
            </div>

            <div className="flex gap-2">
              <Button type="submit" className="flex-1" disabled={isLoading}>
                <Play className="h-4 w-4" />
                {isLoading ? "Executing..." : "Run Completion"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleClear}
                disabled={isLoading}
              >
                <Trash2 className="h-4 w-4" />
                Clear
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card className="lg:col-span-7 flex flex-col">
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>Response &amp; Execution Telemetry</CardTitle>
            <CardDescription>
              Normalized gateway output, routing metadata, and cost estimate
            </CardDescription>
          </div>
          {result && (
            <Button variant="outline" size="sm" onClick={handleCopy}>
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-success" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </>
              )}
            </Button>
          )}
        </CardHeader>
        <CardContent className="flex-1 space-y-4">
          {error && <Alert variant="destructive">{error}</Alert>}

          {!result && !isLoading && !error && (
            <div className="flex h-64 items-center justify-center rounded-md border border-dashed border-border text-xs text-muted-foreground">
              Execute a request to inspect completion output and routing telemetry.
            </div>
          )}

          {isLoading && (
            <div className="flex h-64 items-center justify-center rounded-md border border-border bg-muted/20 text-xs text-muted-foreground">
              Routing request and awaiting provider completion...
            </div>
          )}

          {result && (
            <>
              <div className="flex flex-wrap gap-2">
                <Badge variant="default">
                  {result.provider} / {result.model}
                </Badge>
                <Badge variant="secondary">
                  Mode: {result.routing?.executionMode ?? "MANAGED"}
                </Badge>
                <Badge variant="secondary">{result.latencyMs}ms</Badge>
                {result.routing?.fallbackUsed && (
                  <Badge variant="warning">
                    Fallback Used ({result.routing.attemptCount} attempts)
                  </Badge>
                )}
                {result.cache?.hit && <Badge variant="success">Cache Hit</Badge>}
              </div>

              <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-muted/40 p-4 font-mono text-xs leading-relaxed text-foreground">
                {result.content}
              </pre>

              <div className="grid gap-3 rounded-md border border-border bg-muted/20 p-3 text-xs sm:grid-cols-3">
                <div>
                  <span className="text-muted-foreground">Token Usage</span>
                  <div className="mt-0.5 font-medium">
                    {result.usage.promptTokens} in / {result.usage.completionTokens}{" "}
                    out ({result.usage.totalTokens} total)
                  </div>
                </div>
                <div>
                  <span className="text-muted-foreground">Routing Strategy</span>
                  <div className="mt-0.5 font-medium">
                    {result.routing?.strategy ?? routingStrategy}
                  </div>
                </div>
                <div>
                  <span className="text-muted-foreground">
                    Est. Provider Cost (Analytics)
                  </span>
                  <div className="mt-0.5 font-medium">
                    {result.routing?.estimatedCost
                      ? formatUsdEstimate(result.routing.estimatedCost.amount)
                      : "$0.00"}{" "}
                    <span className="text-success">(User charge: $0)</span>
                  </div>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
