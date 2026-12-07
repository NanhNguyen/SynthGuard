import { useEffect, useMemo, useRef } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  Circle,
  FileBarChart,
  FileCode2,
  Loader2,
  Terminal,
} from "lucide-react";

import { Card } from "@/components/Card";
import { MonoId } from "@/components/MonoId";
import { StatusBadge } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import type { ArtifactRegistryItem, StageItem } from "@/lib/types";
import { cn } from "@/lib/utils";

function formatDuration(seconds: number): string {
  if (seconds === 0) return "0.0s";
  return `${seconds.toFixed(1)}s`;
}

function StageNodeIcon({ status }: { status: StageItem["status"] }) {
  if (status === "completed") {
    return (
      <div className="flex h-7 w-7 items-center justify-center rounded-full bg-status-success-bg text-status-success ring-4 ring-card">
        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
      </div>
    );
  }
  if (status === "running") {
    return (
      <div className="flex h-7 w-7 items-center justify-center rounded-full bg-status-info-bg text-status-info ring-4 ring-card">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      </div>
    );
  }
  return (
    <div className="flex h-7 w-7 items-center justify-center rounded-full bg-status-neutral-bg text-status-neutral ring-4 ring-card">
      <Circle className="h-3.5 w-3.5" aria-hidden="true" />
    </div>
  );
}

export function TimelinePage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const logEndRef = useRef<HTMLDivElement | null>(null);

  const runId = id ?? "";

  const runQuery = useQuery({
    queryKey: ["run", runId],
    queryFn: () => api.getRun(runId),
    enabled: Boolean(runId),
  });

  const statusQuery = useQuery({
    queryKey: ["run-status", runId],
    queryFn: () => api.getRunStatus(runId),
    enabled: Boolean(runId),
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data) return 1000;
      return data.overall_status === "completed" ? false : 1000;
    },
  });

  const completedCount = useMemo(
    () =>
      statusQuery.data?.stages.filter((s) => s.status === "completed").length ??
      0,
    [statusQuery.data]
  );

  const artifactsQuery = useQuery({
    queryKey: ["run-artifacts", runId, completedCount],
    queryFn: () => api.getRunArtifacts(runId),
    enabled: Boolean(runId),
  });

  const artifactsByStage = useMemo(() => {
    const map = new Map<string, ArtifactRegistryItem[]>();
    for (const art of artifactsQuery.data?.artifacts ?? []) {
      const list = map.get(art.available_after_stage) ?? [];
      list.push(art);
      map.set(art.available_after_stage, list);
    }
    return map;
  }, [artifactsQuery.data]);

  const logs = statusQuery.data?.logs ?? [];
  const logCount = logs.length;

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [logCount]);

  if (runQuery.isLoading || statusQuery.isLoading) {
    return (
      <div className="flex items-center gap-2 py-12 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        <span>Loading pipeline timeline...</span>
      </div>
    );
  }

  if (runQuery.isError || statusQuery.isError) {
    const errMsg =
      (runQuery.error as Error | null)?.message ??
      (statusQuery.error as Error | null)?.message ??
      "Unable to load run.";
    return (
      <Card title="Run unavailable">
        <div className="flex items-center gap-2 text-sm text-status-danger">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errMsg}</span>
        </div>
        <div className="mt-4">
          <Link
            to="/"
            className="text-sm font-medium text-primary underline underline-offset-2"
          >
            Return to launcher
          </Link>
        </div>
      </Card>
    );
  }

  const manifest = runQuery.data!.manifest;
  const config = runQuery.data!.config;
  const statusData = statusQuery.data!;
  const allCompleted = statusData.overall_status === "completed";
  const progressPct = Math.round(statusData.progress * 100);
  const totalStages = statusData.stages.length;

  return (
    <div className="space-y-6">
      {/* Header + single primary action */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              Pipeline timeline
            </h1>
            <StatusBadge
              status={allCompleted ? "completed" : "running"}
              label={allCompleted ? "All stages completed" : "Running"}
            />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Live stage progression from M0 orchestration through M8 scorecard
            rendering.
          </p>
        </div>

        <Button
          type="button"
          variant="default"
          disabled={!allCompleted}
          title={
            allCompleted
              ? "Open the aggregated scorecard"
              : "Available once all pipeline stages complete"
          }
          onClick={() => navigate(`/runs/${runId}/scorecard`)}
        >
          <FileBarChart className="h-4 w-4" aria-hidden="true" />
          <span>View scorecard</span>
        </Button>
      </div>

      {/* Overall progress bar + Run summary card */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card
          className="lg:col-span-5"
          title="Overall progress"
          description={
            allCompleted
              ? "All scheduled stages have completed."
              : "Polling GET /runs/{id}/status every 1s."
          }
        >
          <div className="space-y-3">
            <div className="flex items-baseline justify-between text-sm">
              <span className="font-medium text-foreground tabular-nums">
                {completedCount} / {totalStages} stages
              </span>
              <span className="font-mono text-sm font-semibold text-primary tabular-nums">
                {progressPct}%
              </span>
            </div>

            <div
              role="progressbar"
              aria-valuenow={progressPct}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-2.5 w-full overflow-hidden rounded-full bg-muted"
            >
              <div
                className="h-full rounded-full bg-primary transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
              <span>Elapsed: {formatDuration(statusData.elapsed_s)}</span>
              <span>
                Schedule: {formatDuration(statusData.total_duration_s)} (speed{" "}
                {config.demo_speed === 0 ? "instant" : `${config.demo_speed}x`})
              </span>
            </div>
          </div>
        </Card>

        <Card
          className="lg:col-span-7"
          title="Run summary"
          description="Immutable configuration recorded in manifest.json."
        >
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs text-muted-foreground">Run ID</dt>
              <dd className="mt-0.5">
                <MonoId value={manifest.run_id} />
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Generator</dt>
              <dd className="mt-0.5 font-medium text-foreground">
                {config.generator}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">tau</dt>
              <dd className="mt-0.5 font-mono text-sm tabular-nums text-foreground">
                {config.tau.toFixed(2)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Seed</dt>
              <dd className="mt-0.5">
                <MonoId value={String(config.seed)} />
              </dd>
            </div>
            <div className="col-span-2">
              <dt className="text-xs text-muted-foreground">Config hash</dt>
              <dd className="mt-0.5">
                <MonoId value={manifest.config_hash} truncate />
              </dd>
            </div>
          </dl>
        </Card>
      </div>

      {/* Vertical timeline + CLI log panel */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card
          className="lg:col-span-7"
          title="Sequence stages"
          description="Ordered pipeline steps from Sequence_Diagram.png."
        >
          <ol className="relative space-y-5 pl-2">
            {statusData.stages.map((stage, idx) => {
              const produced = artifactsByStage.get(stage.id) ?? [];
              const isLast = idx === statusData.stages.length - 1;

              return (
                <li key={stage.id} className="relative flex gap-4">
                  {/* Vertical connector line */}
                  {!isLast && (
                    <span
                      aria-hidden="true"
                      className={cn(
                        "absolute left-[13px] top-7 h-[calc(100%+1.25rem)] w-0.5",
                        stage.status === "completed"
                          ? "bg-status-success/40"
                          : "bg-border"
                      )}
                    />
                  )}

                  <div className="relative z-10 shrink-0 pt-0.5">
                    <StageNodeIcon status={stage.status} />
                  </div>

                  <div className="min-w-0 flex-1 pb-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium text-foreground">
                          {stage.label}
                        </span>
                        <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                          {stage.module}
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono text-xs text-muted-foreground tabular-nums">
                          {formatDuration(stage.duration_s)}
                        </span>
                        <StatusBadge status={stage.status} />
                      </div>
                    </div>

                    {produced.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {produced.map((art) =>
                          art.available ? (
                            <Link
                              key={art.name}
                              to={`/runs/${runId}/artifacts?file=${encodeURIComponent(
                                art.name
                              )}`}
                              className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 font-mono text-xs text-primary transition-colors hover:border-primary hover:bg-accent"
                            >
                              <FileCode2
                                className="h-3 w-3 shrink-0"
                                aria-hidden="true"
                              />
                              <span>{art.name}</span>
                            </Link>
                          ) : (
                            <span
                              key={art.name}
                              title={`Available after ${stage.label} completes`}
                              className="inline-flex items-center gap-1 rounded border border-border/60 bg-muted/40 px-2 py-0.5 font-mono text-xs text-muted-foreground"
                            >
                              <FileCode2
                                className="h-3 w-3 shrink-0"
                                aria-hidden="true"
                              />
                              <span>{art.name}</span>
                            </span>
                          )
                        )}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </Card>

        <Card
          className="lg:col-span-5"
          title="Pipeline log"
          description="CLI output stream; loop lines reflect real attempt_log rows."
          action={
            <span className="inline-flex items-center gap-1.5 font-mono text-xs text-muted-foreground tabular-nums">
              <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{logs.length} lines</span>
            </span>
          }
        >
          <div className="h-[540px] overflow-y-auto rounded-md border border-border bg-slate-950 p-3.5 font-mono text-xs leading-relaxed text-slate-100">
            {logs.length === 0 ? (
              <p className="text-slate-400">Waiting for pipeline output...</p>
            ) : (
              <div className="space-y-1">
                {logs.map((line, i) => (
                  <div
                    key={`${i}-${line.slice(0, 24)}`}
                    className={cn(
                      "whitespace-pre-wrap break-words",
                      line.includes("decision=DROPPED")
                        ? "text-rose-300"
                        : line.includes("decision=REGENERATED")
                          ? "text-amber-300"
                          : line.includes("decision=ACCEPTED")
                            ? "text-emerald-300"
                            : "text-slate-200"
                    )}
                  >
                    <span className="mr-2 select-none text-slate-500 tabular-nums">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    {line}
                  </div>
                ))}
                <div ref={logEndRef} />
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
