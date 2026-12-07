import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Lock,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { Card } from "@/components/Card";
import { DataTable, type ColumnDef } from "@/components/DataTable";
import { MonoId } from "@/components/MonoId";
import { StatusBadge } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api";
import type {
  ArtifactJsonResponse,
  ClassName,
  SplitManifest,
} from "@/lib/types";

const CLASSES: ClassName[] = ["Analysis", "Backdoor", "Shellcode", "Worms"];

interface SplitTableRow {
  attack_cat: string;
  D_G: number;
  D_S: number;
  D_H: number;
  total: number;
}

interface AccessLogRow {
  stage: string;
  purpose: string;
  records_exposed: number;
}

const SPLIT_ROLES = [
  {
    code: "D_G",
    title: "Generator training",
    description:
      "Used by M2 to fit the synthetic generator (CTGAN or TVAE) and by M5 for uniform subsampling.",
    sealed: false,
  },
  {
    code: "D_S",
    title: "Shadow and calibration",
    description:
      "Used by M3 to calibrate and compute per-record empirical risk scores before release decisions.",
    sealed: false,
  },
  {
    code: "D_H",
    title: "Sealed privacy audit holdout",
    description:
      "Sealed after M1 splitting. Only M6 (privacy audit) accesses it to evaluate empirical privacy risk; individual records are never displayed.",
    sealed: true,
  },
];

export function DataSplitsPage() {
  const { id } = useParams<{ id: string }>();
  const runId = id ?? "";
  const [jsonOpen, setJsonOpen] = useState(false);

  const splitQuery = useQuery({
    queryKey: ["artifact", runId, "split_manifest.json"],
    queryFn: () =>
      api.getRunArtifact<ArtifactJsonResponse<SplitManifest>>(
        runId,
        "split_manifest.json"
      ),
    enabled: Boolean(runId),
    retry: false,
    refetchInterval: (query) => {
      const err = query.state.error;
      if (err instanceof ApiError && err.status === 409) {
        return 1500;
      }
      return false;
    },
  });

  const splitData = splitQuery.data?.data;

  const chartData = useMemo(() => {
    if (!splitData) return [];
    return CLASSES.map((cls) => ({
      attack_cat: cls,
      D_G: splitData.per_class[cls].D_G,
      D_S: splitData.per_class[cls].D_S,
      D_H: splitData.per_class[cls].D_H,
    }));
  }, [splitData]);

  const tableRows: SplitTableRow[] = useMemo(() => {
    if (!splitData) return [];
    return [
      ...CLASSES.map((cls) => ({
        attack_cat: cls,
        D_G: splitData.per_class[cls].D_G,
        D_S: splitData.per_class[cls].D_S,
        D_H: splitData.per_class[cls].D_H,
        total: splitData.per_class[cls].total,
      })),
      {
        attack_cat: "Total",
        D_G: splitData.totals.D_G,
        D_S: splitData.totals.D_S,
        D_H: splitData.totals.D_H,
        total: splitData.totals.total,
      },
    ];
  }, [splitData]);

  const splitColumns: ColumnDef<SplitTableRow>[] = useMemo(
    () => [
      {
        key: "attack_cat",
        header: "Class",
        render: (row) => (
          <span
            className={
              row.attack_cat === "Total" ? "font-semibold" : "font-medium"
            }
          >
            {row.attack_cat}
          </span>
        ),
      },
      {
        key: "D_G",
        header: "D_G",
        numeric: true,
        render: (row) => row.D_G.toLocaleString(),
      },
      {
        key: "D_S",
        header: "D_S",
        numeric: true,
        render: (row) => row.D_S.toLocaleString(),
      },
      {
        key: "D_H",
        header: "D_H (sealed)",
        numeric: true,
        render: (row) => (
          <span className="inline-flex items-center justify-end gap-1.5 tabular-nums">
            <Lock
              className="h-3 w-3 text-muted-foreground"
              aria-hidden="true"
            />
            <span>{row.D_H.toLocaleString()}</span>
          </span>
        ),
      },
      {
        key: "total",
        header: "Total",
        numeric: true,
        render: (row) => (
          <span className={row.attack_cat === "Total" ? "font-semibold" : ""}>
            {row.total.toLocaleString()}
          </span>
        ),
      },
    ],
    []
  );

  const accessColumns: ColumnDef<AccessLogRow>[] = useMemo(
    () => [
      {
        key: "stage",
        header: "Stage",
        render: (row) => <MonoId value={row.stage} />,
      },
      {
        key: "purpose",
        header: "Purpose",
      },
      {
        key: "records_exposed",
        header: "Records exposed",
        numeric: true,
        render: (row) => (
          <span className="inline-flex items-center gap-1.5">
            <StatusBadge
              status={row.records_exposed === 0 ? "complete" : "error"}
              label={`${row.records_exposed} exposed`}
            />
          </span>
        ),
      },
    ],
    []
  );

  if (splitQuery.isLoading) {
    return (
      <div className="flex items-center gap-2 py-12 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        <span>Loading split manifest...</span>
      </div>
    );
  }

  if (splitQuery.isError) {
    const err = splitQuery.error;
    if (err instanceof ApiError && err.status === 409) {
      return (
        <div className="space-y-4">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              Data and splits
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              UNSW-NB15 rare-class partitions (D_G, D_S, sealed D_H) and
              IDS_TEST.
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
                  The data splitting stage has not completed yet.
                </p>
                <p className="text-muted-foreground">{err.message}</p>
                <p className="text-xs text-muted-foreground">
                  This page checks automatically every 1.5 seconds, or you can
                  watch live progress on the{" "}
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
      <Card title="Unable to load split manifest">
        <div className="flex items-center gap-2 text-sm text-status-danger">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {err instanceof Error ? err.message : "Failed to load splits."}
          </span>
        </div>
      </Card>
    );
  }

  const manifest = splitQuery.data!.data;
  const checksum = splitQuery.data!.checksum;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          Data and splits
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Disjoint partitions for {manifest.dataset} rare attack classes from M1
          data preparation.
        </p>
      </div>

      {/* Top status cards: Overlap check + IDS_TEST count */}
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Partition overlap check">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <ShieldCheck
                className="mt-0.5 h-5 w-5 shrink-0 text-status-success"
                aria-hidden="true"
              />
              <div>
                <p className="text-sm font-medium text-foreground">
                  {manifest.hash_overlap} shared record hashes among D_G, D_S,
                  D_H
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Verified disjoint at split creation before generator training.
                </p>
              </div>
            </div>
            <StatusBadge
              status={manifest.hash_overlap === 0 ? "complete" : "error"}
              label={manifest.hash_overlap === 0 ? "Disjoint" : "Overlap"}
            />
          </div>
        </Card>

        <Card title="IDS_TEST evaluation set">
          <div className="flex items-baseline justify-between gap-3">
            <div>
              <p className="text-2xl font-semibold text-foreground tabular-nums">
                {manifest.IDS_TEST.toLocaleString()}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Untouched official test partition reserved for M7 IDS utility
                evaluation.
              </p>
            </div>
            <StatusBadge status="neutral" label="Untouched" />
          </div>
        </Card>
      </div>

      {/* Stacked bar chart + counts table */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card
          className="lg:col-span-7"
          title="Per-class splits (D_G, D_S, sealed D_H)"
          description="Stacked record counts per rare attack class."
          action={
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-primary" />
                D_G
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-sky-500" />
                D_S
              </span>
              <span className="inline-flex items-center gap-1">
                <Lock className="h-3 w-3" aria-hidden="true" />
                <span>D_H (sealed)</span>
              </span>
            </div>
          }
        >
          <div
            className="h-72 w-full"
            role="img"
            aria-label="Stacked bar chart of D_G, D_S, and sealed D_H record counts per attack class"
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                margin={{ top: 8, right: 12, left: 0, bottom: 4 }}
              >
                <defs>
                  <pattern
                    id="dh-sealed-hatch"
                    width="8"
                    height="8"
                    patternUnits="userSpaceOnUse"
                    patternTransform="rotate(45)"
                  >
                    <rect width="8" height="8" fill="#475569" fillOpacity="0.22" />
                    <line
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="8"
                      stroke="#475569"
                      strokeWidth="2.5"
                    />
                  </pattern>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="hsl(var(--border))"
                />
                <XAxis
                  dataKey="attack_cat"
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
                  contentStyle={{
                    backgroundColor: "hsl(var(--card))",
                    borderColor: "hsl(var(--border))",
                    borderRadius: "0.375rem",
                    fontSize: "12px",
                  }}
                />
                <Bar
                  dataKey="D_G"
                  name="D_G (Generator)"
                  stackId="splits"
                  fill="hsl(var(--primary))"
                />
                <Bar
                  dataKey="D_S"
                  name="D_S (Shadow)"
                  stackId="splits"
                  fill="#0ea5e9"
                />
                <Bar
                  dataKey="D_H"
                  name="D_H (Sealed holdout)"
                  stackId="splits"
                  fill="url(#dh-sealed-hatch)"
                  stroke="#475569"
                  strokeWidth={1}
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card
          className="lg:col-span-5"
          title="Split counts"
          description="Exact counts from split_manifest.json."
        >
          <DataTable
            columns={splitColumns}
            rows={tableRows}
            rowKey={(r) => r.attack_cat}
          />
        </Card>
      </div>

      {/* Split role explanations */}
      <Card
        title="Split roles"
        description="How each partition is isolated across pipeline modules."
      >
        <div className="grid gap-4 md:grid-cols-3">
          {SPLIT_ROLES.map((role) => (
            <div
              key={role.code}
              className="rounded-md border border-border bg-background p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <MonoId value={role.code} />
                {role.sealed ? (
                  <span className="inline-flex items-center gap-1 rounded bg-status-neutral-bg px-2 py-0.5 text-xs font-medium text-status-neutral">
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    <span>Sealed</span>
                  </span>
                ) : (
                  <CheckCircle2
                    className="h-4 w-4 text-primary"
                    aria-hidden="true"
                  />
                )}
              </div>
              <h3 className="mt-2.5 text-sm font-medium text-foreground">
                {role.title}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {role.description}
              </p>
            </div>
          ))}
        </div>
      </Card>

      {/* D_H access log */}
      <Card
        title="D_H access log"
        description="Auditable record of stages permitted to touch the sealed holdout."
        action={
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>No D_H records are exposed</span>
          </span>
        }
      >
        <DataTable
          columns={accessColumns}
          rows={manifest.dh_access_log}
          rowKey={(r, i) => `${r.stage}-${i}`}
          emptyMessage="No D_H accesses recorded."
        />
      </Card>

      {/* Collapsible split_manifest.json viewer */}
      <Card
        title="split_manifest.json"
        description="Raw JSON artifact served by the backend."
        action={
          <div className="flex items-center gap-2.5">
            <MonoId value={`sha256:${checksum.slice(0, 12)}`} />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setJsonOpen((prev) => !prev)}
            >
              {jsonOpen ? (
                <>
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Hide JSON</span>
                </>
              ) : (
                <>
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Show JSON</span>
                </>
              )}
            </Button>
          </div>
        }
      >
        {jsonOpen ? (
          <pre className="max-h-96 overflow-auto rounded-md border border-border bg-muted/60 p-4 font-mono text-xs leading-relaxed text-foreground">
            {JSON.stringify(manifest, null, 2)}
          </pre>
        ) : (
          <p className="text-xs text-muted-foreground">
            Select &ldquo;Show JSON&rdquo; to inspect the full{" "}
            <MonoId value="split_manifest.json" /> payload.
          </p>
        )}
      </Card>
    </div>
  );
}
