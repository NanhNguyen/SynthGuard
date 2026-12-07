import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Check,
  Copy,
  Info,
  Loader2,
  Play,
  Terminal,
} from "lucide-react";

import { Card } from "@/components/Card";
import { DataTable, type ColumnDef } from "@/components/DataTable";
import { MonoId } from "@/components/MonoId";
import { StatusBadge } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api";
import type {
  BaselineName,
  ClassName,
  GeneratorName,
  PresetItem,
  RunConfig,
  RunListItem,
} from "@/lib/types";
import { cn } from "@/lib/utils";

const CLASSES: ClassName[] = ["Analysis", "Backdoor", "Shellcode", "Worms"];

const BASELINE_OPTIONS: Array<{
  id: BaselineName;
  label: string;
  description: string;
  tooltip?: string;
}> = [
  {
    id: "uniform_subsampling",
    label: "Uniform subsampling",
    description: "Draws from D_G trimmed to the released count.",
  },
  {
    id: "noise",
    label: "Noise-based control",
    description: "Gaussian feature perturbation at matched size.",
  },
  {
    id: "dp",
    label: "Differentially private (DP)",
    description: "Marked not implemented in v1.",
    tooltip: "Not implemented in v1. Selecting this marks DP as 'Not implemented' in the run.",
  },
];

interface ValidationIssue {
  loc?: Array<string | number>;
  msg?: string;
}

function parseApiValidationErrors(err: unknown): {
  banner: string | null;
  fields: Record<string, string>;
} {
  if (!(err instanceof ApiError)) {
    return {
      banner: err instanceof Error ? err.message : "Failed to start run.",
      fields: {},
    };
  }

  const fields: Record<string, string> = {};
  if (Array.isArray(err.detail)) {
    const messages: string[] = [];
    for (const raw of err.detail as ValidationIssue[]) {
      const loc = raw.loc ?? [];
      const key = loc.map(String).join(".");
      const msg = raw.msg ?? "Invalid value";
      if (key) {
        fields[key] = msg;
      }
      messages.push(key ? `${key}: ${msg}` : msg);
    }
    return {
      banner: messages.join(" • ") || err.message,
      fields,
    };
  }

  return {
    banner: typeof err.detail === "string" ? err.detail : err.message,
    fields,
  };
}

function formatConfigYaml(config: RunConfig): string {
  const baselineLines =
    config.baselines.length > 0
      ? config.baselines.map((b) => `  - ${b}`).join("\n")
      : "  []";

  return [
    `dataset: ${config.dataset}`,
    `generator: ${config.generator}`,
    `quotas:`,
    `  Analysis: ${config.quotas.Analysis}`,
    `  Backdoor: ${config.quotas.Backdoor}`,
    `  Shellcode: ${config.quotas.Shellcode}`,
    `  Worms: ${config.quotas.Worms}`,
    `tau: ${config.tau}`,
    `max_attempts: ${config.max_attempts}`,
    `seed: ${config.seed}`,
    `baselines:`,
    baselineLines,
    `demo_speed: ${config.demo_speed}`,
  ].join("\n");
}

function formatTimestamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

export function LauncherPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [form, setForm] = useState<RunConfig | null>(null);
  const [selectedPreset, setSelectedPreset] = useState<string | null>(null);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const presetsQuery = useQuery({
    queryKey: ["presets"],
    queryFn: api.presets,
  });

  const runsQuery = useQuery({
    queryKey: ["runs"],
    queryFn: api.listRuns,
  });

  // Populate initial form state from API's "typical" preset (no hand-typed defaults)
  useEffect(() => {
    if (!form && presetsQuery.data?.presets.length) {
      const typical =
        presetsQuery.data.presets.find((p) => p.name === "typical") ??
        presetsQuery.data.presets[0];
      setForm(structuredClone(typical.config));
      setSelectedPreset(typical.name);
    }
  }, [form, presetsQuery.data]);

  const startRunMutation = useMutation({
    mutationFn: (payload: RunConfig) => api.createRun(payload),
    onSuccess: (res) => {
      setErrorBanner(null);
      setFieldErrors({});
      queryClient.invalidateQueries({ queryKey: ["runs"] });
      navigate(`/runs/${res.run_id}`);
    },
    onError: (err) => {
      const parsed = parseApiValidationErrors(err);
      setErrorBanner(parsed.banner);
      setFieldErrors(parsed.fields);
    },
  });

  const handleSelectPreset = (preset: PresetItem) => {
    setForm(structuredClone(preset.config));
    setSelectedPreset(preset.name);
    setErrorBanner(null);
    setFieldErrors({});
  };

  const updateForm = <K extends keyof RunConfig>(key: K, value: RunConfig[K]) => {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
    setSelectedPreset(null);
  };

  const updateQuota = (cls: ClassName, raw: string) => {
    const parsed = raw === "" ? 0 : Number.parseInt(raw, 10);
    setForm((prev) =>
      prev
        ? {
            ...prev,
            quotas: {
              ...prev.quotas,
              [cls]: Number.isNaN(parsed) ? 0 : parsed,
            },
          }
        : prev
    );
    setSelectedPreset(null);
  };

  const toggleBaseline = (id: BaselineName) => {
    setForm((prev) => {
      if (!prev) return prev;
      const exists = prev.baselines.includes(id);
      const next = exists
        ? prev.baselines.filter((b) => b !== id)
        : [...prev.baselines, id];
      return { ...prev, baselines: next };
    });
    setSelectedPreset(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setErrorBanner(null);
    setFieldErrors({});
    startRunMutation.mutate(form);
  };

  const handleCopyCommand = async () => {
    try {
      await navigator.clipboard.writeText("synthguard run --config config.yaml");
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const yamlPreview = useMemo(() => (form ? formatConfigYaml(form) : ""), [form]);

  const runColumns: ColumnDef<RunListItem>[] = useMemo(
    () => [
      {
        key: "run_id",
        header: "Run ID",
        render: (row) => (
          <Link
            to={`/runs/${row.run_id}`}
            className="hover:underline focus:underline"
          >
            <MonoId value={row.run_id} />
          </Link>
        ),
      },
      {
        key: "generator",
        header: "Generator",
      },
      {
        key: "tau",
        header: "tau",
        numeric: true,
        render: (row) => Number(row.tau).toFixed(2),
      },
      {
        key: "accepted",
        header: "Released / N'",
        numeric: true,
        render: (row) =>
          `${Number(row.accepted).toLocaleString()} / ${Number(row.target).toLocaleString()}`,
      },
      {
        key: "seed",
        header: "Seed",
        numeric: true,
        mono: true,
      },
      {
        key: "status",
        header: "Release status",
        render: (row) => (
          <StatusBadge
            status={row.status === "complete" ? "complete" : "underfilled"}
          />
        ),
      },
      {
        key: "created_at",
        header: "Created",
        render: (row) => (
          <span className="text-xs text-muted-foreground">
            {formatTimestamp(row.created_at)}
          </span>
        ),
      },
    ],
    []
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          Run launcher
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Configure a simulated SynthGuard experiment run on UNSW-NB15 rare
          attack classes, or start from a preset.
        </p>
      </div>

      {/* Presets bar */}
      <Card
        title="Presets"
        description="Load a saved configuration from the backend API."
      >
        {presetsQuery.isLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            <span>Loading presets from API...</span>
          </div>
        ) : presetsQuery.isError ? (
          <div className="flex items-center gap-2 text-sm text-status-danger">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Unable to load presets from {api.baseUrl}. Ensure the FastAPI
              backend is running.
            </span>
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-3">
            {presetsQuery.data?.presets.map((preset) => {
              const active = selectedPreset === preset.name;
              return (
                <button
                  key={preset.name}
                  type="button"
                  onClick={() => handleSelectPreset(preset)}
                  className={cn(
                    "flex flex-col items-start rounded-md border p-3.5 text-left transition-colors",
                    active
                      ? "border-primary bg-accent/60"
                      : "border-border bg-background hover:bg-muted/50"
                  )}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="text-sm font-medium text-foreground">
                      {preset.label}
                    </span>
                    <MonoId value={`tau=${preset.config.tau}`} />
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                    {preset.description}
                  </p>
                </button>
              );
            })}
          </div>
        )}
      </Card>

      {/* Main form + YAML side panel */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <Card
            title="Run configuration"
            description="Mirrors config.yaml for M0 orchestration."
          >
            {!form ? (
              <div className="py-8 text-center text-sm text-muted-foreground">
                Waiting for preset defaults from API...
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-5" noValidate>
                {/* Generator */}
                <div className="space-y-1.5">
                  <label className="block text-sm font-medium text-foreground">
                    Generator
                  </label>
                  <div className="inline-flex rounded-md border border-input bg-muted/40 p-0.5">
                    {(["CTGAN", "TVAE"] as GeneratorName[]).map((gen) => (
                      <button
                        key={gen}
                        type="button"
                        onClick={() => updateForm("generator", gen)}
                        className={cn(
                          "rounded px-4 py-1.5 text-sm font-medium transition-colors",
                          form.generator === gen
                            ? "bg-card text-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {gen}
                      </button>
                    ))}
                  </div>
                  {fieldErrors["generator"] && (
                    <p className="text-xs text-status-danger">
                      {fieldErrors["generator"]}
                    </p>
                  )}
                </div>

                {/* Class quotas */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-sm font-medium text-foreground">
                      Class quotas (target size N&apos;)
                    </label>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      N&apos; ={" "}
                      {(
                        form.quotas.Analysis +
                        form.quotas.Backdoor +
                        form.quotas.Shellcode +
                        form.quotas.Worms
                      ).toLocaleString()}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {CLASSES.map((cls) => {
                      const errMsg =
                        fieldErrors[`quotas.${cls}`] ?? fieldErrors["quotas"];
                      return (
                        <div key={cls} className="space-y-1">
                          <label
                            htmlFor={`quota-${cls}`}
                            className="block text-xs font-medium text-muted-foreground"
                          >
                            {cls}
                          </label>
                          <input
                            id={`quota-${cls}`}
                            type="number"
                            value={form.quotas[cls]}
                            onChange={(e) => updateQuota(cls, e.target.value)}
                            className="w-full rounded-md border border-input bg-background px-3 py-1.5 text-right text-sm tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                          />
                          {errMsg && (
                            <p className="text-xs text-status-danger">
                              {errMsg}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* tau slider */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="tau-slider"
                      className="text-sm font-medium text-foreground"
                    >
                      Risk threshold (tau)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="tau-number"
                        type="number"
                        step="0.01"
                        value={form.tau}
                        onChange={(e) => {
                          const v = Number.parseFloat(e.target.value);
                          updateForm("tau", Number.isNaN(v) ? 0 : v);
                        }}
                        className="w-20 rounded-md border border-input bg-background px-2 py-1 text-right font-mono text-xs tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                    </div>
                  </div>
                  <input
                    id="tau-slider"
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={Math.min(1, Math.max(0, form.tau))}
                    onChange={(e) =>
                      updateForm("tau", Number.parseFloat(e.target.value))
                    }
                    className="w-full accent-primary"
                  />
                  <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
                    <span>0.00 (strict)</span>
                    <span>0.50</span>
                    <span>1.00 (permissive)</span>
                  </div>
                  {fieldErrors["tau"] && (
                    <p className="text-xs text-status-danger">
                      {fieldErrors["tau"]}
                    </p>
                  )}
                </div>

                {/* max_attempts, seed, demo_speed */}
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1">
                    <label
                      htmlFor="max-attempts"
                      className="block text-sm font-medium text-foreground"
                    >
                      max_attempts
                    </label>
                    <input
                      id="max-attempts"
                      type="number"
                      value={form.max_attempts}
                      onChange={(e) => {
                        const v = Number.parseInt(e.target.value, 10);
                        updateForm("max_attempts", Number.isNaN(v) ? 1 : v);
                      }}
                      className="w-full rounded-md border border-input bg-background px-3 py-1.5 text-right text-sm tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                    <p className="text-xs text-muted-foreground">Range: 1–10</p>
                    {fieldErrors["max_attempts"] && (
                      <p className="text-xs text-status-danger">
                        {fieldErrors["max_attempts"]}
                      </p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="seed"
                      className="block text-sm font-medium text-foreground"
                    >
                      Seed
                    </label>
                    <input
                      id="seed"
                      type="number"
                      value={form.seed}
                      onChange={(e) => {
                        const v = Number.parseInt(e.target.value, 10);
                        updateForm("seed", Number.isNaN(v) ? 0 : v);
                      }}
                      className="w-full rounded-md border border-input bg-background px-3 py-1.5 text-right font-mono text-sm tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                    <p className="text-xs text-muted-foreground">
                      Deterministic RNG
                    </p>
                    {fieldErrors["seed"] && (
                      <p className="text-xs text-status-danger">
                        {fieldErrors["seed"]}
                      </p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="demo-speed"
                      className="block text-sm font-medium text-foreground"
                    >
                      Demo speed
                    </label>
                    <input
                      id="demo-speed"
                      type="number"
                      step="0.5"
                      value={form.demo_speed}
                      onChange={(e) => {
                        const v = Number.parseFloat(e.target.value);
                        updateForm("demo_speed", Number.isNaN(v) ? 0 : v);
                      }}
                      className="w-full rounded-md border border-input bg-background px-3 py-1.5 text-right text-sm tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                    <p className="text-xs text-muted-foreground">
                      0 = instant, 1 = normal
                    </p>
                    {fieldErrors["demo_speed"] && (
                      <p className="text-xs text-status-danger">
                        {fieldErrors["demo_speed"]}
                      </p>
                    )}
                  </div>
                </div>

                {/* Baselines */}
                <div className="space-y-2">
                  <span className="block text-sm font-medium text-foreground">
                    Baselines
                  </span>
                  <div className="space-y-2">
                    {BASELINE_OPTIONS.map((opt) => {
                      const checked = form.baselines.includes(opt.id);
                      return (
                        <label
                          key={opt.id}
                          title={opt.tooltip}
                          className="flex cursor-pointer items-start gap-3 rounded-md border border-border bg-background px-3 py-2.5 transition-colors hover:bg-muted/40"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleBaseline(opt.id)}
                            className="mt-0.5 h-4 w-4 rounded border-input accent-primary"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-medium text-foreground">
                                {opt.label}
                              </span>
                              {opt.id === "dp" && (
                                <span
                                  title={opt.tooltip}
                                  className="inline-flex items-center gap-1 rounded bg-status-neutral-bg px-1.5 py-0.5 text-xs text-status-neutral"
                                >
                                  <Info
                                    className="h-3 w-3"
                                    aria-hidden="true"
                                  />
                                  <span>Not implemented</span>
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-muted-foreground">
                              {opt.description}
                            </p>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>

                {/* Inline API validation error banner */}
                {errorBanner && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-md border border-status-danger/30 bg-status-danger-bg px-3.5 py-2.5 text-xs text-status-danger"
                  >
                    <AlertCircle
                      className="mt-0.5 h-4 w-4 shrink-0"
                      aria-hidden="true"
                    />
                    <span>{errorBanner}</span>
                  </div>
                )}

                {/* Single primary button on the page */}
                <div className="flex items-center justify-end border-t border-border pt-4">
                  <Button
                    type="submit"
                    variant="default"
                    disabled={startRunMutation.isPending}
                  >
                    {startRunMutation.isPending ? (
                      <>
                        <Loader2
                          className="h-4 w-4 animate-spin"
                          aria-hidden="true"
                        />
                        <span>Starting run...</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-4 w-4" aria-hidden="true" />
                        <span>Start run</span>
                      </>
                    )}
                  </Button>
                </div>
              </form>
            )}
          </Card>
        </div>

        {/* Side panel: CLI command + live YAML preview */}
        <div className="space-y-6 lg:col-span-5">
          <Card
            title="Equivalent command"
            description="CLI invocation represented by this run."
            action={
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleCopyCommand}
              >
                {copiedCmd ? (
                  <>
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copy</span>
                  </>
                )}
              </Button>
            }
          >
            <div className="flex items-center gap-2 rounded-md border border-border bg-muted/60 px-3 py-2.5 font-mono text-xs text-foreground">
              <Terminal
                className="h-4 w-4 shrink-0 text-primary"
                aria-hidden="true"
              />
              <code className="overflow-x-auto">
                synthguard run --config config.yaml
              </code>
            </div>
          </Card>

          <Card
            title="config.yaml preview"
            description="Updates live as you edit the form."
          >
            <pre className="overflow-x-auto rounded-md border border-border bg-muted/60 p-3.5 font-mono text-xs leading-relaxed text-foreground">
              {yamlPreview || "# Loading configuration..."}
            </pre>
          </Card>
        </div>
      </div>

      {/* Recent runs */}
      <Card
        title="Recent runs"
        description="Stored simulated runs returned by GET /runs."
      >
        {runsQuery.isLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            <span>Loading recent runs...</span>
          </div>
        ) : runsQuery.isError ? (
          <div className="flex items-center gap-2 text-sm text-status-danger">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Failed to fetch recent runs from the API.</span>
          </div>
        ) : (
          <DataTable
            columns={runColumns}
            rows={runsQuery.data?.runs ?? []}
            rowKey={(r) => r.run_id}
            emptyMessage="No runs yet. Choose a preset and select Start run."
          />
        )}
      </Card>
    </div>
  );
}
