import { useMemo } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  BookOpen,
  Clock,
  Loader2,
  Lock,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  ErrorBar,
  Legend,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { Card } from "@/components/Card";
import { DataTable, type ColumnDef } from "@/components/DataTable";
import { LimitsStatement } from "@/components/LimitsStatement";
import { StatusBadge, type StatusKind } from "@/components/StatusBadge";
import { ApiError, api } from "@/lib/api";
import type {
  ArtifactJsonResponse,
  ClassName,
  PrivacyMetricEntry,
  PrivacyMetrics,
  UtilityMetrics,
  UtilityRegimeMetrics,
} from "@/lib/types";

const CLASSES: ClassName[] = ["Analysis", "Backdoor", "Shellcode", "Worms"];

interface PrivacyTableRow {
  label: string;
  isWorms: boolean;
  isOverall: boolean;
  n_holdout: number;
  tpr_1_text: string;
  tpr_5_text: string;
  roc_auc: number;
  attack_advantage: number;
  statusKind: StatusKind;
  statusLabel: string;
}

interface UtilityTableRow {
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

function formatCi(val: number, low: number, high: number): string {
  return `${val.toFixed(4)} [${low.toFixed(4)}, ${high.toFixed(4)}]`;
}

function classifyPrivacyStatus(
  entry: PrivacyMetricEntry,
  isWorms: boolean
): { kind: StatusKind; label: string } {
  if (isWorms || entry.n_holdout < 50) {
    return { kind: "warning", label: "Wide interval (small n)" };
  }
  if (entry.tpr_at_1pct_fpr <= 0.05) {
    return { kind: "complete", label: "Low empirical risk" };
  }
  return { kind: "warning", label: "Elevated empirical risk" };
}

function formatBaselineName(methodId: string): string {
  if (methodId === "uniform_subsampling") return "Uniform subsampling";
  if (methodId === "noise") return "Noise-based control";
  if (methodId === "dp") return "DP baseline";
  return methodId;
}

export function EvaluationPage() {
  const { id } = useParams<{ id: string }>();
  const runId = id ?? "";

  const privacyQuery = useQuery({
    queryKey: ["artifact", runId, "privacy_metrics.json"],
    queryFn: () =>
      api.getRunArtifact<ArtifactJsonResponse<PrivacyMetrics>>(
        runId,
        "privacy_metrics.json"
      ),
    enabled: Boolean(runId),
    retry: false,
    refetchInterval: (query) => {
      const err = query.state.error;
      if (err instanceof ApiError && err.status === 409) return 1500;
      return false;
    },
  });

  const utilityQuery = useQuery({
    queryKey: ["artifact", runId, "utility_metrics.json"],
    queryFn: () =>
      api.getRunArtifact<ArtifactJsonResponse<UtilityMetrics>>(
        runId,
        "utility_metrics.json"
      ),
    enabled: Boolean(runId),
    retry: false,
    refetchInterval: (query) => {
      const err = query.state.error;
      if (err instanceof ApiError && err.status === 409) return 1500;
      return false;
    },
  });

  const privacy = privacyQuery.data?.data;
  const utility = utilityQuery.data?.data;

  const privacyRows: PrivacyTableRow[] = useMemo(() => {
    if (!privacy) return [];
    const buildRow = (
      label: string,
      entry: PrivacyMetricEntry,
      isWorms: boolean,
      isOverall: boolean
    ): PrivacyTableRow => {
      const st = classifyPrivacyStatus(entry, isWorms);
      return {
        label,
        isWorms,
        isOverall,
        n_holdout: entry.n_holdout,
        tpr_1_text: formatCi(
          entry.tpr_at_1pct_fpr,
          entry.intervals.tpr_at_1pct_fpr.low,
          entry.intervals.tpr_at_1pct_fpr.high
        ),
        tpr_5_text: formatCi(
          entry.tpr_at_5pct_fpr,
          entry.intervals.tpr_at_5pct_fpr.low,
          entry.intervals.tpr_at_5pct_fpr.high
        ),
        roc_auc: entry.roc_auc,
        attack_advantage: entry.attack_advantage,
        statusKind: st.kind,
        statusLabel: st.label,
      };
    };

    return [
      ...CLASSES.map((cls) =>
        buildRow(cls, privacy.per_class[cls], cls === "Worms", false)
      ),
      buildRow("Overall", privacy.overall, false, true),
    ];
  }, [privacy]);

  const privacyDotData = useMemo(() => {
    if (!privacy) return [];
    const entries: Array<{ label: string; entry: PrivacyMetricEntry }> = [
      ...CLASSES.map((cls) => ({
        label: cls === "Worms" ? "Worms (stress test)" : cls,
        entry: privacy.per_class[cls],
      })),
      { label: "Overall", entry: privacy.overall },
    ];
    return entries.map(({ label, entry }) => {
      const ci1 = entry.intervals.tpr_at_1pct_fpr;
      const ci5 = entry.intervals.tpr_at_5pct_fpr;
      return {
        label,
        tpr_1: entry.tpr_at_1pct_fpr,
        err_1: [
          Math.max(0, Number((entry.tpr_at_1pct_fpr - ci1.low).toFixed(4))),
          Math.max(0, Number((ci1.high - entry.tpr_at_1pct_fpr).toFixed(4))),
        ],
        tpr_5: entry.tpr_at_5pct_fpr,
        err_5: [
          Math.max(0, Number((entry.tpr_at_5pct_fpr - ci5.low).toFixed(4))),
          Math.max(0, Number((ci5.high - entry.tpr_at_5pct_fpr).toFixed(4))),
        ],
        n_holdout: entry.n_holdout,
      };
    });
  }, [privacy]);

  const privacyColumns: ColumnDef<PrivacyTableRow>[] = useMemo(
    () => [
      {
        key: "label",
        header: "Class",
        render: (row) => (
          <div className="flex flex-wrap items-center gap-2">
            <span className={row.isOverall ? "font-semibold" : "font-medium"}>
              {row.label}
            </span>
            {row.isWorms && (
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
        render: (row) => row.n_holdout.toLocaleString(),
      },
      {
        key: "tpr_1_text",
        header: "TPR at 1% FPR (95% CI)",
        numeric: true,
      },
      {
        key: "tpr_5_text",
        header: "TPR at 5% FPR (95% CI)",
        numeric: true,
      },
      {
        key: "roc_auc",
        header: "ROC-AUC",
        numeric: true,
        render: (row) => row.roc_auc.toFixed(4),
      },
      {
        key: "attack_advantage",
        header: "Attack advantage",
        numeric: true,
        render: (row) => row.attack_advantage.toFixed(4),
      },
      {
        key: "statusLabel",
        header: "Audit note",
        render: (row) => (
          <StatusBadge status={row.statusKind} label={row.statusLabel} />
        ),
      },
    ],
    []
  );

  const { utilityBarData, utilityTableRows } = useMemo(() => {
    if (!utility) return { utilityBarData: [], utilityTableRows: [] };

    const barData: Array<{
      regime: string;
      macro_f1: number;
      rare_class_pr_auc: number;
    }> = [];
    const rows: UtilityTableRow[] = [];

    const pushImplemented = (
      idKey: string,
      label: string,
      m: UtilityRegimeMetrics
    ) => {
      barData.push({
        regime: label,
        macro_f1: m.macro_f1,
        rare_class_pr_auc: m.rare_class_pr_auc,
      });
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

    pushImplemented("real_only", "Real only (TRTR)", utility.real_only);
    pushImplemented("synthetic_only", "Synthetic only (TSTR)", utility.synthetic_only);
    pushImplemented("augmented", "Augmented (SynthGuard)", utility.augmented);

    for (const [methodId, b] of Object.entries(utility.baselines)) {
      const label = formatBaselineName(methodId);
      if (b.status === "implemented") {
        pushImplemented(methodId, label, b);
      } else {
        rows.push({
          id: methodId,
          label,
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

    return { utilityBarData: barData, utilityTableRows: rows };
  }, [utility]);

  const utilityColumns: ColumnDef<UtilityTableRow>[] = useMemo(
    () => [
      {
        key: "label",
        header: "Training regime",
        render: (row) => (
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{row.label}</span>
            {!row.implemented && <StatusBadge status="not_implemented" />}
          </div>
        ),
      },
      {
        key: "macro_f1",
        header: "Macro-F1",
        numeric: true,
        render: (row) => (row.macro_f1 === null ? "—" : row.macro_f1.toFixed(4)),
      },
      {
        key: "rare_class_pr_auc",
        header: "Rare-class PR-AUC",
        numeric: true,
        render: (row) =>
          row.rare_class_pr_auc === null
            ? "—"
            : row.rare_class_pr_auc.toFixed(4),
      },
      {
        key: "Analysis",
        header: "Analysis recall",
        numeric: true,
        render: (row) => (row.Analysis === null ? "—" : row.Analysis.toFixed(4)),
      },
      {
        key: "Backdoor",
        header: "Backdoor recall",
        numeric: true,
        render: (row) => (row.Backdoor === null ? "—" : row.Backdoor.toFixed(4)),
      },
      {
        key: "Shellcode",
        header: "Shellcode recall",
        numeric: true,
        render: (row) =>
          row.Shellcode === null ? "—" : row.Shellcode.toFixed(4),
      },
      {
        key: "Worms",
        header: "Worms recall",
        numeric: true,
        render: (row) => (row.Worms === null ? "—" : row.Worms.toFixed(4)),
      },
    ],
    []
  );

  if (privacyQuery.isLoading || utilityQuery.isLoading) {
    return (
      <div className="flex items-center gap-2 py-12 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        <span>Loading privacy audit and utility evaluation...</span>
      </div>
    );
  }

  const privacy409 =
    privacyQuery.error instanceof ApiError && privacyQuery.error.status === 409;
  const utility409 =
    utilityQuery.error instanceof ApiError && utilityQuery.error.status === 409;

  if (privacy409 || utility409) {
    const msg =
      (privacy409 ? privacyQuery.error?.message : utilityQuery.error?.message) ??
      "Evaluation stages have not completed yet.";
    return (
      <div className="space-y-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            Audit and utility
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Independent privacy audit (M6) and IDS utility and fidelity (M7).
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
                Privacy audit or IDS utility evaluation is still in progress.
              </p>
              <p className="text-muted-foreground">{msg}</p>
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

  if (privacyQuery.isError || utilityQuery.isError || !privacy || !utility) {
    const errMsg =
      (privacyQuery.error as Error | null)?.message ??
      (utilityQuery.error as Error | null)?.message ??
      "Unable to load evaluation metrics.";
    return (
      <Card title="Unable to load evaluation">
        <div className="flex items-center gap-2 text-sm text-status-danger">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errMsg}</span>
        </div>
      </Card>
    );
  }

  const fidelity = utility.fidelity;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          Audit and utility
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Empirical privacy audit against sealed holdout D_H (M6), IDS utility
          on IDS_TEST, and data fidelity (M7).
        </p>
      </div>

      {/* Privacy section */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-foreground">
            Independent privacy audit
          </h2>
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Evaluated against sealed D_H</span>
          </span>
        </div>

        <LimitsStatement />

        <Card
          title="Per-class privacy metrics"
          description="Empirical attack TPR at 1% and 5% FPR with 95% normal-approximation confidence intervals."
        >
          <DataTable
            columns={privacyColumns}
            rows={privacyRows}
            rowKey={(r) => r.label}
          />
        </Card>

        <Card
          title="TPR with 95% confidence intervals"
          description="Dot-plot by class. Worms (n_holdout=26) is a stress test with naturally wider uncertainty intervals."
        >
          <div
            className="h-72 w-full"
            role="img"
            aria-label="Dot-plot chart of empirical TPR at 1% and 5% FPR with 95% confidence intervals per class"
          >
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={privacyDotData}
                margin={{ top: 12, right: 20, left: 4, bottom: 8 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="hsl(var(--border))"
                />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }}
                  axisLine={{ stroke: "hsl(var(--border))" }}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, "auto"]}
                  tickFormatter={(v: number) => v.toFixed(2)}
                  tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }}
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
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                <Scatter
                  dataKey="tpr_1"
                  name="TPR at 1% FPR"
                  fill="hsl(var(--primary))"
                  isAnimationActive={false}
                >
                  <ErrorBar
                    dataKey="err_1"
                    width={6}
                    strokeWidth={2}
                    stroke="hsl(var(--primary))"
                  />
                </Scatter>
                <Scatter
                  dataKey="tpr_5"
                  name="TPR at 5% FPR"
                  fill="#0ea5e9"
                  isAnimationActive={false}
                >
                  <ErrorBar
                    dataKey="err_5"
                    width={6}
                    strokeWidth={2}
                    stroke="#0ea5e9"
                  />
                </Scatter>
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </section>

      {/* Utility section */}
      <section className="space-y-4">
        <h2 className="text-base font-semibold text-foreground">
          IDS utility evaluation
        </h2>

        {/* How to read this note */}
        <aside className="flex items-start gap-3 rounded-md border border-border bg-muted/50 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
          <BookOpen
            className="mt-0.5 h-4 w-4 shrink-0 text-primary"
            aria-hidden="true"
          />
          <div className="space-y-1">
            <p className="font-medium text-foreground">How to read this</p>
            <p>
              <strong>Real only (TRTR)</strong> trains and tests the intrusion
              detector on real data only, serving as the reference baseline.{" "}
              <strong>Synthetic only (TSTR)</strong> trains solely on released
              synthetic records and tests on real IDS_TEST data to measure
              standalone synthetic usefulness.{" "}
              <strong>Augmented (SynthGuard)</strong> adds the filtered
              synthetic release to real training data. When a rare class like
              Worms is underfilled, augmentation can reduce its recall compared
              with TRTR.
            </p>
          </div>
        </aside>

        <Card
          title="Macro-F1 and rare-class PR-AUC by regime"
          description="Grouped comparison across TRTR, TSTR, augmented, and implemented baselines."
        >
          <div
            className="h-72 w-full"
            role="img"
            aria-label="Grouped bar chart comparing Macro-F1 and rare-class PR-AUC across training regimes"
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={utilityBarData}
                margin={{ top: 10, right: 16, left: 0, bottom: 8 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="hsl(var(--border))"
                />
                <XAxis
                  dataKey="regime"
                  tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                  axisLine={{ stroke: "hsl(var(--border))" }}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, 1]}
                  tickFormatter={(v: number) => v.toFixed(1)}
                  tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  formatter={(v: number) => v.toFixed(4)}
                  contentStyle={{
                    backgroundColor: "hsl(var(--card))",
                    borderColor: "hsl(var(--border))",
                    borderRadius: "0.375rem",
                    fontSize: "12px",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                <Bar
                  dataKey="macro_f1"
                  name="Macro-F1"
                  fill="hsl(var(--primary))"
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="rare_class_pr_auc"
                  name="Rare-class PR-AUC"
                  fill="#0ea5e9"
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card
          title="Per-class recall and summary metrics"
          description="Exact values from utility_metrics.json."
        >
          <DataTable
            columns={utilityColumns}
            rows={utilityTableRows}
            rowKey={(r) => r.id}
          />
        </Card>
      </section>

      {/* Fidelity section */}
      <section className="space-y-4">
        <h2 className="text-base font-semibold text-foreground">
          Data fidelity
        </h2>
        <div className="grid gap-4 md:grid-cols-3">
          <Card title="Distribution similarity">
            <p className="text-2xl font-semibold tabular-nums text-foreground">
              {fidelity.distribution_similarity.toFixed(4)}
            </p>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              Measures how closely the marginal feature distributions of the
              released synthetic data resemble real training flows (higher is
              closer to 1.0).
            </p>
          </Card>

          <Card title="Correlation preservation">
            <p className="text-2xl font-semibold tabular-nums text-foreground">
              {fidelity.correlation_preservation.toFixed(4)}
            </p>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              Measures how well pairwise correlations between numeric network
              flow features are retained in the synthetic release.
            </p>
          </Card>

          <Card title="Distance to closest record">
            <p className="text-2xl font-semibold tabular-nums text-foreground">
              {fidelity.distance_to_closest_record.mean.toFixed(4)}
            </p>
            <p className="mt-1 font-mono text-xs text-muted-foreground tabular-nums">
              median {fidelity.distance_to_closest_record.median.toFixed(4)} ·
              p05 {fidelity.distance_to_closest_record.p05.toFixed(4)}
            </p>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              Average normalized distance from each synthetic record to its
              nearest real neighbor. Larger distances suggest less direct
              copying.
            </p>
          </Card>
        </div>
      </section>
    </div>
  );
}
