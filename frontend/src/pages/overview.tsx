import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  CheckCircle2,
  Coins,
  Cpu,
  XCircle,
} from "lucide-react";
import { Link } from "react-router-dom";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { billingApi, healthApi, providersApi } from "@/lib/api/endpoints";
import { formatDateTime, formatNumber, formatUsdEstimate } from "@/lib/utils";

const CHART_COLORS = ["#627777", "#71866C", "#B68B52", "#354B4B"];

export function OverviewPage() {
  const summaryQuery = useQuery({
    queryKey: ["billing", "summary"],
    queryFn: billingApi.getSummary,
  });

  const usageQuery = useQuery({
    queryKey: ["billing", "usage", { limit: 100 }],
    queryFn: () => billingApi.getUsage({ limit: 100 }),
  });

  const plansQuery = useQuery({
    queryKey: ["billing", "plans"],
    queryFn: billingApi.getPlans,
  });

  const providersQuery = useQuery({
    queryKey: ["providers"],
    queryFn: providersApi.list,
  });

  const healthQuery = useQuery({
    queryKey: ["health"],
    queryFn: healthApi.check,
  });

  const summary = summaryQuery.data?.summary;
  const records = usageQuery.data?.records ?? [];
  const activePlan = plansQuery.data?.plans?.[0];
  const providers = providersQuery.data?.providers ?? [];
  const health = healthQuery.data;

  // Group records by day for time-series charts
  const dailyMap = new Map<
    string,
    { date: string; requests: number; inputTokens: number; outputTokens: number }
  >();
  for (const r of [...records].reverse()) {
    const day = new Date(r.createdAt).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    });
    const entry = dailyMap.get(day) ?? {
      date: day,
      requests: 0,
      inputTokens: 0,
      outputTokens: 0,
    };
    entry.requests += 1;
    entry.inputTokens += r.inputTokens;
    entry.outputTokens += r.outputTokens;
    dailyMap.set(day, entry);
  }
  const timeSeriesData = Array.from(dailyMap.values());

  // Provider distribution
  const providerCounts = new Map<string, number>();
  const modelCounts = new Map<string, number>();
  for (const r of records) {
    providerCounts.set(r.provider, (providerCounts.get(r.provider) ?? 0) + 1);
    modelCounts.set(r.model, (modelCounts.get(r.model) ?? 0) + 1);
  }
  const providerData = Array.from(providerCounts.entries()).map(
    ([name, count]) => ({ name, count })
  );
  const modelData = Array.from(modelCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([model, count]) => ({ model, count }));

  const successFailureData = [
    { name: "Success", value: summary?.successfulRequests ?? 0, color: "#71866C" },
    { name: "Failed", value: summary?.failedRequests ?? 0, color: "#B66D63" },
  ].filter((d) => d.value > 0);

  const isLoading = summaryQuery.isLoading || usageQuery.isLoading;

  return (
    <div className="space-y-6">
      {(summaryQuery.error || usageQuery.error) && (
        <Alert variant="destructive">
          Unable to load usage statistics from the backend.
        </Alert>
      )}

      {/* KPI Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Total API Requests
            </CardTitle>
            <Activity className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-7 w-20" />
            ) : (
              <>
                <div className="text-2xl font-semibold">
                  {formatNumber(summary?.totalRequests ?? 0)}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {formatNumber(summary?.cacheHits ?? 0)} cache hits
                </p>
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Success / Failure
            </CardTitle>
            <CheckCircle2 className="h-4 w-4 text-success" />
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-7 w-28" />
            ) : (
              <>
                <div className="flex items-baseline gap-2 text-2xl font-semibold">
                  <span className="text-success">
                    {formatNumber(summary?.successfulRequests ?? 0)}
                  </span>
                  <span className="text-sm text-muted-foreground">/</span>
                  <span className="text-destructive">
                    {formatNumber(summary?.failedRequests ?? 0)}
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {summary && summary.totalRequests > 0
                    ? `${Math.round(
                        (summary.successfulRequests / summary.totalRequests) * 100
                      )}% success rate`
                    : "No requests yet"}
                </p>
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Total Tokens Consumed
            </CardTitle>
            <Cpu className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-7 w-24" />
            ) : (
              <>
                <div className="text-2xl font-semibold">
                  {formatNumber(summary?.totalTokens ?? 0)}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {formatNumber(summary?.totalInputTokens ?? 0)} in /{" "}
                  {formatNumber(summary?.totalOutputTokens ?? 0)} out
                </p>
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Est. Provider Cost
            </CardTitle>
            <Coins className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-7 w-24" />
            ) : (
              <>
                <div className="text-2xl font-semibold">
                  {formatUsdEstimate(summary?.totalEstimatedCost ?? "0")}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Internal estimate · Free Beta ($0 user charge)
                </p>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Charts Grid */}
      {records.length === 0 && !isLoading ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <Activity className="h-8 w-8 text-muted-foreground" />
            <h3 className="mt-3 text-sm font-semibold">No gateway usage yet</h3>
            <p className="mt-1 max-w-md text-xs text-muted-foreground">
              Create an API key and send your first completion request in the
              Playground to populate live analytics and charts.
            </p>
            <div className="mt-4 flex gap-2">
              <Link to="/api-keys">
                <Button variant="outline" size="sm">
                  Create API Key
                </Button>
              </Link>
              <Link to="/playground">
                <Button size="sm">Open Playground</Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>API Requests Over Time</CardTitle>
              <CardDescription>Daily request volume (recent 100 logs)</CardDescription>
            </CardHeader>
            <CardContent className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={timeSeriesData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Line
                    type="monotone"
                    dataKey="requests"
                    stroke="#627777"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Token Usage Over Time</CardTitle>
              <CardDescription>Input vs Output tokens</CardDescription>
            </CardHeader>
            <CardContent className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={timeSeriesData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="inputTokens" name="Input" fill="#627777" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="outputTokens" name="Output" fill="#B68B52" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Provider Distribution</CardTitle>
              <CardDescription>Requests routed per LLM provider</CardDescription>
            </CardHeader>
            <CardContent className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={providerData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="count" name="Requests" radius={[3, 3, 0, 0]}>
                    {providerData.map((entry, idx) => (
                      <Cell
                        key={entry.name}
                        fill={CHART_COLORS[idx % CHART_COLORS.length]}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Success vs Failure &amp; Top Models</CardTitle>
              <CardDescription>Execution reliability breakdown</CardDescription>
            </CardHeader>
            <CardContent className="grid h-64 grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="h-full">
                {successFailureData.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={successFailureData}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={40}
                        outerRadius={68}
                        paddingAngle={2}
                      >
                        {successFailureData.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                    </PieChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                    No data
                  </div>
                )}
              </div>
              <div className="space-y-2 overflow-y-auto pr-1">
                <p className="text-xs font-medium text-muted-foreground">
                  Most-used models
                </p>
                {modelData.map((m) => (
                  <div
                    key={m.model}
                    className="flex items-center justify-between rounded border border-border px-2.5 py-1.5 text-xs"
                  >
                    <span className="truncate font-mono">{m.model}</span>
                    <Badge variant="secondary">{m.count}</Badge>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Bottom Grid: Provider Health, Free Beta Plan, Recent Requests */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Provider &amp; Infrastructure Status</CardTitle>
            <CardDescription>Tenant configuration &amp; gateway health</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {health && (
              <div className="mb-3 flex flex-wrap gap-2">
                <Badge variant="success">API: {health.services.api.status}</Badge>
                <Badge
                  variant={
                    health.services.postgres.status === "connected"
                      ? "success"
                      : "warning"
                  }
                >
                  Postgres: {health.services.postgres.status}
                </Badge>
                <Badge
                  variant={
                    health.services.redis.status === "connected"
                      ? "success"
                      : "warning"
                  }
                >
                  Redis: {health.services.redis.status}
                </Badge>
              </div>
            )}
            {providers.map((p) => (
              <div
                key={p.provider}
                className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-xs"
              >
                <div>
                  <span className="font-medium">{p.provider}</span>
                  <span className="ml-2 text-muted-foreground">{p.mode}</span>
                </div>
                <Badge
                  variant={
                    p.status === "ACTIVE"
                      ? "success"
                      : "outline"
                  }
                >
                  {p.status}
                </Badge>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Current Plan</CardTitle>
            <CardDescription>Free Beta workspace configuration</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-sm">
                {activePlan?.name ?? "Free Beta"}
              </span>
              <Badge variant="default">FREE BETA</Badge>
            </div>
            <p className="text-muted-foreground">
              All gateway routing, BYOK credentials, and usage analytics are
              available at $0 during the beta period.
            </p>
            <div className="space-y-1.5 rounded-md border border-border bg-muted/30 p-3">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Rate limit</span>
                <span className="font-medium">
                  {activePlan?.requestsPerMinute ?? 60} req/min
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">User Billing</span>
                <span className="font-medium text-success">$0.00 (Free Beta)</span>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-1">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Recent Requests</CardTitle>
              <CardDescription>Latest gateway executions</CardDescription>
            </div>
            <Link to="/logs" className="text-xs font-medium text-primary hover:underline">
              View all
            </Link>
          </CardHeader>
          <CardContent>
            {records.length === 0 ? (
              <p className="text-xs text-muted-foreground">No requests recorded yet.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Provider</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Latency</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {records.slice(0, 5).map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="text-xs">
                        <div className="font-medium">{r.provider}</div>
                        <div className="max-w-[120px] truncate font-mono text-[11px] text-muted-foreground">
                          {r.model}
                        </div>
                      </TableCell>
                      <TableCell>
                        {r.status === "SUCCESS" ? (
                          <Badge variant="success">OK</Badge>
                        ) : (
                          <Badge variant="destructive">
                            <XCircle className="h-3 w-3" />
                            ERR
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {r.latencyMs}ms
                        <div className="text-[10px]">
                          {formatDateTime(r.createdAt)}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
