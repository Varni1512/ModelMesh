import { useQuery } from "@tanstack/react-query";
import { Activity, Info } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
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
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { billingApi } from "@/lib/api/endpoints";
import type { ProviderType } from "@/lib/api/types";
import { formatDateTime, formatNumber, formatUsdEstimate } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth.store";

type TimeRange = "24h" | "7d" | "30d";

const COLORS = ["#627777", "#71866C", "#B68B52", "#354B4B"];

export function UsageAnalyticsPage() {
  const tenant = useAuthStore((s) => s.tenant);
  const accountMode = tenant?.accountMode ?? "MANAGED";

  const [range, setRange] = useState<TimeRange>("7d");
  const [providerFilter, setProviderFilter] = useState<string>("ALL");
  const [modelFilter, setModelFilter] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [page, setPage] = useState<number>(1);
  const pageSize = 15;

  const usageQuery = useQuery({
    queryKey: [
      "billing",
      "usage",
      {
        provider: providerFilter === "ALL" ? undefined : providerFilter,
        limit: 100,
      },
    ],
    queryFn: () =>
      billingApi.getUsage({
        provider:
          providerFilter === "ALL"
            ? undefined
            : (providerFilter as ProviderType),
        limit: 100,
      }),
  });

  const quotaQuery = useQuery({
    queryKey: ["billing", "quota"],
    queryFn: billingApi.getQuota,
    enabled: accountMode === "MANAGED",
  });

  const filteredRecords = useMemo(() => {
    const records = usageQuery.data?.records ?? [];
    const now = Date.now();
    const modelQ = modelFilter.trim().toLowerCase();

    return records.filter((r) => {
      const ts = new Date(r.createdAt).getTime();
      if (range === "24h" && now - ts > 24 * 60 * 60 * 1000) return false;
      if (range === "7d" && now - ts > 7 * 24 * 60 * 60 * 1000) return false;
      if (range === "30d" && now - ts > 30 * 24 * 60 * 60 * 1000) return false;
      if (statusFilter !== "ALL" && r.status !== statusFilter) return false;
      if (modelQ && !r.model.toLowerCase().includes(modelQ)) return false;
      return true;
    });
  }, [usageQuery.data?.records, range, statusFilter, modelFilter]);

  const metrics = useMemo(() => {
    let inputTokens = 0;
    let outputTokens = 0;
    let totalTokens = 0;
    let success = 0;
    let failed = 0;
    let cacheHits = 0;
    let fallbacks = 0;
    let totalLatency = 0;
    let estCost = 0;

    const providerMap = new Map<string, number>();
    const modelMap = new Map<string, number>();

    for (const r of filteredRecords) {
      inputTokens += r.inputTokens;
      outputTokens += r.outputTokens;
      totalTokens += r.totalTokens;
      if (r.status === "SUCCESS") success += 1;
      else failed += 1;
      if (r.cacheHit) cacheHits += 1;
      if (r.fallbackUsed) fallbacks += 1;
      totalLatency += r.latencyMs;
      estCost += Number(r.estimatedCost || 0);

      providerMap.set(r.provider, (providerMap.get(r.provider) ?? 0) + 1);
      modelMap.set(r.model, (modelMap.get(r.model) ?? 0) + 1);
    }

    const total = filteredRecords.length;
    return {
      total,
      success,
      failed,
      inputTokens,
      outputTokens,
      totalTokens,
      avgLatencyMs: total > 0 ? Math.round(totalLatency / total) : 0,
      cacheHitRate: total > 0 ? Math.round((cacheHits / total) * 100) : 0,
      fallbacks,
      estCost,
      providerData: Array.from(providerMap.entries()).map(([name, count]) => ({
        name,
        count,
      })),
      modelData: Array.from(modelMap.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([model, count]) => ({ model, count })),
    };
  }, [filteredRecords]);

  const quota = quotaQuery.data?.quota;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold">Usage &amp; Analytics</h2>
          <p className="text-xs text-muted-foreground">
            Real tenant-scoped gateway telemetry, token usage, and request logs.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label htmlFor="range-select">Timeframe</Label>
            <Select
              id="range-select"
              value={range}
              onChange={(e) => setRange(e.target.value as TimeRange)}
              className="w-36"
            >
              <option value="24h">Last 24 hours</option>
              <option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option>
            </Select>
          </div>

          <div className="space-y-1">
            <Label htmlFor="prov-filter">Provider</Label>
            <Select
              id="prov-filter"
              value={providerFilter}
              onChange={(e) => setProviderFilter(e.target.value)}
              className="w-32"
            >
              <option value="ALL">All Providers</option>
              <option value="GROQ">Groq</option>
              <option value="GEMINI">Gemini</option>
              {accountMode === "BYOK" && <option value="OPENAI">OpenAI</option>}
              {accountMode === "BYOK" && (
                <option value="ANTHROPIC">Anthropic</option>
              )}
            </Select>
          </div>

          <div className="space-y-1">
            <Label htmlFor="model-filter">Model</Label>
            <Input
              id="model-filter"
              placeholder="Filter model..."
              value={modelFilter}
              onChange={(e) => setModelFilter(e.target.value)}
              className="w-40"
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="status-filter">Status</Label>
            <Select
              id="status-filter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-32"
            >
              <option value="ALL">All Status</option>
              <option value="SUCCESS">Success</option>
              <option value="FAILED">Failed</option>
            </Select>
          </div>
        </div>
      </div>

      {/* Mode-Specific Notice / Quota Banner */}
      {accountMode === "MANAGED" && quota && (
        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle>Managed Free Beta Quota (24-Hour Window)</CardTitle>
              <Badge variant="default">
                {quota.used} / {quota.limit} used
              </Badge>
            </div>
            <CardDescription>
              Maximum {quota.limit} successful chat requests per {quota.windowHours}
              -hour window shared across all keys. Failed calls do not count.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 text-xs sm:grid-cols-3">
            <div>
              <span className="text-muted-foreground">Requests Used</span>
              <div className="mt-0.5 text-lg font-semibold">{quota.used}</div>
            </div>
            <div>
              <span className="text-muted-foreground">Remaining Requests</span>
              <div className="mt-0.5 text-lg font-semibold text-success">
                {quota.remaining}
              </div>
            </div>
            <div>
              <span className="text-muted-foreground">Window Resets</span>
              <div className="mt-0.5 font-medium">
                {formatDateTime(quota.resetsAt)}
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {accountMode === "BYOK" && (
        <Alert>
          <Info className="h-4 w-4 shrink-0" />
          <span className="text-xs">
            In BYOK mode, estimated provider costs ({formatUsdEstimate(metrics.estCost)}) are informational analytics only. You pay your LLM providers directly.
          </span>
        </Alert>
      )}

      {usageQuery.error && (
        <Alert variant="destructive">Failed to fetch analytics records.</Alert>
      )}

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs text-muted-foreground">
              Total / Success / Failed
            </CardTitle>
          </CardHeader>
          <CardContent>
            {usageQuery.isLoading ? (
              <Skeleton className="h-6 w-24" />
            ) : (
              <div className="text-xl font-semibold">
                {formatNumber(metrics.total)}{" "}
                <span className="text-xs font-normal text-muted-foreground">
                  ({metrics.success} ok / {metrics.failed} err)
                </span>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs text-muted-foreground">
              Tokens (Prompt / Completion)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-xl font-semibold">
              {formatNumber(metrics.totalTokens)}
            </div>
            <p className="text-xs text-muted-foreground">
              {formatNumber(metrics.inputTokens)} in /{" "}
              {formatNumber(metrics.outputTokens)} out
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs text-muted-foreground">
              Avg Latency
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-xl font-semibold">{metrics.avgLatencyMs}ms</div>
            <p className="text-xs text-muted-foreground">
              {metrics.fallbacks} fallback(s)
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs text-muted-foreground">
              Cache Hit Rate
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-xl font-semibold">{metrics.cacheHitRate}%</div>
            <p className="text-xs text-muted-foreground">
              Execution mode: {accountMode}
            </p>
          </CardContent>
        </Card>
      </div>

      {filteredRecords.length === 0 && !usageQuery.isLoading ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <Activity className="h-8 w-8 text-muted-foreground" />
            <h3 className="mt-3 text-sm font-semibold">No API requests yet</h3>
            <p className="mt-1 max-w-md text-xs text-muted-foreground">
              Create a ModelMesh API key and send a request from your app or
              cURL (see Documentation) to view live analytics here.
            </p>
            <div className="mt-4 flex gap-2">
              <Link to="/api-keys">
                <Button size="sm">Create API Key</Button>
              </Link>
              <Link to="/docs" target="_blank" rel="noopener noreferrer">
                <Button variant="outline" size="sm">
                  View Documentation
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Provider Usage</CardTitle>
                <CardDescription>Requests per provider</CardDescription>
              </CardHeader>
              <CardContent className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={metrics.providerData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="count" name="Requests" radius={[3, 3, 0, 0]}>
                      {metrics.providerData.map((entry, idx) => (
                        <Cell
                          key={entry.name}
                          fill={COLORS[idx % COLORS.length]}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Model Usage</CardTitle>
                <CardDescription>Top models by request count</CardDescription>
              </CardHeader>
              <CardContent className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={metrics.modelData} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis
                      type="number"
                      allowDecimals={false}
                      tick={{ fontSize: 11 }}
                    />
                    <YAxis
                      dataKey="model"
                      type="category"
                      width={130}
                      tick={{ fontSize: 10 }}
                    />
                    <Tooltip />
                    <Bar
                      dataKey="count"
                      name="Requests"
                      fill="#627777"
                      radius={[0, 3, 3, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Recent API Requests</CardTitle>
              <CardDescription>
                Sanitized request execution records (no prompts or secrets stored)
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Timestamp</TableHead>
                    <TableHead>Provider</TableHead>
                    <TableHead>Model</TableHead>
                    <TableHead>Mode</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Tokens</TableHead>
                    <TableHead>Latency</TableHead>
                    <TableHead>Cache / Fallback</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredRecords
                    .slice((page - 1) * pageSize, page * pageSize)
                    .map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                        {formatDateTime(r.createdAt)}
                      </TableCell>
                      <TableCell className="text-xs font-medium">
                        {r.provider}
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {r.model}
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary">{r.executionMode}</Badge>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            r.status === "SUCCESS" ? "success" : "destructive"
                          }
                        >
                          {r.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs">
                        {r.totalTokens} ({r.inputTokens}/{r.outputTokens})
                      </TableCell>
                      <TableCell className="text-xs">{r.latencyMs}ms</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {r.cacheHit ? "Cached" : "Live"}
                        {r.fallbackUsed ? " · Fallback" : ""}
                        {r.errorCode ? ` · ${r.errorCode}` : ""}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {filteredRecords.length > pageSize && (
                <div className="mt-4 flex items-center justify-between border-t border-border pt-3 text-xs text-muted-foreground">
                  <span>
                    Showing {(page - 1) * pageSize + 1}–
                    {Math.min(page * pageSize, filteredRecords.length)} of{" "}
                    {filteredRecords.length} requests
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </Button>
                    <span>
                      Page {page} of{" "}
                      {Math.max(1, Math.ceil(filteredRecords.length / pageSize))}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={page * pageSize >= filteredRecords.length}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
