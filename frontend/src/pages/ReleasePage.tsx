import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
  RotateCcw,
  XCircle,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { Card } from "@/components/Card";
import { DataTable, type ColumnDef } from "@/components/DataTable";
import { MonoId } from "@/components/MonoId";
import { StatusBadge, type StatusKind } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api";
import type { ArtifactTableResponse, ClassName } from "@/lib/types";
import { cn } from "@/lib/utils";

const CLASSES: ClassName[] = ["Analysis", "Backdoor", "Shellcode", "Worms"];

interface AttemptLogRow {
  run_id: string;
  slot_id: string;
  candidate_id: string;
  attempt_no: number;
  attack_cat: ClassName;
  risk_score: number;
  decision: "ACCEPTED" | "REGENERATED" | "DROPPED";
  reason: string;
}

interface SlotSummary {
  slot_id: string;
  attack_cat: ClassName;
  finalDecision: "ACCEPTED" | "DROPPED";
  attempts: number;
  risks: number[];
}

interface PerClassTableRow {
  attack_cat: ClassName;
  target: number;
  accepted: number;
  dropped_slots: number;
  regenerated_attempts: number;
  fill_rate: number;
  status: "complete" | "underfilled";
}

async function fetchAllAttemptLogRows(runId: string): Promise<AttemptLogRow[]> {
  const pageSize = 500;
  const first = await api.getRunArtifact<ArtifactTableResponse<AttemptLogRow>>(
    runId,
    "attempt_log.parquet",
    { page: 1, page_size: pageSize }
  );
  const allRows = [...first.rows];
  const totalPages = Math.ceil(first.total / pageSize);

  for (let p = 2; p <= totalPages; p += 1) {
    const next = await api.getRunArtifact<ArtifactTableResponse<AttemptLogRow>>(
      runId,
      "attempt_log.parquet",
      { page: p, page_size: pageSize }
    );
    allRows.push(...next.rows);
  }
  return allRows;
}

function decisionToBadgeStatus(
  decision: AttemptLogRow["decision"]
): StatusKind {
  if (decision === "ACCEPTED") return "accepted";
  if (decision === "REGENERATED") return "regenerated";
  return "dropped";
}

export function ReleasePage() {
  const { id } = useParams<{ id: string }>();
  const runId = id ?? "";

  const [sliderTau, setSliderTau] = useState<number | null>(null);
  const [debouncedTau, setDebouncedTau] = useState<number | null>(null);

  const [page, setPage] = useState(1);
  const pageSize = 25;
  const [classFilter, setClassFilter] = useState<string>("");
  const [decisionFilter, setDecisionFilter] = useState<string>("");

  const runQuery = useQuery({
    queryKey: ["run", runId],
    queryFn: () => api.getRun(runId),
    enabled: Boolean(runId),
  });

  const savedTau = runQuery.data?.config.tau ?? null;

  useEffect(() => {
    if (savedTau !== null && sliderTau === null) {
      setSliderTau(savedTau);
      setDebouncedTau(savedTau);
    }
  }, [savedTau, sliderTau]);

  // Debounce tau slider by 250ms
  useEffect(() => {
    if (sliderTau === null) return;
    const timer = window.setTimeout(() => {
      setDebouncedTau(sliderTau);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [sliderTau]);

  // Saved run slots (also acts as stage-completion gate via 409)
  const allAttemptsQuery = useQuery({
    queryKey: ["attempt-log-all", runId],
    queryFn: () => fetchAllAttemptLogRows(runId),
    enabled: Boolean(runId),
    retry: false,
    refetchInterval: (query) => {
      const err = query.state.error;
      if (err instanceof ApiError && err.status === 409) return 1500;
      return false;
    },
  });

  const stageReady = !allAttemptsQuery.isError && Boolean(allAttemptsQuery.data);

  // What-if query (keepPreviousData prevents any flicker while dragging slider)
  const whatIfQuery = useQuery({
    queryKey: ["whatif", runId, debouncedTau],
    queryFn: () => api.getWhatIf(runId, debouncedTau!),
    enabled: Boolean(runId) && stageReady && debouncedTau !== null,
    placeholderData: keepPreviousData,
  });

  // Paginated attempt_log table query
  const attemptTableQuery = useQuery({
    queryKey: [
      "attempt-log-page",
      runId,
      page,
      pageSize,
      classFilter,
      decisionFilter,
    ],
    queryFn: () =>
      api.getRunArtifact<ArtifactTableResponse<AttemptLogRow>>(
        runId,
        "attempt_log.parquet",
        {
          page,
          page_size: pageSize,
          attack_cat: classFilter || undefined,
          decision: decisionFilter || undefined,
        }
      ),
    enabled: Boolean(runId) && stageReady,
    placeholderData: keepPreviousData,
  });

  // Group saved attempt_log rows into per-class slot grids
  const slotsByClass = useMemo(() => {
    const grouped: Record<ClassName, SlotSummary[]> = {
      Analysis: [],
      Backdoor: [],
      Shellcode: [],
      Worms: [],
    };
    const rows = allAttemptsQuery.data;
    if (!rows) return grouped;

    const bySlot = new Map<string, SlotSummary>();
    for (const row of rows) {
      const existing = bySlot.get(row.slot_id);
      if (!existing) {
        const entry: SlotSummary = {
          slot_id: row.slot_id,
          attack_cat: row.attack_cat,
          finalDecision: row.decision === "ACCEPTED" ? "ACCEPTED" : "DROPPED",
          attempts: 1,
          risks: [row.risk_score],
        };
        bySlot.set(row.slot_id, entry);
      } else {
        existing.attempts += 1;
        existing.risks.push(row.risk_score);
        if (row.decision === "ACCEPTED" || row.decision === "DROPPED") {
          existing.finalDecision = row.decision;
        }
      }
    }

    for (const slot of bySlot.values()) {
      if (grouped[slot.attack_cat]) {
        grouped[slot.attack_cat].push(slot);
      }
    }
    return grouped;
  }, [allAttemptsQuery.data]);

  const activeSummary =
    whatIfQuery.data?.summary ?? runQuery.data?.manifest.summary;

  const isWhatIfModified =
    savedTau !== null &&
    sliderTau !== null &&
    Math.abs(sliderTau - savedTau) > 1e-6;

  const histogramData = useMemo(() => {
    const bins = whatIfQuery.data?.risk_histogram ?? [];
    return bins.map((b) => ({
      ...b,
      bin_mid: Number(((b.bin_start + b.bin_end) / 2).toFixed(4)),
      bin_label: `${b.bin_start.toFixed(2)}–${b.bin_end.toFixed(2)}`,
    }));
  }, [whatIfQuery.data]);

  const perClassRows: PerClassTableRow[] = useMemo(() => {
    if (!activeSummary) return [];
    return CLASSES.map((cls) => ({
      attack_cat: cls,
      target: activeSummary.per_class[cls].target,
      accepted: activeSummary.per_class[cls].accepted,
      dropped_slots: activeSummary.per_class[cls].dropped_slots,
      regenerated_attempts: activeSummary.per_class[cls].regenerated_attempts,
      fill_rate: activeSummary.per_class[cls].fill_rate,
      status: activeSummary.per_class[cls].status,
    }));
  }, [activeSummary]);

  const perClassColumns: ColumnDef<PerClassTableRow>[] = useMemo(
    () => [
      {
        key: "attack_cat",
        header: "Class",
        render: (row) => (
          <span
            className={cn(
              "font-medium",
              row.status === "underfilled" && "text-status-warning"
            )}
          >
            {row.attack_cat}
          </span>
        ),
      },
      {
        key: "target",
        header: "Target",
        numeric: true,
        render: (row) => row.target.toLocaleString(),
      },
      {
        key: "accepted",
        header: "Accepted",
        numeric: true,
        render: (row) => row.accepted.toLocaleString(),
      },
      {
        key: "dropped_slots",
        header: "Dropped",
        numeric: true,
        render: (row) => row.dropped_slots.toLocaleString(),
      },
      {
        key: "regenerated_attempts",
        header: "Regenerated",
        numeric: true,
        render: (row) => row.regenerated_attempts.toLocaleString(),
      },
      {
        key: "fill_rate",
        header: "Fill rate",
        numeric: true,
        render: (row) => `${(row.fill_rate * 100).toFixed(1)}%`,
      },
      {
        key: "status",
        header: "Status",
        render: (row) => (
          <StatusBadge
            status={row.status === "complete" ? "complete" : "underfilled"}
          />
        ),
      },
    ],
    []
  );

  const attemptColumns: ColumnDef<AttemptLogRow>[] = useMemo(
    () => [
      {
        key: "slot_id",
        header: "slot_id",
        render: (row) => <MonoId value={row.slot_id} />,
      },
      {
        key: "candidate_id",
        header: "candidate_id",
        render: (row) => <MonoId value={row.candidate_id} />,
      },
      {
        key: "attempt_no",
        header: "attempt_no",
        numeric: true,
      },
      {
        key: "attack_cat",
        header: "Class",
      },
      {
        key: "risk_score",
        header: "Risk score",
        numeric: true,
        render: (row) => row.risk_score.toFixed(4),
      },
      {
        key: "decision",
        header: "Decision",
        render: (row) => (
          <StatusBadge
            status={decisionToBadgeStatus(row.decision)}
            label={row.decision}
          />
        ),
      },
      {
        key: "reason",
        header: "Reason",
        render: (row) => (
          <span className="font-mono text-xs text-muted-foreground">
            {row.reason}
          </span>
        ),
      },
    ],
    []
  );

  if (runQuery.isLoading || allAttemptsQuery.isLoading) {
    return (
      <div className="flex items-center gap-2 py-12 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        <span>Loading release data...</span>
      </div>
    );
  }

  if (allAttemptsQuery.isError) {
    const err = allAttemptsQuery.error;
    if (err instanceof ApiError && err.status === 409) {
      return (
        <div className="space-y-4">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              Generate, score, release
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Slot-level acceptance, regeneration, drops, and what-if tau
              exploration.
            </p>
          </div>
          <Card title="Not ready yet">
            <div className="flex items-start gap-3">
              <Clock
                className="mt-0.5 h-5 w-5 shrink-0 text-status-info"
                aria-hidden="true"
              />
              <div className="space-y-2 text-sm">
                <p className="font-medium text-foreground">
                  The generate-score-decide loop has not completed yet.
                </p>
                <p className="text-muted-foreground">{err.message}</p>
                <p className="text-xs text-muted-foreground">
                  Checking automatically every 1.5 seconds, or return to the{" "}
                  <Link
                    to={`/runs/${runId}`}
                    className="font-medium text-primary underline underline-offset-2"
                  >
                    Pipeline timeline
                  </Link>
                  .
                </p>
              </div>
            </div>
          </Card>
        </div>
      );
    }

    return (
      <Card title="Unable to load release data">
        <div className="flex items-center gap-2 text-sm text-status-danger">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {err instanceof Error ? err.message : "Failed to load release."}
          </span>
        </div>
      </Card>
    );
  }

  if (!activeSummary || savedTau === null || sliderTau === null) {
    return null;
  }

  const underfilledClasses = CLASSES.filter(
    (cls) => activeSummary.per_class[cls].status === "underfilled"
  );
  const totalAttempts = attemptTableQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalAttempts / pageSize));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            Generate, score, release
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Per-slot candidate filtering (M2–M4) and interactive tau what-if
            recalculation.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {isWhatIfModified && (
            <StatusBadge status="info" label="Recalculated, not saved" />
          )}
          <StatusBadge
            status={
              activeSummary.status === "complete" ? "complete" : "underfilled"
            }
          />
        </div>
      </div>

      {/* Underfilled warning banner */}
      {activeSummary.status === "underfilled" && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-md border border-status-warning/30 bg-status-warning-bg px-4 py-3 text-sm text-status-warning"
        >
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <div>
            <p className="font-medium">
              Release is underfilled ({activeSummary.accepted.toLocaleString()}{" "}
              of {activeSummary.target.toLocaleString()} target slots filled).
            </p>
            <p className="mt-0.5 text-xs">
              Underfilled classes: {underfilledClasses.join(", ")}.{" "}
              {activeSummary.dropped_slots.toLocaleString()} slots reached{" "}
              <code className="font-mono">
                max_attempts={activeSummary.max_attempts}
              </code>{" "}
              without a candidate below{" "}
              <code className="font-mono">tau={activeSummary.tau.toFixed(2)}</code>.
            </p>
          </div>
        </div>
      )}

      {/* Top summary cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Card title="Target N'">
          <p className="text-2xl font-semibold tabular-nums text-foreground">
            {activeSummary.target.toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Requested slots</p>
        </Card>

        <Card title="Accepted">
          <p className="text-2xl font-semibold tabular-nums text-status-success">
            {activeSummary.accepted.toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-muted-foreground tabular-nums">
            Fill rate {(activeSummary.fill_rate * 100).toFixed(1)}%
          </p>
        </Card>

        <Card title="Dropped slots">
          <p className="text-2xl font-semibold tabular-nums text-status-danger">
            {activeSummary.dropped_slots.toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Exceeded max_attempts
          </p>
        </Card>

        <Card title="Regenerated attempts">
          <p className="text-2xl font-semibold tabular-nums text-status-warning">
            {activeSummary.regenerated_attempts.toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-muted-foreground tabular-nums">
            Total candidates: {activeSummary.total_candidates.toLocaleString()}
          </p>
        </Card>

        <Card title="Release status">
          <div className="pt-1">
            <StatusBadge
              status={
                activeSummary.status === "complete" ? "complete" : "underfilled"
              }
            />
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            {isWhatIfModified ? "What-if preview" : "Saved run state"}
          </p>
        </Card>
      </div>

      {/* What-if tau slider + Risk histogram */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card
          className="lg:col-span-5"
          title="What-if tau explorer"
          description="Adjust tau to recalculate release counts via GET /runs/{id}/whatif."
          action={
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!isWhatIfModified}
              onClick={() => {
                setSliderTau(savedTau);
                setDebouncedTau(savedTau);
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset to run value</span>
            </Button>
          }
        >
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 rounded-md border border-border bg-muted/40 p-3 text-sm">
              <div>
                <span className="block text-xs text-muted-foreground">
                  Saved run tau
                </span>
                <span className="mt-0.5 inline-block font-mono text-base font-semibold tabular-nums text-foreground">
                  {savedTau.toFixed(2)}
                </span>
              </div>
              <div>
                <span className="block text-xs text-muted-foreground">
                  What-if tau
                </span>
                <span className="mt-0.5 inline-block font-mono text-base font-semibold tabular-nums text-primary">
                  {sliderTau.toFixed(2)}
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <input
                type="range"
                aria-label="What-if tau threshold"
                min={0}
                max={1}
                step={0.01}
                value={sliderTau}
                onChange={(e) => setSliderTau(Number.parseFloat(e.target.value))}
                className="w-full accent-primary"
              />
              <div className="flex justify-between font-mono text-xs text-muted-foreground tabular-nums">
                <span>0.00</span>
                <span>0.25</span>
                <span>0.50</span>
                <span>0.75</span>
                <span>1.00</span>
              </div>
            </div>

            <p className="text-xs text-muted-foreground">
              What-if results are recalculated and not saved.
            </p>
          </div>
        </Card>

        <Card
          className="lg:col-span-7"
          title="Risk score histogram"
          description="20-bin distribution of candidate vs released risk scores with threshold line at tau."
          action={
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-slate-400/60" />
                Candidates
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-primary" />
                Released
              </span>
            </div>
          }
        >
          <div
            className="h-64 w-full"
            role="img"
            aria-label={`Risk score histogram with threshold tau at ${activeSummary.tau.toFixed(2)}`}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={histogramData}
                margin={{ top: 14, right: 16, left: 0, bottom: 4 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="hsl(var(--border))"
                />
                <XAxis
                  dataKey="bin_mid"
                  type="number"
                  domain={[0, 1]}
                  tickCount={6}
                  tickFormatter={(v: number) => v.toFixed(1)}
                  tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }}
                  axisLine={{ stroke: "hsl(var(--border))" }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  labelFormatter={(_, payload) => {
                    const bin = payload?.[0]?.payload as
                      | { bin_label?: string }
                      | undefined;
                    return bin?.bin_label
                      ? `Risk bin: ${bin.bin_label}`
                      : "Risk bin";
                  }}
                  contentStyle={{
                    backgroundColor: "hsl(var(--card))",
                    borderColor: "hsl(var(--border))",
                    borderRadius: "0.375rem",
                    fontSize: "12px",
                  }}
                />
                <Bar
                  dataKey="candidate_count"
                  name="Candidates"
                  fill="#94a3b8"
                  fillOpacity={0.45}
                  barSize={14}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="released_count"
                  name="Released"
                  fill="hsl(var(--primary))"
                  barSize={14}
                  isAnimationActive={false}
                />
                <ReferenceLine
                  x={activeSummary.tau}
                  stroke="hsl(var(--status-danger))"
                  strokeWidth={2}
                  strokeDasharray="4 4"
                  label={{
                    value: `tau=${activeSummary.tau.toFixed(2)}`,
                    position: "top",
                    fill: "hsl(var(--status-danger))",
                    fontSize: 11,
                  }}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Per-class fill rate table */}
      <Card
        title="Per-class release summary"
        description={
          isWhatIfModified
            ? `Recalculated for tau=${activeSummary.tau.toFixed(2)} (not saved).`
            : `Saved run results at tau=${savedTau.toFixed(2)}.`
        }
      >
        <DataTable
          columns={perClassColumns}
          rows={perClassRows}
          rowKey={(r) => r.attack_cat}
        />
      </Card>

      {/* Slot grid per class (saved run only) */}
      <Card
        title="Slot grid per class (saved run)"
        description={`Each square is one slot from the saved run (tau=${savedTau.toFixed(2)}). Hover a slot to inspect its attempts.`}
        action={
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <CheckCircle2
                className="h-3.5 w-3.5 text-status-success"
                aria-hidden="true"
              />
              <span>Accepted</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <XCircle
                className="h-3.5 w-3.5 text-status-danger"
                aria-hidden="true"
              />
              <span>Dropped</span>
            </span>
          </div>
        }
      >
        <div className="space-y-5">
          {CLASSES.map((cls) => {
            const slots = slotsByClass[cls];
            const accepted = slots.filter(
              (s) => s.finalDecision === "ACCEPTED"
            ).length;
            const dropped = slots.length - accepted;
            return (
              <div key={cls} className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-foreground">{cls}</span>
                  <span className="text-muted-foreground tabular-nums">
                    {accepted} accepted · {dropped} dropped · {slots.length}{" "}
                    slots
                  </span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {slots.map((slot) => {
                    const acceptedSlot = slot.finalDecision === "ACCEPTED";
                    const tooltip = `${slot.slot_id} · ${slot.finalDecision} · ${slot.attempts} attempt${slot.attempts === 1 ? "" : "s"} (risks: ${slot.risks.map((r) => r.toFixed(3)).join(", ")})`;
                    return (
                      <span
                        key={slot.slot_id}
                        title={tooltip}
                        className={cn(
                          "h-2.5 w-2.5 rounded-[2px]",
                          acceptedSlot
                            ? "bg-primary/85"
                            : "bg-status-danger/85 ring-1 ring-status-danger"
                        )}
                      />
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Paginated attempt_log table with class & decision filters */}
      <Card
        title="attempt_log.parquet"
        description="Every generate-score-decide attempt from the saved run."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by class"
              value={classFilter}
              onChange={(e) => {
                setClassFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-md border border-input bg-background px-2.5 py-1 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="">All classes</option>
              {CLASSES.map((cls) => (
                <option key={cls} value={cls}>
                  {cls}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by decision"
              value={decisionFilter}
              onChange={(e) => {
                setDecisionFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-md border border-input bg-background px-2.5 py-1 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="">All decisions</option>
              <option value="ACCEPTED">ACCEPTED</option>
              <option value="REGENERATED">REGENERATED</option>
              <option value="DROPPED">DROPPED</option>
            </select>
          </div>
        }
      >
        <div className="space-y-4">
          <DataTable
            columns={attemptColumns}
            rows={attemptTableQuery.data?.rows ?? []}
            rowKey={(r) => `${r.slot_id}-${r.attempt_no}`}
            emptyMessage="No attempt log rows match the selected filters."
          />

          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
            <span className="tabular-nums">
              Showing page {page} of {totalPages} ({totalAttempts.toLocaleString()}{" "}
              matching rows)
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Previous</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                <span>Next</span>
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}
