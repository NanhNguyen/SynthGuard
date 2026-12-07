import { useEffect, useMemo } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  FileCode2,
  FileJson,
  FileSpreadsheet,
  FileText,
  Loader2,
} from "lucide-react";

import { Card } from "@/components/Card";
import { DataTable, type ColumnDef } from "@/components/DataTable";
import { MonoId } from "@/components/MonoId";
import { StatusBadge } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api";
import type {
  ArtifactRegistryItem,
  DataflowEdge,
  DataflowNode,
} from "@/lib/types";
import { cn } from "@/lib/utils";

// Fixed coordinates for M0..M8 in a clean 2-row architecture diagram (viewBox 0 0 920 260)
const NODE_POSITIONS: Record<string, { x: number; y: number }> = {
  M0: { x: 20, y: 24 },
  M1: { x: 200, y: 24 },
  M2: { x: 380, y: 24 },
  M3: { x: 560, y: 24 },
  M4: { x: 740, y: 24 },
  M5: { x: 200, y: 156 },
  M6: { x: 380, y: 156 },
  M7: { x: 560, y: 156 },
  M8: { x: 740, y: 156 },
};

const NODE_W = 156;
const NODE_H = 66;

function fileIcon(name: string) {
  if (name.endsWith(".parquet")) return FileSpreadsheet;
  if (name.endsWith(".json")) return FileJson;
  if (name.endsWith(".md")) return FileText;
  return FileCode2;
}

function DataflowDiagram({
  nodes,
  edges,
  selectedArtifact,
  onSelectModule,
}: {
  nodes: DataflowNode[];
  edges: DataflowEdge[];
  selectedArtifact: ArtifactRegistryItem | null;
  onSelectModule: (moduleId: string) => void;
}) {
  const producer = selectedArtifact?.producer ?? null;
  const consumers = useMemo(
    () => new Set(selectedArtifact?.consumers ?? []),
    [selectedArtifact]
  );

  // Deduplicate visual edges between the same (source, target) pair while tracking highlight
  const renderedEdges = useMemo(() => {
    const byPair = new Map<
      string,
      { source: string; target: string; highlighted: boolean; artifacts: string[] }
    >();
    for (const e of edges) {
      if (e.source === e.target) continue;
      const key = `${e.source}->${e.target}`;
      const isMatch =
        selectedArtifact !== null &&
        (e.artifact === selectedArtifact.name ||
          (e.source === selectedArtifact.producer &&
            selectedArtifact.consumers.includes(e.target)));

      const existing = byPair.get(key);
      if (!existing) {
        byPair.set(key, {
          source: e.source,
          target: e.target,
          highlighted: isMatch,
          artifacts: [e.artifact],
        });
      } else {
        existing.highlighted = existing.highlighted || isMatch;
        if (!existing.artifacts.includes(e.artifact)) {
          existing.artifacts.push(e.artifact);
        }
      }
    }

    // Ensure every (producer -> consumer) link for the selected artifact is drawn even if not in static edges
    if (selectedArtifact) {
      for (const target of selectedArtifact.consumers) {
        if (target === selectedArtifact.producer) continue;
        const key = `${selectedArtifact.producer}->${target}`;
        if (!byPair.has(key)) {
          byPair.set(key, {
            source: selectedArtifact.producer,
            target,
            highlighted: true,
            artifacts: [selectedArtifact.name],
          });
        }
      }
    }

    return Array.from(byPair.values()).sort(
      (a, b) => Number(a.highlighted) - Number(b.highlighted)
    );
  }, [edges, selectedArtifact]);

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox="0 0 920 248"
        className="h-auto min-w-[720px] w-full select-none"
        role="img"
        aria-label="SynthGuard M0 to M8 module dataflow diagram"
      >
        <defs>
          <marker
            id="arrow-muted"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="hsl(var(--border))" />
          </marker>
          <marker
            id="arrow-active"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="hsl(var(--primary))" />
          </marker>
        </defs>

        {/* Edges */}
        {renderedEdges.map((edge) => {
          const s = NODE_POSITIONS[edge.source];
          const t = NODE_POSITIONS[edge.target];
          if (!s || !t) return null;

          const sCx = s.x + NODE_W / 2;
          const sCy = s.y + NODE_H / 2;
          const tCx = t.x + NODE_W / 2;
          const tCy = t.y + NODE_H / 2;

          let x1 = sCx;
          let y1 = sCy;
          let x2 = tCx;
          let y2 = tCy;

          if (Math.abs(s.y - t.y) < 10) {
            // Same row
            x1 = s.x < t.x ? s.x + NODE_W : s.x;
            x2 = s.x < t.x ? t.x : t.x + NODE_W;
          } else if (s.y < t.y) {
            // Top row -> bottom row
            y1 = s.y + NODE_H;
            y2 = t.y;
          } else {
            // Bottom row -> top row
            y1 = s.y;
            y2 = t.y + NODE_H;
          }

          const midY = (y1 + y2) / 2;
          const pathD =
            Math.abs(s.y - t.y) < 10
              ? `M ${x1} ${y1} L ${x2} ${y2}`
              : `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;

          const dimmed = selectedArtifact !== null && !edge.highlighted;

          return (
            <path
              key={`${edge.source}->${edge.target}`}
              d={pathD}
              fill="none"
              stroke={
                edge.highlighted
                  ? "hsl(var(--primary))"
                  : "hsl(var(--border))"
              }
              strokeWidth={edge.highlighted ? 2.5 : 1.25}
              strokeOpacity={dimmed ? 0.35 : 1}
              markerEnd={
                edge.highlighted ? "url(#arrow-active)" : "url(#arrow-muted)"
              }
            >
              <title>{`${edge.source} → ${edge.target}: ${edge.artifacts.join(", ")}`}</title>
            </path>
          );
        })}

        {/* Nodes */}
        {nodes.map((node) => {
          const pos = NODE_POSITIONS[node.id];
          if (!pos) return null;

          const isProducer = producer === node.id;
          const isConsumer = consumers.has(node.id);
          const dimmed =
            selectedArtifact !== null && !isProducer && !isConsumer;

          return (
            <g
              key={node.id}
              transform={`translate(${pos.x}, ${pos.y})`}
              onClick={() => onSelectModule(node.id)}
              className="cursor-pointer"
              opacity={dimmed ? 0.45 : 1}
            >
              <title>{`${node.id} — ${node.name}: ${node.description}`}</title>
              <rect
                width={NODE_W}
                height={NODE_H}
                rx={8}
                fill={
                  isProducer
                    ? "hsl(var(--primary))"
                    : isConsumer
                      ? "hsl(var(--accent))"
                      : "hsl(var(--card))"
                }
                stroke={
                  isProducer || isConsumer
                    ? "hsl(var(--primary))"
                    : "hsl(var(--border))"
                }
                strokeWidth={isProducer ? 2 : isConsumer ? 1.75 : 1}
              />
              <text
                x={12}
                y={22}
                fontSize={11}
                fontWeight={600}
                fontFamily='"IBM Plex Mono", monospace'
                fill={
                  isProducer
                    ? "hsl(var(--primary-foreground))"
                    : isConsumer
                      ? "hsl(var(--accent-foreground))"
                      : "hsl(var(--primary))"
                }
              >
                {node.id}
                {isProducer ? " · producer" : isConsumer ? " · consumer" : ""}
              </text>
              <text
                x={12}
                y={42}
                fontSize={11.5}
                fontWeight={500}
                fontFamily='"IBM Plex Sans", sans-serif'
                fill={
                  isProducer
                    ? "hsl(var(--primary-foreground))"
                    : "hsl(var(--foreground))"
                }
              >
                {node.name.length > 20
                  ? `${node.name.slice(0, 19)}…`
                  : node.name}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function ArtifactsPage() {
  const { id } = useParams<{ id: string }>();
  const runId = id ?? "";
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedFile = searchParams.get("file");

  const dataflowQuery = useQuery({
    queryKey: ["dataflow"],
    queryFn: api.dataflow,
  });

  const registryQuery = useQuery({
    queryKey: ["run-artifacts", runId],
    queryFn: () => api.getRunArtifacts(runId),
    enabled: Boolean(runId),
    refetchInterval: (query) => {
      const arts = query.state.data?.artifacts;
      if (!arts) return 1500;
      return arts.every((a) => a.available) ? false : 1500;
    },
  });

  const artifacts = registryQuery.data?.artifacts ?? [];

  const selectedArtifact = useMemo(() => {
    if (artifacts.length === 0) return null;
    if (requestedFile) {
      const match = artifacts.find((a) => a.name === requestedFile);
      if (match) return match;
    }
    return artifacts[0];
  }, [artifacts, requestedFile]);

  // Sync URL ?file= when defaulting to the first artifact
  useEffect(() => {
    if (selectedArtifact && requestedFile !== selectedArtifact.name) {
      setSearchParams({ file: selectedArtifact.name }, { replace: true });
    }
  }, [selectedArtifact, requestedFile, setSearchParams]);

  const contentQuery = useQuery({
    queryKey: ["artifact-preview", runId, selectedArtifact?.name],
    queryFn: () =>
      api.getRunArtifact(runId, selectedArtifact!.name, {
        page: 1,
        page_size: 25,
      }),
    enabled: Boolean(runId) && Boolean(selectedArtifact),
    retry: false,
    refetchInterval: (query) => {
      const err = query.state.error;
      if (err instanceof ApiError && err.status === 409) return 1500;
      return false;
    },
  });

  const previewTableColumns: ColumnDef<Record<string, unknown>>[] = useMemo(() => {
    if (contentQuery.data?.kind !== "table") return [];
    const sample = contentQuery.data.rows[0] ?? {};
    return contentQuery.data.columns.map((col) => {
      const val = sample[col];
      const isNum = typeof val === "number";
      const isId =
        col.endsWith("_id") || col === "proto" || col === "method_version";
      return {
        key: col,
        header: col,
        numeric: isNum,
        mono: isId,
        render: isNum
          ? (row) => {
              const v = row[col];
              if (typeof v !== "number") return String(v ?? "—");
              return Number.isInteger(v) ? v.toLocaleString() : v.toFixed(4);
            }
          : undefined,
      };
    });
  }, [contentQuery.data]);

  const handleSelectArtifact = (name: string) => {
    setSearchParams({ file: name });
  };

  const handleSelectModule = (moduleId: string) => {
    const firstByModule = artifacts.find((a) => a.producer === moduleId);
    if (firstByModule) {
      handleSelectArtifact(firstByModule.name);
    }
  };

  if (registryQuery.isLoading) {
    return (
      <div className="flex items-center gap-2 py-12 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        <span>Loading artifact registry...</span>
      </div>
    );
  }

  if (registryQuery.isError) {
    return (
      <Card title="Unable to load artifacts">
        <div className="flex items-center gap-2 text-sm text-status-danger">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {(registryQuery.error as Error).message ||
              "Failed to load artifact registry."}
          </span>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          Artifact explorer
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Inspect run files, SHA-256 checksums, previews, and producer-to-consumer
          dataflow across M0–M8.
        </p>
      </div>

      {/* Above: M0-M8 dataflow diagram */}
      <Card
        title="Pipeline dataflow (M0–M8)"
        description={
          selectedArtifact
            ? `Highlighting ${selectedArtifact.name}: ${selectedArtifact.producer} → ${
                selectedArtifact.consumers.length > 0
                  ? selectedArtifact.consumers.join(", ")
                  : "terminal output"
              }`
            : "Select an artifact below or click a module node to highlight its dataflow."
        }
        action={
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-primary" />
              Producer
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm border border-primary bg-accent" />
              Consumer
            </span>
          </div>
        }
      >
        {dataflowQuery.data ? (
          <DataflowDiagram
            nodes={dataflowQuery.data.nodes}
            edges={dataflowQuery.data.edges}
            selectedArtifact={selectedArtifact}
            onSelectModule={handleSelectModule}
          />
        ) : (
          <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            <span>Loading dataflow graph...</span>
          </div>
        )}
      </Card>

      {/* Left: file tree, Right: artifact details & preview */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card
          className="lg:col-span-4"
          title="Run folder"
          description={`${artifacts.length} registered artifacts`}
        >
          <ul className="space-y-1">
            {artifacts.map((art) => {
              const Icon = fileIcon(art.name);
              const active = selectedArtifact?.name === art.name;
              return (
                <li key={art.name}>
                  <button
                    type="button"
                    onClick={() => handleSelectArtifact(art.name)}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 rounded-md border px-2.5 py-2 text-left transition-colors",
                      active
                        ? "border-primary bg-accent/70 text-foreground"
                        : "border-transparent hover:bg-muted/60 text-foreground"
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <Icon
                        className="h-4 w-4 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <span className="truncate font-mono text-xs">
                        {art.name}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] font-medium text-muted-foreground">
                        {art.producer}
                      </span>
                      {art.available ? (
                        <CheckCircle2
                          className="h-3.5 w-3.5 text-status-success"
                          aria-label="Available"
                        />
                      ) : (
                        <Clock
                          className="h-3.5 w-3.5 text-status-neutral"
                          aria-label="Pending"
                        />
                      )}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </Card>

        <div className="space-y-6 lg:col-span-8">
          {selectedArtifact && (
            <>
              <Card
                title={selectedArtifact.name}
                description={`Available after stage ${selectedArtifact.available_after_stage}`}
                action={
                  selectedArtifact.available ? (
                    <a
                      href={api.artifactDownloadUrl(
                        runId,
                        selectedArtifact.name
                      )}
                      download={selectedArtifact.name}
                    >
                      <Button type="button" variant="default" size="sm">
                        <Download className="h-4 w-4" aria-hidden="true" />
                        <span>Download</span>
                      </Button>
                    </a>
                  ) : (
                    <Button type="button" variant="default" size="sm" disabled>
                      <Download className="h-4 w-4" aria-hidden="true" />
                      <span>Download</span>
                    </Button>
                  )
                }
              >
                <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
                  <div>
                    <dt className="text-xs text-muted-foreground">Producer</dt>
                    <dd className="mt-0.5">
                      <MonoId value={selectedArtifact.producer} />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Consumers</dt>
                    <dd className="mt-0.5 flex flex-wrap gap-1">
                      {selectedArtifact.consumers.length > 0 ? (
                        selectedArtifact.consumers.map((c) => (
                          <MonoId key={c} value={c} />
                        ))
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          None
                        </span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Rows</dt>
                    <dd className="mt-0.5 font-mono tabular-nums">
                      {selectedArtifact.rows !== null
                        ? selectedArtifact.rows.toLocaleString()
                        : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Status</dt>
                    <dd className="mt-0.5">
                      <StatusBadge
                        status={
                          selectedArtifact.available ? "complete" : "pending"
                        }
                        label={
                          selectedArtifact.available ? "Available" : "Pending"
                        }
                      />
                    </dd>
                  </div>
                  <div className="col-span-2 sm:col-span-4">
                    <dt className="text-xs text-muted-foreground">
                      SHA-256 checksum
                    </dt>
                    <dd className="mt-0.5 break-all font-mono text-xs text-foreground">
                      {selectedArtifact.checksum}
                    </dd>
                  </div>
                  {selectedArtifact.columns.length > 0 && (
                    <div className="col-span-2 sm:col-span-4">
                      <dt className="text-xs text-muted-foreground">
                        Columns / top-level keys
                      </dt>
                      <dd className="mt-1 flex flex-wrap gap-1.5">
                        {selectedArtifact.columns.map((col) => (
                          <MonoId key={col} value={col} />
                        ))}
                      </dd>
                    </div>
                  )}
                </dl>
              </Card>

              <Card
                title="Preview"
                description={
                  contentQuery.data?.kind === "table"
                    ? `Showing first ${contentQuery.data.rows.length} of ${contentQuery.data.total.toLocaleString()} rows.`
                    : "Rendered directly from the backend artifact endpoint."
                }
              >
                {contentQuery.isLoading ? (
                  <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                    <span>Loading preview...</span>
                  </div>
                ) : contentQuery.isError ? (
                  contentQuery.error instanceof ApiError &&
                  contentQuery.error.status === 409 ? (
                    <div className="flex items-start gap-3 py-2 text-sm">
                      <Clock
                        className="mt-0.5 h-5 w-5 shrink-0 text-status-info"
                        aria-hidden="true"
                      />
                      <div className="space-y-1.5">
                        <p className="font-medium text-foreground">
                          Artifact not ready yet
                        </p>
                        <p className="text-muted-foreground">
                          {contentQuery.error.message}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Checking automatically every 1.5 seconds, or watch
                          progress on the{" "}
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
                  ) : (
                    <div className="flex items-center gap-2 text-sm text-status-danger">
                      <AlertCircle
                        className="h-4 w-4 shrink-0"
                        aria-hidden="true"
                      />
                      <span>
                        {(contentQuery.error as Error).message ||
                          "Failed to load preview."}
                      </span>
                    </div>
                  )
                ) : contentQuery.data?.kind === "table" ? (
                  <DataTable
                    columns={previewTableColumns}
                    rows={contentQuery.data.rows}
                    emptyMessage="This table has 0 rows."
                  />
                ) : contentQuery.data?.kind === "json" ? (
                  <pre className="max-h-[420px] overflow-auto rounded-md border border-border bg-muted/60 p-4 font-mono text-xs leading-relaxed text-foreground">
                    {JSON.stringify(contentQuery.data.data, null, 2)}
                  </pre>
                ) : contentQuery.data?.kind === "text" ? (
                  <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap rounded-md border border-border bg-muted/60 p-4 font-mono text-xs leading-relaxed text-foreground">
                    {contentQuery.data.content}
                  </pre>
                ) : null}
              </Card>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
