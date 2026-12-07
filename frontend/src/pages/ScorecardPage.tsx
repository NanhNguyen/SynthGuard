import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  Clock,
  Download,
  FileJson,
  Loader2,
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
import { LimitsStatement } from "@/components/LimitsStatement";
import { MonoId } from "@/components/MonoId";
import { StatusBadge } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api";
import type {
  BaselineManifestMethod,
  ClassName,
  PrivacyMetricEntry,
  UtilityRegimeMetrics,
} from "@/lib/types";
import { cn } from "@/lib/utils";

const CLASSES: ClassName[] = ["Analysis", "Backdoor", "Shellcode", "Worms"];

const REPORT_SECTIONS = [
  { id: "overview", label: "Experiment overview" },
  { id: "risk-distribution", label: "Risk distribution" },
  { id: "privacy", label: "Privacy evaluation" },
  { id: "utility", label: "Utility" },
  { id: "fidelity", label: "Fidelity" },
  { id: "baselines", label: "Baseline comparison" },
  { id: "limitations", label: "Limitations" },
] as const;

type SectionId = (typeof REPORT_SECTIONS)[number]["id"];

interface PrivacyRow {
  label: string;
  isWorms: boolean;
  isOverall: boolean;
  n_holdout: number;
  tpr_1: string;
  tpr_5: string;
  roc_auc: number;
  attack_advantage: number;
}

interface UtilityRow {
  id: string;
  label: string;
  implemented: boolean;
  macro_f1: number | null;
  rare_class_pr_auc: number | null;
  Analysis: number | null;
  Backdoor: number | null;
  Shellcode: number | null;
  Worms: number | null;
}

interface BaselineRow {
  name: string;
  method_id: string;
  target_size: number | null;
  row_count: number | null;
  status: "reference" | "implemented" | "not_implemented";
}

function formatCi(val: number, low: number, high: number): string {
  return `${val.toFixed(4)} [${low.toFixed(4)}, ${high.toFixed(4)}]`;
}

export function ScorecardPage() {
  const { id } = useParams<{ id: string }>();
  const runId = id ?? "";
  const [activeSection, setActiveSection] = useState<SectionId>("overview");

  const scorecardQuery = useQuery({
    queryKey: ["scorecard", runId],
    queryFn: () => api.getScorecard(runId),
    enabled: Boolean(runId),
    retry: false,
    refetchInterval: (query) => {
      const err = query.state.error;
      if (err instanceof ApiError && err.status === 409) return 1500;
      return false;
    },
  });

  const runQuery = useQuery({
    queryKey: ["run", runId],
    queryFn: () => api.getRun(runId),
    enabled: Boolean(runId) && Boolean(scorecardQuery.data),
  });

  const savedTau = scorecardQuery.data?.metrics.release_summary.tau ?? null;

  const histogramQuery = useQuery({
    queryKey: ["scorecard-hist", runId, savedTau],
    queryFn: () => api.getWhatIf(runId, savedTau!),
    enabled: Boolean(runId) && savedTau !== null,
  });

  // Track active section in viewport for sticky report index
  useEffect(() => {
    if (!scorecardQuery.data) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]?.target.id) {
          setActiveSection(visible[0].target.id as SectionId);
        }
      },
      {
        rootMargin: "-110px 0px -55% 0px",
        threshold: 0.05,
      }
    );

    for (const sec of REPORT_SECTIONS) {
      const el = document.getElementById(sec.id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [scorecardQuery.data]);

  const metrics = scorecardQuery.data?.metrics;

  const keyFindings = useMemo(() => {
    if (!metrics) return [];
    const rel = metrics.release_summary;
    const priv = metrics.privacy;
    const util = metrics.utility;

    const s1 = `Release status is ${rel.status}: ${rel.accepted.toLocaleString()} of ${rel.target.toLocaleString()} target slots were filled at tau=${rel.tau.toFixed(2)} (${rel.dropped_slots.toLocaleString()} dropped, ${rel.regenerated_attempts.toLocaleString()} regenerated).`;
    const s2 = `Against sealed holdout D_H (n=${priv.overall.n_holdout.toLocaleString()}), overall empirical TPR was ${priv.overall.tpr_at_1pct_fpr.toFixed(4)} at 1% FPR and ${priv.overall.tpr_at_5pct_fpr.toFixed(4)} at 5% FPR; Worms (n=${priv.per_class.Worms.n_holdout}) carries wider 95% intervals.`;
    const s3 = `Real-only (TRTR) recorded Macro-F1 ${util.real_only.macro_f1.toFixed(4)} versus ${util.augmented.macro_f1.toFixed(4)} for augmented training, with Worms recall moving from ${util.real_only.per_class_recall.Worms.toFixed(4)} to ${util.augmented.per_class_recall.Worms.toFixed(4)}.`;
    return [s1, s2, s3];
  }, [metrics]);

  const histogramData = useMemo(() => {
    const bins = histogramQuery.data?.risk_histogram ?? [];
    return bins.map((b) => ({
      ...b,
      bin_mid: Number(((b.bin_start + b.bin_end) / 2).toFixed(4)),
      bin_label: `${b.bin_start.toFixed(2)}–${b.bin_end.toFixed(2)}`,
    }));
  }, [histogramQuery.data]);

  const privacyRows: PrivacyRow[] = useMemo(() => {
    if (!metrics) return [];
    const build = (
      label: string,
      entry: PrivacyMetricEntry,
      isWorms: boolean,
      isOverall: boolean
    ): PrivacyRow => ({
      label,
      isWorms,
      isOverall,
      n_holdout: entry.n_holdout,
      tpr_1: formatCi(
        entry.tpr_at_1pct_fpr,
        entry.intervals.tpr_at_1pct_fpr.low,
        entry.intervals.tpr_at_1pct_fpr.high
      ),
      tpr_5: formatCi(
        entry.tpr_at_5pct_fpr,
        entry.intervals.tpr_at_5pct_fpr.low,
        entry.intervals.tpr_at_5pct_fpr.high
      ),
      roc_auc: entry.roc_auc,
      attack_advantage: entry.attack_advantage,
    });
    return [
      ...CLASSES.map((c) =>
        build(c, metrics.privacy.per_class[c], c === "Worms", false)
      ),
      build("Overall", metrics.privacy.overall, false, true),
    ];
  }, [metrics]);

  const privacyColumns: ColumnDef<PrivacyRow>[] = useMemo(
    () => [
      {
        key: "label",
        header: "Class",
        render: (r) => (
          <div className="flex items-center gap-2">
            <span className={r.isOverall ? "font-semibold" : "font-medium"}>
              {r.label}
            </span>
            {r.isWorms && (
              <span className="rounded bg-status-warning-bg px-1.5 py-0.5 text-xs font-medium text-status-warning">
                Stress test
              </span>
            )}
          </div>
        ),
      },
      {
        key: "n_holdout",
        header: "n_holdout",
        numeric: true,
        render: (r) => r.n_holdout.toLocaleString(),
      },
      { key: "tpr_1", header: "TPR at 1% FPR (95% CI)", numeric: true },
      { key: "tpr_5", header: "TPR at 5% FPR (95% CI)", numeric: true },
      {
        key: "roc_auc",
        header: "ROC-AUC",
        numeric: true,
        render: (r) => r.roc_auc.toFixed(4),
      },
      {
        key: "attack_advantage",
        header: "Advantage",
        numeric: true,
        render: (r) => r.attack_advantage.toFixed(4),
      },
    ],
    []
  );

  const utilityRows: UtilityRow[] = useMemo(() => {
    if (!metrics) return [];
    const u = metrics.utility;
    const rows: UtilityRow[] = [];
    const addImpl = (idKey: string, label: string, m: UtilityRegimeMetrics) => {
      rows.push({
        id: idKey,
        label,
        implemented: true,
        macro_f1: m.macro_f1,
        rare_class_pr_auc: m.rare_class_pr_auc,
        Analysis: m.per_class_recall.Analysis,
        Backdoor: m.per_class_recall.Backdoor,
        Shellcode: m.per_class_recall.Shellcode,
        Worms: m.per_class_recall.Worms,
      });
    };
    addImpl("real_only", "Real only (TRTR)", u.real_only);
    addImpl("synthetic_only", "Synthetic only (TSTR)", u.synthetic_only);
    addImpl("augmented", "Augmented (SynthGuard)", u.augmented);
    for (const [k, v] of Object.entries(u.baselines)) {
      if (v.status === "implemented") {
        addImpl(k, `Baseline: ${k}`, v);
      } else {
        rows.push({
          id: k,
          label: `Baseline: ${k}`,
          implemented: false,
          macro_f1: null,
          rare_class_pr_auc: null,
          Analysis: null,
          Backdoor: null,
          Shellcode: null,
          Worms: null,
        });
      }
    }
    return rows;
  }, [metrics]);

  const utilityColumns: ColumnDef<UtilityRow>[] = useMemo(
    () => [
      {
        key: "label",
        header: "Regime",
        render: (r) => (
          <div className="flex items-center gap-2">
            <span className="font-medium">{r.label}</span>
            {!r.implemented && <StatusBadge status="not_implemented" />}
          </div>
        ),
      },
      {
        key: "macro_f1",
        header: "Macro-F1",
        numeric: true,
        render: (r) => (r.macro_f1 === null ? "—" : r.macro_f1.toFixed(4)),
      },
      {
        key: "rare_class_pr_auc",
        header: "Rare-class PR-AUC",
        numeric: true,
        render: (r) =>
          r.rare_class_pr_auc === null ? "—" : r.rare_class_pr_auc.toFixed(4),
      },
      {
        key: "Analysis",
        header: "Analysis",
        numeric: true,
        render: (r) => (r.Analysis === null ? "—" : r.Analysis.toFixed(4)),
      },
      {
        key: "Backdoor",
        header: "Backdoor",
        numeric: true,
        render: (r) => (r.Backdoor === null ? "—" : r.Backdoor.toFixed(4)),
      },
      {
        key: "Shellcode",
        header: "Shellcode",
        numeric: true,
        render: (r) => (r.Shellcode === null ? "—" : r.Shellcode.toFixed(4)),
      },
      {
        key: "Worms",
        header: "Worms",
        numeric: true,
        render: (r) => (r.Worms === null ? "—" : r.Worms.toFixed(4)),
      },
    ],
    []
  );

  const baselineRows: BaselineRow[] = useMemo(() => {
    if (!metrics) return [];
    const b = metrics.baselines;
    const rows: BaselineRow[] = [
      {
        name: "SynthGuard released",
        method_id: "released.parquet",
        target_size: b.requested_target_size,
        row_count: b.released_count,
        status: "reference",
      },
    ];
    const methods: BaselineManifestMethod[] = [...b.methods];
    if (!methods.some((m) => m.method_id === "dp")) {
      methods.push({
        method_id: "dp",
        display_name: "Differentially private generator (DP)",
        status: "not_implemented",
        status_label: "Not implemented",
        target_size: null,
        row_count: 0,
        has_data: false,
        configuration: {},
        per_class_counts: {},
      });
    }
    for (const m of methods) {
      rows.push({
        name: m.display_name,
        method_id: m.method_id,
        target_size: m.target_size,
        row_count: m.status === "implemented" ? m.row_count : null,
        status: m.status,
      });
    }
    return rows;
  }, [metrics]);

  const baselineColumns: ColumnDef<BaselineRow>[] = useMemo(
    () => [
      { key: "name", header: "Method" },
      {
        key: "method_id",
        header: "Identifier",
        render: (r) => <MonoId value={r.method_id} />,
      },
      {
        key: "target_size",
        header: "Target size",
        numeric: true,
        render: (r) =>
          r.target_size === null ? "—" : r.target_size.toLocaleString(),
      },
      {
        key: "row_count",
        header: "Matched rows",
        numeric: true,
        render: (r) =>
          r.row_count === null ? "—" : r.row_count.toLocaleString(),
      },
      {
        key: "status",
        header: "Status",
        render: (r) =>
          r.status === "reference" ? (
            <StatusBadge status="info" label="Reference" />
          ) : r.status === "implemented" ? (
            <StatusBadge status="complete" label="Matched size" />
          ) : (
            <StatusBadge status="not_implemented" />
          ),
      },
    ],
    []
  );

  if (scorecardQuery.isLoading) {
    return (
      <div className="flex items-center gap-2 py-12 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        <span>Loading scorecard...</span>
      </div>
    );
  }

  if (scorecardQuery.isError) {
    const err = scorecardQuery.error;
    if (err instanceof ApiError && err.status === 409) {
      return (
        <div className="space-y-4">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              Scorecard
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Aggregated report from M8 reporting and scorecard.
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
                  The scorecard stage has not completed yet.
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
      <Card title="Unable to load scorecard">
        <div className="flex items-center gap-2 text-sm text-status-danger">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {err instanceof Error ? err.message : "Failed to load scorecard."}
          </span>
        </div>
      </Card>
    );
  }

  if (!metrics) return null;

  const manifest = runQuery.data?.manifest;
  const config = runQuery.data?.config;
  const fidelity = metrics.utility.fidelity;

  return (
    <div className="space-y-6">
      {/* Header + download buttons (one primary button only) */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            Scorecard
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Aggregated experiment report for <MonoId value={runId} />.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={api.artifactDownloadUrl(runId, "metrics.json")}
            download="metrics.json"
          >
            <Button type="button" variant="outline" size="sm">
              <FileJson className="h-4 w-4" aria-hidden="true" />
              <span>Download metrics.json</span>
            </Button>
          </a>
          <a
            href={api.artifactDownloadUrl(runId, "scorecard.md")}
            download="scorecard.md"
          >
            <Button type="button" variant="default" size="sm">
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Download scorecard.md</span>
            </Button>
          </a>
        </div>
      </div>

      {/* Limits statement visible at the top */}
      <LimitsStatement />

      {/* Key findings strip (3 neutral sentences) */}
      <Card
        title="Key findings"
        description="Neutral summary generated directly from /scorecard metrics."
      >
        <ul className="grid gap-3 md:grid-cols-3">
          {keyFindings.map((sentence, idx) => (
            <li
              key={idx}
              className="rounded-md border border-border bg-background p-3.5 text-xs leading-relaxed text-foreground"
            >
              {sentence}
            </li>
          ))}
        </ul>
      </Card>

      {/* Two-column layout: sticky report index + ordered sections */}
      <div className="grid gap-6 lg:grid-cols-12">
        <aside className="lg:col-span-3">
          <nav
            aria-label="Report sections"
            className="rounded-lg border border-border bg-card p-3 lg:sticky lg:top-[116px]"
          >
            <p className="px-2.5 pb-2 text-xs font-semibold text-muted-foreground">
              Report sections
            </p>
            <ul className="space-y-0.5">
              {REPORT_SECTIONS.map((sec) => {
                const active = activeSection === sec.id;
                return (
                  <li key={sec.id}>
                    <a
                      href={`#${sec.id}`}
                      onClick={() => setActiveSection(sec.id)}
                      className={cn(
                        "block rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors",
                        active
                          ? "bg-accent text-accent-foreground"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground"
                      )}
                    >
                      {sec.label}
                    </a>
                  </li>
                );
              })}
            </ul>
          </nav>
        </aside>

        <div className="space-y-6 lg:col-span-9">
          {/* 1. Experiment overview with reproducibility metadata */}
          <section id="overview" className="scroll-mt-28">
            <Card
              title="Experiment overview"
              description="Configuration and reproducibility metadata recorded in manifest.json."
            >
              <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
                <div>
                  <dt className="text-xs text-muted-foreground">Run ID</dt>
                  <dd className="mt-0.5">
                    <MonoId value={runId} />
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Dataset</dt>
                  <dd className="mt-0.5 font-medium">
                    {config?.dataset ?? "UNSW-NB15"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Generator</dt>
                  <dd className="mt-0.5 font-medium">
                    {config?.generator ?? manifest?.generator ?? "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">tau</dt>
                  <dd className="mt-0.5 font-mono tabular-nums">
                    {metrics.release_summary.tau.toFixed(2)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">
                    max_attempts
                  </dt>
                  <dd className="mt-0.5 font-mono tabular-nums">
                    {metrics.release_summary.max_attempts}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Seed</dt>
                  <dd className="mt-0.5">
                    <MonoId value={String(config?.seed ?? manifest?.seeds?.run_seed ?? "—")} />
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Git commit</dt>
                  <dd className="mt-0.5">
                    <MonoId value={manifest?.git_commit ?? "simulated"} />
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-xs text-muted-foreground">Config hash</dt>
                  <dd className="mt-0.5">
                    <MonoId
                      value={manifest?.config_hash ?? "—"}
                      truncate
                    />
                  </dd>
                </div>
              </dl>
            </Card>
          </section>

          {/* 2. Risk distribution */}
          <section id="risk-distribution" className="scroll-mt-28">
            <Card
              title="Risk distribution"
              description="Candidate vs released risk score histogram with threshold tau."
              action={
                <StatusBadge
                  status={
                    metrics.release_summary.status === "complete"
                      ? "complete"
                      : "underfilled"
                  }
                />
              }
            >
              <div
                className="h-64 w-full"
                role="img"
                aria-label={`Candidate versus released risk histogram with threshold tau at ${metrics.release_summary.tau.toFixed(2)}`}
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
                      tick={{
                        fontSize: 12,
                        fill: "hsl(var(--muted-foreground))",
                      }}
                      axisLine={{ stroke: "hsl(var(--border))" }}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{
                        fontSize: 12,
                        fill: "hsl(var(--muted-foreground))",
                      }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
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
                      x={metrics.release_summary.tau}
                      stroke="hsl(var(--status-danger))"
                      strokeWidth={2}
                      strokeDasharray="4 4"
                      label={{
                        value: `tau=${metrics.release_summary.tau.toFixed(2)}`,
                        position: "top",
                        fill: "hsl(var(--status-danger))",
                        fontSize: 11,
                      }}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </section>

          {/* 3. Privacy evaluation */}
          <section id="privacy" className="scroll-mt-28">
            <Card
              title="Privacy evaluation"
              description="Independent empirical privacy audit against sealed holdout D_H."
            >
              <DataTable
                columns={privacyColumns}
                rows={privacyRows}
                rowKey={(r) => r.label}
              />
            </Card>
          </section>

          {/* 4. Utility */}
          <section id="utility" className="scroll-mt-28">
            <Card
              title="Utility"
              description="IDS Macro-F1, rare-class PR-AUC, and per-class recall on IDS_TEST."
            >
              <DataTable
                columns={utilityColumns}
                rows={utilityRows}
                rowKey={(r) => r.id}
              />
            </Card>
          </section>

          {/* 5. Fidelity */}
          <section id="fidelity" className="scroll-mt-28">
            <Card
              title="Fidelity"
              description="Statistical similarity and nearest-neighbor distance of released records."
            >
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="rounded-md border border-border bg-background p-3.5">
                  <p className="text-xs text-muted-foreground">
                    Distribution similarity
                  </p>
                  <p className="mt-1 text-xl font-semibold tabular-nums text-foreground">
                    {fidelity.distribution_similarity.toFixed(4)}
                  </p>
                </div>
                <div className="rounded-md border border-border bg-background p-3.5">
                  <p className="text-xs text-muted-foreground">
                    Correlation preservation
                  </p>
                  <p className="mt-1 text-xl font-semibold tabular-nums text-foreground">
                    {fidelity.correlation_preservation.toFixed(4)}
                  </p>
                </div>
                <div className="rounded-md border border-border bg-background p-3.5">
                  <p className="text-xs text-muted-foreground">
                    Distance to closest record
                  </p>
                  <p className="mt-1 text-xl font-semibold tabular-nums text-foreground">
                    {fidelity.distance_to_closest_record.mean.toFixed(4)}
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                    median {fidelity.distance_to_closest_record.median.toFixed(4)}{" "}
                    · p05 {fidelity.distance_to_closest_record.p05.toFixed(4)}
                  </p>
                </div>
              </div>
            </Card>
          </section>

          {/* 6. Baseline comparison at matched size */}
          <section id="baselines" className="scroll-mt-28">
            <Card
              title="Baseline comparison at matched size"
              description={metrics.baselines.matched_size_reason}
            >
              <DataTable
                columns={baselineColumns}
                rows={baselineRows}
                rowKey={(r) => r.method_id}
              />
            </Card>
          </section>

          {/* 7. Limitations */}
          <section id="limitations" className="scroll-mt-28">
            <Card
              title="Limitations"
              description="Scope and interpretation boundaries for this report."
            >
              <div className="space-y-3 text-sm text-muted-foreground">
                <LimitsStatement />
                <p className="text-xs leading-relaxed">
                  All values on this page are generated by the seeded backend
                  simulator and must not be cited as experimental evidence.
                  Holdout size for rare classes such as Worms (
                  <span className="font-mono tabular-nums">
                    n_holdout={metrics.privacy.per_class.Worms.n_holdout}
                  </span>
                  ) limits statistical precision, resulting in wide confidence
                  intervals.
                </p>
              </div>
            </Card>
          </section>
        </div>
      </div>
    </div>
  );
}
