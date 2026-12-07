export type ClassName = "Analysis" | "Backdoor" | "Shellcode" | "Worms";
export type GeneratorName = "CTGAN" | "TVAE";
export type BaselineName = "uniform_subsampling" | "noise" | "dp";
export type StageState = "pending" | "running" | "completed";
export type ReleaseStatus = "complete" | "underfilled";

export interface RunConfig {
  dataset: "UNSW-NB15";
  generator: GeneratorName;
  quotas: Record<ClassName, number>;
  tau: number;
  max_attempts: number;
  seed: number;
  baselines: BaselineName[];
  demo_speed: number;
}

export interface CreateRunRequest extends Partial<RunConfig> {
  preset?: string;
}

export interface HealthResponse {
  status: string;
  simulated: true;
}

export interface PresetItem {
  name: string;
  label: string;
  description: string;
  config: RunConfig;
}

export interface PresetsResponse {
  presets: PresetItem[];
  simulated: true;
}

export interface DataflowNode {
  id: string;
  name: string;
  description: string;
}

export interface DataflowEdge {
  source: string;
  target: string;
  artifact: string;
}

export interface DataflowResponse {
  nodes: DataflowNode[];
  edges: DataflowEdge[];
  simulated: true;
}

export interface CreateRunResponse {
  run_id: string;
  simulated: true;
}

export interface RunListItem {
  run_id: string;
  created_at: string;
  dataset: string;
  generator: GeneratorName;
  status: ReleaseStatus;
  accepted: number;
  target: number;
  tau: number;
  seed: number;
  mode: "simulated";
  simulated: true;
}

export interface RunListResponse {
  runs: RunListItem[];
  simulated: true;
}

export interface PerClassReleaseSummary {
  target: number;
  accepted: number;
  dropped_slots: number;
  regenerated_attempts: number;
  fill_rate: number;
  mean_released_risk: number | null;
  status: ReleaseStatus;
}

export interface ReleaseSummary {
  target: number;
  accepted: number;
  dropped_slots: number;
  regenerated_attempts: number;
  total_candidates: number;
  fill_rate: number;
  tau: number;
  max_attempts: number;
  status: ReleaseStatus;
  per_class: Record<ClassName, PerClassReleaseSummary>;
  simulated: true;
}

export interface StageItem {
  id: string;
  label: string;
  module: string;
  status: StageState;
  start_offset_s: number;
  end_offset_s: number;
  duration_s: number;
}

export interface RunStatusResponse {
  run_id: string;
  elapsed_s: number;
  total_duration_s: number;
  overall_status: "running" | "completed";
  progress: number;
  stages: StageItem[];
  logs: string[];
  simulated: true;
}

export interface RunManifest {
  run_id: string;
  config_hash: string;
  dataset: string;
  generator: GeneratorName;
  demo_speed: number;
  dataset_fingerprints: Record<string, string>;
  git_commit: string;
  dependencies: Record<string, string>;
  seeds: Record<string, number>;
  created_at: string;
  mode: "simulated";
  simulated: true;
  summary: ReleaseSummary;
}

export interface RunDetailResponse {
  run_id: string;
  manifest: RunManifest;
  config: RunConfig;
  stage_status: Omit<RunStatusResponse, "progress">;
  simulated: true;
}

export interface ArtifactRegistryItem {
  name: string;
  producer: string;
  consumers: string[];
  columns: string[];
  rows: number | null;
  row_count: number | null;
  checksum: string;
  available_after_stage: string;
  available: boolean;
}

export interface ArtifactRegistryResponse {
  run_id: string;
  artifacts: ArtifactRegistryItem[];
  simulated: true;
}

export interface ArtifactTableResponse<T = Record<string, unknown>> {
  run_id: string;
  name: string;
  kind: "table";
  columns: string[];
  rows: T[];
  total: number;
  page: number;
  page_size: number;
  checksum: string;
  simulated: true;
}

export interface ArtifactJsonResponse<T = Record<string, unknown>> {
  run_id: string;
  name: string;
  kind: "json";
  data: T;
  checksum: string;
  simulated: true;
}

export interface ArtifactTextResponse {
  run_id: string;
  name: string;
  kind: "text";
  content: string;
  data?: Record<string, unknown>;
  checksum: string;
  simulated: true;
}

export type ArtifactContentResponse =
  | ArtifactTableResponse
  | ArtifactJsonResponse
  | ArtifactTextResponse;

export interface RiskHistogramBin {
  bin_start: number;
  bin_end: number;
  candidate_count: number;
  released_count: number;
}

export interface WhatIfResponse {
  tau: number;
  summary: ReleaseSummary;
  risk_histogram: RiskHistogramBin[];
  recalculated_not_saved: true;
  simulated: true;
}

export interface ConfidenceInterval {
  low: number;
  high: number;
}

export interface PrivacyMetricEntry {
  n_holdout: number;
  mean_released_risk: number;
  tpr_at_1pct_fpr: number;
  tpr_at_5pct_fpr: number;
  intervals: {
    tpr_at_1pct_fpr: ConfidenceInterval;
    tpr_at_5pct_fpr: ConfidenceInterval;
  };
  roc_auc: number;
  attack_advantage: number;
}

export interface PrivacyMetrics {
  per_class: Record<ClassName, PrivacyMetricEntry>;
  overall: PrivacyMetricEntry;
  limits_statement: string;
  simulated: true;
}

export interface UtilityRegimeMetrics {
  status: "implemented";
  macro_f1: number;
  per_class_recall: Record<ClassName, number>;
  rare_class_pr_auc: number;
}

export interface NotImplementedRegime {
  status: "not_implemented";
  status_label: string;
}

export interface FidelityMetrics {
  distribution_similarity: number;
  correlation_preservation: number;
  distance_to_closest_record: {
    mean: number;
    median: number;
    p05: number;
  };
  released_row_count: number;
}

export interface UtilityMetrics {
  real_only: UtilityRegimeMetrics;
  synthetic_only: UtilityRegimeMetrics;
  augmented: UtilityRegimeMetrics;
  baselines: Record<string, UtilityRegimeMetrics | NotImplementedRegime>;
  fidelity: FidelityMetrics;
  simulated: true;
}

export interface SplitManifest {
  dataset: string;
  per_class: Record<
    ClassName,
    { total: number; D_G: number; D_S: number; D_H: number }
  >;
  totals: { total: number; D_G: number; D_S: number; D_H: number };
  IDS_TEST: number;
  hash_overlap: number;
  dh_access_log: Array<{
    stage: string;
    purpose: string;
    records_exposed: number;
  }>;
  simulated: true;
}

export interface BaselineManifestMethod {
  method_id: BaselineName;
  display_name: string;
  status: "implemented" | "not_implemented";
  status_label: string;
  target_size: number | null;
  row_count: number;
  has_data: boolean;
  configuration: Record<string, unknown>;
  per_class_counts: Record<string, number>;
}

export interface BaselineManifest {
  released_count: number;
  requested_target_size: number;
  underfilled: boolean;
  matched_size_reason: string;
  methods: BaselineManifestMethod[];
  simulated: true;
}

export interface AggregatedMetrics {
  run_id: string;
  release_summary: ReleaseSummary;
  privacy: PrivacyMetrics;
  utility: UtilityMetrics;
  baselines: BaselineManifest;
  limits_statement: string;
  simulated: true;
}

export interface ScorecardResponse {
  run_id: string;
  metrics: AggregatedMetrics;
  scorecard_md: string;
  limits_statement: string;
  simulated: true;
}
