import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Bot,
  Eye,
  EyeOff,
  Loader2,
  Send,
  Sparkles,
  Trash2,
  User,
} from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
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
import { ApiClientError } from "@/lib/api-client";
import { chatApi, providersApi } from "@/lib/api/endpoints";
import type {
  ChatCompletionResponseDto,
  RoutingStrategy,
} from "@/lib/api/types";
import { useAuthStore } from "@/stores/auth.store";

interface PlaygroundTurn {
  id: string;
  role: "user" | "assistant";
  content: string;
  metadata?: ChatCompletionResponseDto;
}

export function PlaygroundPage() {
  const tenant = useAuthStore((s) => s.tenant);
  const accountMode = tenant?.accountMode ?? "MANAGED";

  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [selectionMode, setSelectionMode] = useState<"auto" | "explicit">(
    "auto"
  );
  const [provider, setProvider] = useState<string>("groq");
  const [model, setModel] = useState<string>("");
  const [strategy, setStrategy] = useState<RoutingStrategy>("balanced");
  const [systemPrompt, setSystemPrompt] = useState("");
  const [temperature, setTemperature] = useState("0.7");
  const [maxTokens, setMaxTokens] = useState("512");
  const [promptInput, setPromptInput] = useState("");
  const [turns, setTurns] = useState<PlaygroundTurn[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const discoveredQuery = useQuery({
    queryKey: ["providers", "discovered"],
    queryFn: providersApi.getDiscovered,
  });

  const eligibleModelsForProvider = useMemo(() => {
    const models = discoveredQuery.data?.models ?? [];
    return models.filter((m) => m.provider === provider && m.eligible);
  }, [discoveredQuery.data?.models, provider]);

  const availableProviders = useMemo(() => {
    return accountMode === "BYOK"
      ? ["groq", "gemini", "openai", "anthropic"]
      : ["groq", "gemini"];
  }, [accountMode]);

  const chatMutation = useMutation({
    mutationFn: async (userContent: string) => {
      const trimmedKey = apiKey.trim();
      if (!trimmedKey) {
        throw new Error(
          "Enter a ModelMesh API key (mm_...) to execute requests."
        );
      }

      const historyMessages: Array<{
        role: "system" | "user" | "assistant";
        content: string;
      }> = [];

      if (systemPrompt.trim()) {
        historyMessages.push({ role: "system", content: systemPrompt.trim() });
      }
      for (const t of turns) {
        historyMessages.push({ role: t.role, content: t.content });
      }
      historyMessages.push({ role: "user", content: userContent });

      const parsedTemp = Number(temperature);
      const parsedMaxTokens = Number(maxTokens);

      return chatApi.complete(trimmedKey, {
        ...(selectionMode === "explicit"
          ? {
              provider,
              ...(model.trim() ? { model: model.trim() } : {}),
            }
          : {}),
        routingStrategy: strategy,
        messages: historyMessages,
        ...(Number.isFinite(parsedTemp) ? { temperature: parsedTemp } : {}),
        ...(Number.isFinite(parsedMaxTokens) && parsedMaxTokens > 0
          ? { maxTokens: Math.round(parsedMaxTokens) }
          : {}),
      });
    },
    onSuccess: (response, userContent) => {
      setErrorMsg(null);
      setTurns((prev) => [
        ...prev,
        {
          id: `u-${Date.now()}`,
          role: "user",
          content: userContent,
        },
        {
          id: `a-${Date.now() + 1}`,
          role: "assistant",
          content: response.content,
          metadata: response,
        },
      ]);
      setPromptInput("");
    },
    onError: (err) => {
      if (err instanceof ApiClientError) {
        setErrorMsg(`${err.code}: ${err.message}`);
      } else if (err instanceof Error) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg("Failed to complete chat request.");
      }
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const content = promptInput.trim();
    if (!content || chatMutation.isPending) return;
    setErrorMsg(null);
    chatMutation.mutate(content);
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
      {/* Configuration Sidebar */}
      <Card className="h-fit">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Sparkles className="h-4 w-4 text-primary" />
            Request Settings
          </CardTitle>
          <CardDescription>
            Execute live chat completions against your ModelMesh gateway.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="pg-api-key">ModelMesh API Key</Label>
              <Link
                to="/api-keys"
                className="text-xs text-primary underline underline-offset-4"
              >
                Create key
              </Link>
            </div>
            <div className="relative">
              <Input
                id="pg-api-key"
                type={showKey ? "text" : "password"}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="mm_..."
                className="pr-9 font-mono text-xs"
                autoComplete="off"
              />
              <button
                type="button"
                onClick={() => setShowKey((s) => !s)}
                aria-label={showKey ? "Hide API key" : "Show API key"}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                {showKey ? (
                  <EyeOff className="h-3.5 w-3.5" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Kept in memory only; never stored in browser storage.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="pg-selection-mode">Model Selection</Label>
            <Select
              id="pg-selection-mode"
              value={selectionMode}
              onChange={(e) =>
                setSelectionMode(e.target.value as "auto" | "explicit")
              }
            >
              <option value="auto">Auto Model Selection (Recommended)</option>
              <option value="explicit">Explicit Provider / Model</option>
            </Select>
          </div>

          {selectionMode === "explicit" && (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="pg-provider">Provider</Label>
                <Select
                  id="pg-provider"
                  value={provider}
                  onChange={(e) => {
                    setProvider(e.target.value);
                    setModel("");
                  }}
                >
                  {availableProviders.map((p) => (
                    <option key={p} value={p}>
                      {p.toUpperCase()}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="pg-model">Model (optional)</Label>
                {eligibleModelsForProvider.length > 0 ? (
                  <Select
                    id="pg-model"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                  >
                    <option value="">Auto-select within {provider}</option>
                    {eligibleModelsForProvider.map((m) => (
                      <option key={m.modelId} value={m.modelId}>
                        {m.modelId}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <Input
                    id="pg-model"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    placeholder="Leave blank for auto-select"
                    className="font-mono text-xs"
                  />
                )}
              </div>
            </>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="pg-strategy">Routing Strategy</Label>
            <Select
              id="pg-strategy"
              value={strategy}
              onChange={(e) => setStrategy(e.target.value as RoutingStrategy)}
            >
              <option value="balanced">Balanced (Default)</option>
              <option value="cost_optimized">Cost Optimized</option>
              <option value="latency_optimized">Latency Optimized</option>
              <option value="availability_optimized">
                Availability Optimized
              </option>
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="pg-temp">Temperature</Label>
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
              <Label htmlFor="pg-max-tokens">Max Tokens</Label>
              <Input
                id="pg-max-tokens"
                type="number"
                min="1"
                max="4096"
                value={maxTokens}
                onChange={(e) => setMaxTokens(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="pg-system">System Prompt (optional)</Label>
            <textarea
              id="pg-system"
              rows={3}
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              placeholder="You are a concise technical assistant."
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
        </CardContent>
      </Card>

      {/* Conversation Area */}
      <Card className="flex min-h-[540px] flex-col">
        <CardHeader className="flex flex-row items-center justify-between border-b border-border pb-4">
          <div>
            <CardTitle className="text-base">Chat Playground</CardTitle>
            <CardDescription>
              {selectionMode === "auto"
                ? `Automatic model discovery & routing (${strategy})`
                : `Explicit target: ${provider}${model ? ` / ${model}` : " (auto model)"}`}
            </CardDescription>
          </div>
          {turns.length > 0 && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setTurns([]);
                setErrorMsg(null);
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear
            </Button>
          )}
        </CardHeader>

        <CardContent className="flex flex-1 flex-col justify-between gap-4 pt-4">
          {errorMsg && <Alert variant="destructive">{errorMsg}</Alert>}

          <div className="flex-1 space-y-4 overflow-y-auto pr-1">
            {turns.length === 0 ? (
              <div className="flex h-full min-h-[260px] flex-col items-center justify-center rounded-md border border-dashed border-border p-6 text-center">
                <Bot className="mb-2 h-8 w-8 text-muted-foreground" />
                <p className="text-sm font-medium">
                  Ready for live completions
                </p>
                <p className="mt-1 max-w-md text-xs text-muted-foreground">
                  Paste a ModelMesh API key on the left and send a prompt.
                  ModelMesh will automatically select an eligible discovered
                  model allowed by your key.
                </p>
              </div>
            ) : (
              turns.map((turn) => (
                <div
                  key={turn.id}
                  className={`rounded-md border p-3.5 text-sm ${
                    turn.role === "user"
                      ? "border-border bg-muted/40"
                      : "border-border bg-card"
                  }`}
                >
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {turn.role === "user" ? (
                        <>
                          <User className="h-3.5 w-3.5" /> User
                        </>
                      ) : (
                        <>
                          <Bot className="h-3.5 w-3.5 text-primary" /> Assistant
                        </>
                      )}
                    </span>
                    {turn.metadata && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="secondary">
                          {turn.metadata.provider} / {turn.metadata.model}
                        </Badge>
                        {turn.metadata.routing?.executionMode && (
                          <Badge variant="outline">
                            {turn.metadata.routing.executionMode}
                          </Badge>
                        )}
                        {turn.metadata.cache?.hit && (
                          <Badge variant="success">Cached</Badge>
                        )}
                        {turn.metadata.routing?.fallbackUsed && (
                          <Badge variant="warning">Fallback</Badge>
                        )}
                      </div>
                    )}
                  </div>
                  <p className="whitespace-pre-wrap leading-relaxed text-foreground">
                    {turn.content || "(Empty response content)"}
                  </p>
                  {turn.metadata && (
                    <div className="mt-2.5 flex flex-wrap gap-3 border-t border-border pt-2 text-[11px] text-muted-foreground">
                      <span>
                        Tokens: {turn.metadata.usage.totalTokens} (
                        {turn.metadata.usage.promptTokens} in /{" "}
                        {turn.metadata.usage.completionTokens} out)
                      </span>
                      <span>Latency: {turn.metadata.latencyMs}ms</span>
                      {turn.metadata.routing?.strategy && (
                        <span>Strategy: {turn.metadata.routing.strategy}</span>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleSubmit} className="space-y-2 border-t border-border pt-3">
            <textarea
              rows={3}
              value={promptInput}
              onChange={(e) => setPromptInput(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  const content = promptInput.trim();
                  if (content && !chatMutation.isPending) {
                    setErrorMsg(null);
                    chatMutation.mutate(content);
                  }
                }
              }}
              placeholder="Ask anything... (Cmd/Ctrl + Enter to send)"
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">
                Uses real <code>POST /api/v1/chat/completions</code>
              </span>
              <Button
                type="submit"
                disabled={chatMutation.isPending || !promptInput.trim()}
              >
                {chatMutation.isPending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Generating...
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" />
                    Send
                  </>
                )}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
