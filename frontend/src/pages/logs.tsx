import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useMemo, useState } from "react";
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
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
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
import type { ProviderType, UsageRecordDto } from "@/lib/api/types";
import { formatDateTime, formatUsdEstimate } from "@/lib/utils";

const PAGE_SIZE = 15;

export function RequestLogsPage() {
  const [search, setSearch] = useState("");
  const [providerFilter, setProviderFilter] = useState("ALL");
  const [modeFilter, setModeFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [page, setPage] = useState(1);
  const [selectedLog, setSelectedLog] = useState<UsageRecordDto | null>(null);

  const logsQuery = useQuery({
    queryKey: [
      "billing",
      "usage",
      "logs",
      providerFilter === "ALL" ? undefined : providerFilter,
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

  const filtered = useMemo(() => {
    const records = logsQuery.data?.records ?? [];
    const q = search.trim().toLowerCase();

    return records.filter((r) => {
      if (modeFilter !== "ALL" && r.executionMode !== modeFilter) return false;
      if (statusFilter !== "ALL" && r.status !== statusFilter) return false;
      if (
        q &&
        !r.requestId.toLowerCase().includes(q) &&
        !r.model.toLowerCase().includes(q) &&
        !r.provider.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [logsQuery.data?.records, search, modeFilter, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageItems = filtered.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  );

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold">Request Logs</h2>
        <p className="text-xs text-muted-foreground">
          Sanitized gateway execution metadata. Raw prompts, completions, and
          credentials are never stored or displayed.
        </p>
      </div>

      {logsQuery.error && (
        <Alert variant="destructive">Failed to load request logs.</Alert>
      )}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>Execution History</CardTitle>
              <CardDescription>
                Click any row to inspect routing, fallback, and error details.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search request ID or model..."
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  className="w-56 pl-8"
                />
              </div>
              <Select
                value={providerFilter}
                onChange={(e) => {
                  setProviderFilter(e.target.value);
                  setPage(1);
                }}
                className="w-32"
              >
                <option value="ALL">All Providers</option>
                <option value="GROQ">Groq</option>
                <option value="OPENAI">OpenAI</option>
                <option value="GEMINI">Gemini</option>
                <option value="ANTHROPIC">Anthropic</option>
              </Select>
              <Select
                value={modeFilter}
                onChange={(e) => {
                  setModeFilter(e.target.value);
                  setPage(1);
                }}
                className="w-28"
              >
                <option value="ALL">All Modes</option>
                <option value="MANAGED">MANAGED</option>
                <option value="BYOK">BYOK</option>
              </Select>
              <Select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                className="w-28"
              >
                <option value="ALL">All Status</option>
                <option value="SUCCESS">SUCCESS</option>
                <option value="FAILED">FAILED</option>
              </Select>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {logsQuery.isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : pageItems.length === 0 ? (
            <div className="py-10 text-center text-xs text-muted-foreground">
              No matching request logs found.
            </div>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Request ID</TableHead>
                    <TableHead>Timestamp</TableHead>
                    <TableHead>Provider</TableHead>
                    <TableHead>Model</TableHead>
                    <TableHead>Mode</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Latency</TableHead>
                    <TableHead>Tokens</TableHead>
                    <TableHead>Fallback</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pageItems.map((r) => (
                    <TableRow
                      key={r.id}
                      onClick={() => setSelectedLog(r)}
                      className="cursor-pointer"
                    >
                      <TableCell className="font-mono text-xs">
                        {r.requestId.slice(0, 8)}...
                      </TableCell>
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
                      <TableCell className="text-xs">{r.latencyMs}ms</TableCell>
                      <TableCell className="text-xs">
                        {r.totalTokens}
                      </TableCell>
                      <TableCell>
                        {r.fallbackUsed ? (
                          <Badge variant="warning">
                            Yes ({r.attemptCount})
                          </Badge>
                        ) : (
                          <span className="text-xs text-muted-foreground">No</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>

              <div className="mt-4 flex items-center justify-between text-xs text-muted-foreground">
                <span>
                  Showing {(currentPage - 1) * PAGE_SIZE + 1}–
                  {Math.min(currentPage * PAGE_SIZE, filtered.length)} of{" "}
                  {filtered.length}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={currentPage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    Prev
                  </Button>
                  <span>
                    Page {currentPage} of {totalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={currentPage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Next
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Detail Modal */}
      <Dialog
        open={Boolean(selectedLog)}
        onClose={() => setSelectedLog(null)}
        title="Request Execution Details"
        description={selectedLog ? `Request ID: ${selectedLog.requestId}` : undefined}
      >
        {selectedLog && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3 rounded-md border border-border bg-muted/20 p-3">
              <div>
                <span className="text-muted-foreground">Provider &amp; Model</span>
                <div className="mt-0.5 font-medium">
                  {selectedLog.provider} · {selectedLog.model}
                </div>
              </div>
              <div>
                <span className="text-muted-foreground">Execution Mode</span>
                <div className="mt-0.5 font-medium">
                  {selectedLog.executionMode}
                </div>
              </div>
              <div>
                <span className="text-muted-foreground">Routing Strategy</span>
                <div className="mt-0.5 font-medium">
                  {selectedLog.routingStrategy}
                </div>
              </div>
              <div>
                <span className="text-muted-foreground">Latency</span>
                <div className="mt-0.5 font-medium">{selectedLog.latencyMs}ms</div>
              </div>
              <div>
                <span className="text-muted-foreground">Tokens (In / Out / Cached)</span>
                <div className="mt-0.5 font-medium">
                  {selectedLog.inputTokens} / {selectedLog.outputTokens} /{" "}
                  {selectedLog.cachedInputTokens}
                </div>
              </div>
              <div>
                <span className="text-muted-foreground">Attempts / Fallback</span>
                <div className="mt-0.5 font-medium">
                  {selectedLog.attemptCount} attempt(s) ·{" "}
                  {selectedLog.fallbackUsed ? "Fallback used" : "Primary"}
                </div>
              </div>
              <div>
                <span className="text-muted-foreground">Cache Hit</span>
                <div className="mt-0.5 font-medium">
                  {selectedLog.cacheHit ? "Yes" : "No"}
                </div>
              </div>
              <div>
                <span className="text-muted-foreground">
                  Est. Provider Cost / Billing
                </span>
                <div className="mt-0.5 font-medium">
                  {formatUsdEstimate(selectedLog.estimatedCost)} (
                  {selectedLog.billingStatus})
                </div>
              </div>
            </div>

            {selectedLog.errorCode && (
              <Alert variant="destructive">
                Error Code: <code className="font-mono">{selectedLog.errorCode}</code>
              </Alert>
            )}

            <div className="flex justify-end">
              <Button variant="outline" onClick={() => setSelectedLog(null)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
