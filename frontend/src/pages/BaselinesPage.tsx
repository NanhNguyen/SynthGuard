import { useMemo } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  Clock,
  FileCode2,
  Info,
  Loader2,
} from "lucide-react";

import { Card } from "@/components/Card";
import { DataTable, type ColumnDef } from "@/components/DataTable";
import { MonoId } from "@/components/MonoId";
import { StatusBadge } from "@/components/StatusBadge";
import { ApiError, api } from "@/lib/api";
import type {
  ArtifactJsonResponse,
  ArtifactTableResponse,
  BaselineManifest,
  BaselineManifestMethod,
} from "@/lib/types";

interface BaselineSampleRow {
  record_id: string;
  method_id: string;
  attack_cat: string;
  dur: number;
  proto: string;
  sbytes: number;
  dbytes: number;
}

interface SizeMatchRow {
  name: string;
  method_id: string;
  target_size: number | null;
  row_count: number | null;
  status: "matched" | "not_implemented" | "reference";
}

const SAMPLE_COLUMNS: ColumnDef<BaselineSampleRow>[] = [
  {
    key: "record_id",
    header: "record_id",
    render: (row) => <MonoId value={row.record_id} />,
  },
  { key: "attack_cat", header: "Class" },
  {
    key: "dur",
    header: "dur",
    numeric: true,
    render: (row) => Number(row.dur).toFixed(4),
  },
  { key: "proto", header: "proto", mono: true },
  {
    key: "sbytes",
    header: "sbytes",
    numeric: true,
    render: (row) => Number(row.sbytes).toLocaleString(),
  },
  {
    key: "dbytes",
    header: "dbytes",
    numeric: true,
    render: (row) => Number(row.dbytes).toLocaleString(),
  },
];

function BaselineSampleCard({
  runId,
  method,
}: {
  runId: string;
  method: BaselineManifestMethod;
}) {
  const artifactName = `baseline_${method.method_id}.parquet`;
  const sampleQuery = useQuery({
    queryKey: ["artifact-sample", runId, artifactName],
    queryFn: () =>
      api.getRunArtifact<ArtifactTableResponse<BaselineSampleRow>>(
        runId,
        artifactName,
        { page: 1, page_size: 10 }
      ),
    enabled: Boolean(runId) && method.has_data,
  });

  return (
    <Card
      title={`${method.display_name} — sample rows`}
      description={`First 10 rows from ${artifactName} (${method.row_count.toLocaleString()} total).`}
      action={
        <Link
          to={`/runs/${runId}/artifacts?file=${encodeURIComponent(artifactName)}`}
          className="inline-flex items-center gap-1.5 rounded border border-border bg-background px-2.5 py-1 font-mono text-xs text-primary transition-colors hover:border-primary hover:bg-accent"
        >
          <FileCode2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{artifactName}</span>
        </Link>
      }
    >
      {sampleQuery.isLoading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          <span>Loading sample rows...</span>
        </div>
      ) : sampleQuery.isError ? (
        <div className="flex items-center gap-2 text-sm text-status-danger">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Failed to load {artifactName}.</span>
        </div>
      ) : (
        <DataTable
          columns={SAMPLE_COLUMNS}
          rows={sampleQuery.data?.rows ?? []}
          rowKey={(r) => r.record_id}
          emptyMessage="No sample rows available (0 records released)."
        />
      )}
    </Card>
  );
}

export function BaselinesPage() {
  const { id } = useParams<{ id: string }>();
  const runId = id ?? "";

  const manifestQuery = useQuery({
    queryKey: ["artifact", runId, "baseline_manifest.json"],
    queryFn: () =>
      api.getRunArtifact<ArtifactJsonResponse<BaselineManifest>>(
        runId,
        "baseline_manifest.json"
      ),
    enabled: Boolean(runId),
    retry: false,
    refetchInterval: (query) => {
      const err = query.state.error;
      if (err instanceof ApiError && err.status === 409) return 1500;
      return false;
    },
  });

  const manifest = manifestQuery.data?.data;

  // Always show DP card as "Not implemented" even if not requested in config.baselines
  const displayMethods: BaselineManifestMethod[] = useMemo(() => {
    if (!manifest) return [];
    const list = [...manifest.methods];
    if (!list.some((m) => m.method_id === "dp")) {
      list.push({
        method_id: "dp",
        display_name: "Differentially private generator (DP)",
        status: "not_implemented",
        status_label: "Not implemented",
        target_size: null,
        row_count: 0,
        has_data: false,
        configuration: {
          note: "DP baseline is not implemented in v1.",
        },
        per_class_counts: {},
      });
    }
    return list;
  }, [manifest]);

  const sizeRows: SizeMatchRow[] = useMemo(() => {
    if (!manifest) return [];
    const rows: SizeMatchRow[] = [
      {
        name: "SynthGuard released",
        method_id: "released.parquet",
        target_size: manifest.requested_target_size,
        row_count: manifest.released_count,
        status: "reference",
      },
    ];
    for (const m of displayMethods) {
      rows.push({
        name: m.display_name,
        method_id: m.method_id,
        target_size: m.target_size,
        row_count: m.status === "implemented" ? m.row_count : null,
        status: m.status === "implemented" ? "matched" : "not_implemented",
      });
    }
    return rows;
  }, [manifest, displayMethods]);

  const sizeColumns: ColumnDef<SizeMatchRow>[] = useMemo(
    () => [
      {
        key: "name",
        header: "Dataset / method",
        render: (row) => (
          <span
            className={
              row.status === "reference" ? "font-semibold" : "font-medium"
            }
          >
            {row.name}
          </span>
        ),
      },
      {
        key: "method_id",
        header: "Identifier",
        render: (row) => <MonoId value={row.method_id} />,
      },
      {
        key: "target_size",
        header: "Target size",
        numeric: true,
        render: (row) =>
          row.target_size === null ? "—" : row.target_size.toLocaleString(),
      },
      {
        key: "row_count",
        header: "Actual rows",
        numeric: true,
        render: (row) =>
          row.row_count === null ? "—" : row.row_count.toLocaleString(),
      },
      {
        key: "status",
        header: "Size match",
        render: (row) => {
          if (row.status === "reference") {
            return <StatusBadge status="info" label="Reference size" />;
          }
          if (row.status === "not_implemented") {
            return <StatusBadge status="not_implemented" />;
          }
          return <StatusBadge status="complete" label="Matched to released" />;
        },
      },
    ],
    []
  );

  if (manifestQuery.isLoading) {
    return (
      <div className="flex items-center gap-2 py-12 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        <span>Loading baseline controls...</span>
      </div>
    );
  }

  if (manifestQuery.isError) {
    const err = manifestQuery.error;
    if (err instanceof ApiError && err.status === 409) {
      return (
        <div className="space-y-4">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              Baselines
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Matched-size baseline controls from M5.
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
                  The baselines stage has not completed yet.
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
      <Card title="Unable to load baselines">
        <div className="flex items-center gap-2 text-sm text-status-danger">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {err instanceof Error ? err.message : "Failed to load baselines."}
          </span>
        </div>
      </Card>
    );
  }

  if (!manifest) return null;

  const implementedMethods = displayMethods.filter(
    (m) => m.status === "implemented" && m.has_data
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            Baselines
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Control methods built by M5 at matched sample size for fair privacy
            and utility comparison.
          </p>
        </div>
        <Link
          to={`/runs/${runId}/artifacts?file=baseline_manifest.json`}
          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 font-mono text-xs text-primary transition-colors hover:border-primary hover:bg-accent"
        >
          <FileCode2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>baseline_manifest.json</span>
        </Link>
      </div>

      {/* Baseline method cards */}
      <div className="grid gap-4 md:grid-cols-3">
        {displayMethods.map((method) => (
          <Card
            key={method.method_id}
            title={method.display_name}
            action={
              <StatusBadge
                status={
                  method.status === "implemented"
                    ? "implemented"
                    : "not_implemented"
                }
                label={method.status_label}
              />
            }
          >
            <div className="space-y-3 text-sm">
              <div className="flex items-baseline justify-between">
                <span className="text-xs text-muted-foreground">
                  Target size
                </span>
                <span className="font-mono text-base font-semibold tabular-nums text-foreground">
                  {method.target_size === null
                    ? "—"
                    : method.target_size.toLocaleString()}
                </span>
              </div>

              <div className="space-y-1.5 border-t border-border pt-3">
                <span className="block text-xs font-medium text-muted-foreground">
                  Configuration
                </span>
                <dl className="space-y-1 text-xs">
                  {Object.entries(method.configuration).map(([k, v]) => (
                    <div
                      key={k}
                      className="flex items-baseline justify-between gap-2"
                    >
                      <dt className="font-mono text-muted-foreground">{k}</dt>
                      <dd className="text-right font-mono text-foreground">
                        {String(v)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
          </Card>
        ))}
      </div>

      {/* Size-matching table */}
      <Card
        title="Size-matching summary"
        description="Released count versus each baseline control."
      >
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-md border border-border bg-muted/50 px-3.5 py-2.5 text-xs text-muted-foreground">
            <Info
              className="mt-0.5 h-4 w-4 shrink-0 text-primary"
              aria-hidden="true"
            />
            <p>
              {manifest.matched_size_reason}
              {manifest.underfilled && (
                <>
                  {" "}
                  Because this run is underfilled (
                  <span className="font-mono tabular-nums">
                    {manifest.released_count.toLocaleString()}
                  </span>{" "}
                  released vs{" "}
                  <span className="font-mono tabular-nums">
                    N&apos;={manifest.requested_target_size.toLocaleString()}
                  </span>
                  ), baselines were trimmed to{" "}
                  <span className="font-mono tabular-nums">
                    {manifest.released_count.toLocaleString()}
                  </span>
                  .
                </>
              )}
            </p>
          </div>

          <DataTable
            columns={sizeColumns}
            rows={sizeRows}
            rowKey={(r) => r.method_id}
          />
        </div>
      </Card>

      {/* Sample row previews */}
      {implementedMethods.map((method) => (
        <BaselineSampleCard
          key={method.method_id}
          runId={runId}
          method={method}
        />
      ))}
    </div>
  );
}
