import type {
  ArtifactContentResponse,
  ArtifactRegistryResponse,
  CreateRunRequest,
  CreateRunResponse,
  DataflowResponse,
  HealthResponse,
  PresetsResponse,
  RunDetailResponse,
  RunListResponse,
  RunStatusResponse,
  ScorecardResponse,
  WhatIfResponse,
} from "./types";

const API_BASE_URL = (
  import.meta.env.VITE_API_URL || "http://localhost:8000"
).replace(/\/+$/, "");

export class ApiError extends Error {
  status: number;
  detail: unknown;

  constructor(status: number, message: string, detail?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  if (!res.ok) {
    let detail: unknown = res.statusText;
    try {
      const body = await res.json();
      detail = body.detail ?? body;
    } catch {
      // ignore non-JSON error body
    }
    const message =
      typeof detail === "string"
        ? detail
        : `Request failed with status ${res.status}`;
    throw new ApiError(res.status, message, detail);
  }

  return (await res.json()) as T;
}

export const api = {
  baseUrl: API_BASE_URL,

  health: () => requestJson<HealthResponse>("/health"),

  presets: () => requestJson<PresetsResponse>("/presets"),

  dataflow: () => requestJson<DataflowResponse>("/dataflow"),

  createRun: (payload: CreateRunRequest) =>
    requestJson<CreateRunResponse>("/runs", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listRuns: () => requestJson<RunListResponse>("/runs"),

  getRun: (runId: string) =>
    requestJson<RunDetailResponse>(`/runs/${encodeURIComponent(runId)}`),

  getRunStatus: (runId: string) =>
    requestJson<RunStatusResponse>(
      `/runs/${encodeURIComponent(runId)}/status`
    ),

  getRunArtifacts: (runId: string) =>
    requestJson<ArtifactRegistryResponse>(
      `/runs/${encodeURIComponent(runId)}/artifacts`
    ),

  getRunArtifact: <T = ArtifactContentResponse>(
    runId: string,
    artifactName: string,
    params?: {
      page?: number;
      page_size?: number;
      attack_cat?: string;
      decision?: string;
    }
  ) => {
    const query = new URLSearchParams();
    if (params?.page !== undefined) query.set("page", String(params.page));
    if (params?.page_size !== undefined)
      query.set("page_size", String(params.page_size));
    if (params?.attack_cat) query.set("attack_cat", params.attack_cat);
    if (params?.decision) query.set("decision", params.decision);
    const qs = query.toString();
    return requestJson<T>(
      `/runs/${encodeURIComponent(runId)}/artifacts/${encodeURIComponent(
        artifactName
      )}${qs ? `?${qs}` : ""}`
    );
  },

  artifactDownloadUrl: (runId: string, artifactName: string) =>
    `${API_BASE_URL}/runs/${encodeURIComponent(
      runId
    )}/artifacts/${encodeURIComponent(artifactName)}/download`,

  getWhatIf: (runId: string, tau: number) =>
    requestJson<WhatIfResponse>(
      `/runs/${encodeURIComponent(runId)}/whatif?tau=${encodeURIComponent(
        String(tau)
      )}`
    ),

  getScorecard: (runId: string) =>
    requestJson<ScorecardResponse>(
      `/runs/${encodeURIComponent(runId)}/scorecard`
    ),
};
