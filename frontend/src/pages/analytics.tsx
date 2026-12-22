import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Alert } from "@/components/ui/alert";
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
import { billingApi } from "@/lib/api/endpoints";
import type { ProviderType } from "@/lib/api/types";
import { formatNumber, formatUsdEstimate } from "@/lib/utils";

type TimeRange = "24h" | "7d" | "30d" | "custom";

const COLORS = ["#627777", "#71866C", "#B68B52", "#354B4B"];

export function UsageAnalyticsPage() {
  const [range, setRange] = useState<TimeRange>("7d");
  const [providerFilter, setProviderFilter] = useState<string>("ALL");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");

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

  const filteredRecords = useMemo(() => {
    const records = usageQuery.data?.records ?? [];
    const now = Date.now();

    return records.filter((r) => {
      const ts = new Date(r.createdAt).getTime();
      if (range === "24h") return now - ts <= 24 * 60 * 60 * 1000;
      if (range === "7d") return now - ts <= 7 * 24 * 60 * 60 * 1000;
      if (range === "30d") return now - ts <= 30 * 24 * 60 * 60 * 1000;
      if (range === "custom") {
        if (customStart && ts < new Date(customStart).getTime()) return false;
        if (customEnd) {
          const endMs = new Date(customEnd).getTime() + 24 * 60 * 60 * 1000;
          if (ts > endMs) return false;
        }
      }
      return true;
    });
  }, [usageQuery.data?.records, range, customStart, customEnd]);

  const metrics = useMemo(() => {
    let inputTokens = 0;
    let outputTokens = 0;
    let cachedTokens = 0;
    let success = 0;
    let estCost = 0;
    let byok = 0;
    let managed = 0;

    const providerMap = new Map<string, number>();
    const modelMap = new Map<string, number>();
    const latencyBucketMap = new Map<
      string,
      { label: string; totalLatency: number; count: number; tokens: number }
    >();

    for (const r of [...filteredRecords].reverse()) {
      inputTokens += r.inputTokens;
      outputTokens += r.outputTokens;
      cachedTokens += r.cachedInputTokens ?? 0;
      if (r.status === "SUCCESS") success += 1;
      estCost += Number(r.estimatedCost || 0);
      if (r.executionMode === "BYOK") byok += 1;
      else managed += 1;

      providerMap.set(r.provider, (providerMap.get(r.provider) ?? 0) + 1);
      modelMap.set(r.model, (modelMap.get(r.model) ?? 0) + 1);

      const label = new Date(r.createdAt).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      });
      const bucket = latencyBucketMap.get(label) ?? {
        label,
        totalLatency: 0,
        count: 0,
        tokens: 0,
      };
      bucket.totalLatency += r.latencyMs;
      bucket.count += 1;
      bucket.tokens += r.totalTokens;
      latencyBucketMap.set(label, bucket);
    }

    const total = filteredRecords.length;
    const successRate = total > 0 ? Math.round((success / total) * 100) : 0;

    return {
      total,
      inputTokens,
      outputTokens,
      cachedTokens,
      successRate,
      estCost,
      modeData: [
        { name: "MANAGED", value: managed, color: "#627777" },
        { name: "BYOK", value: byok, color: "#71866C" },
      ].filter((d) => d.value > 0),
      providerData: Array.from(providerMap.entries()).map(([name, count]) => ({
        name,
        count,
      })),
      modelData: Array.from(modelMap.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([model, count]) => ({ model, count })),
      trendData: Array.from(latencyBucketMap.values()).map((b) => ({
        date: b.label,
        avgLatencyMs: Math.round(b.totalLatency / b.count),
        tokens: b.tokens,
        requests: b.count,
      })),
    };
  }, [filteredRecords]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold">Usage &amp; Analytics</h2>
          <p className="text-xs text-muted-foreground">
            Token consumption, provider distribution, latency trends, and
            internal cost estimates.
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
              <option value="custom">Custom range</option>
            </Select>
          </div>

          {range === "custom" && (
            <>
              <div className="space-y-1">
                <Label htmlFor="custom-start">From</Label>
                <Input
                  id="custom-start"
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="w-36"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="custom-end">To</Label>
                <Input
                  id="custom-end"
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="w-36"
                />
              </div>
            </>
          )}

          <div className="space-y-1">
            <Label htmlFor="prov-filter">Provider</Label>
            <Select
              id="prov-filter"
              value={providerFilter}
              onChange={(e) => setProviderFilter(e.target.value)}
              className="w-36"
            >
              <option value="ALL">All Providers</option>
              <option value="GROQ">Groq</option>
              <option value="OPENAI">OpenAI</option>
              <option value="GEMINI">Gemini</option>
              <option value="ANTHROPIC">Anthropic</option>
            </Select>
          </div>
        </div>
      </div>

      {usageQuery.error && (
        <Alert variant="destructive">Failed to fetch analytics records.</Alert>
      )}

      {/* Summary KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs text-muted-foreground">
              Requests
            </CardTitle>
          </CardHeader>
          <CardContent>
            {usageQuery.isLoading ? (
              <Skeleton className="h-6 w-16" />
            ) : (
              <div className="text-xl font-semibold">
                {formatNumber(metrics.total)}
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs text-muted-foreground">
              Input Tokens
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-xl font-semibold">
              {formatNumber(metrics.inputTokens)}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs text-muted-foreground">
              Output Tokens
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-xl font-semibold">
              {formatNumber(metrics.outputTokens)}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs text-muted-foreground">
              Cached Tokens / Rate
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-xl font-semibold">
              {formatNumber(metrics.cachedTokens)}
            </div>
            <p className="text-xs text-muted-foreground">
              {metrics.successRate}% success rate
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs text-muted-foreground">
              Est. Provider Cost
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-xl font-semibold">
              {formatUsdEstimate(metrics.estCost)}
            </div>
            <p className="text-xs text-muted-foreground">
              Analytics estimate ($0 billed)
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Charts */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Latency Trends (ms)</CardTitle>
            <CardDescription>Average end-to-end latency per day</CardDescription>
          </CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={metrics.trendData}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Line
                  type="monotone"
                  dataKey="avgLatencyMs"
                  name="Avg Latency (ms)"
                  stroke="#627777"
                  strokeWidth={2}
                />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>BYOK vs Managed Distribution</CardTitle>
            <CardDescription>Execution credential mode split</CardDescription>
          </CardHeader>
          <CardContent className="h-64">
            {metrics.modeData.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                No execution data in selected range
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={metrics.modeData}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={45}
                    outerRadius={75}
                    paddingAngle={2}
                  >
                    {metrics.modeData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Provider Usage</CardTitle>
            <CardDescription>Requests per provider</CardDescription>
          </CardHeader>
          <CardContent className="h-64">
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
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metrics.modelData} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                <YAxis
                  dataKey="model"
                  type="category"
                  width={130}
                  tick={{ fontSize: 10 }}
                />
                <Tooltip />
                <Bar dataKey="count" name="Requests" fill="#627777" radius={[0, 3, 3, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
