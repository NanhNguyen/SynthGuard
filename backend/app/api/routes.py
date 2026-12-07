from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pandas as pd
import yaml
from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, ValidationError

from app.core.artifacts import get_full_artifact_registry
from app.core.config import PRESETS, RunConfig, get_preset
from app.core.metrics import LIMITS_STATEMENT
from app.core.runs import DEFAULT_RUNS_DIR, create_run, list_runs, load_run
from app.core.simulate import simulate_whatif
from app.core.stages import is_stage_completed, stage_status

router = APIRouter()

PRESET_METADATA: dict[str, dict[str, str]] = {
    "typical": {
        "label": "Typical run",
        "description": "Default UNSW-NB15 configuration (CTGAN, N'=1,000, tau=0.42, max_attempts=5).",
    },
    "underfilled_rare_class": {
        "label": "Underfilled rare class",
        "description": "Stricter threshold (tau=0.32, max_attempts=3) causing Worms to end underfilled.",
    },
    "high_threshold": {
        "label": "High threshold",
        "description": "Permissive threshold (tau=0.65) yielding high fill rates and higher mean risk.",
    },
}

DATAFLOW_NODES: list[dict[str, str]] = [
    {"id": "M0", "name": "Orchestration", "description": "Validates config, assigns run_id and seeds, verifies checksums, and writes manifest."},
    {"id": "M1", "name": "Data preparation and splitting", "description": "Splits UNSW-NB15 rare classes into D_G, D_S, and sealed D_H."},
    {"id": "M2", "name": "Synthetic generation", "description": "Fits generator on D_G and produces candidate synthetic records."},
    {"id": "M3", "name": "Per-record risk scoring", "description": "Computes per-candidate empirical risk scores against D_S."},
    {"id": "M4", "name": "Release policy", "description": "Applies tau filter, regeneration retries, and drop policy to produce released data."},
    {"id": "M5", "name": "Baseline controls", "description": "Builds matched-size baselines trimmed to the actually released count."},
    {"id": "M6", "name": "Independent privacy audit", "description": "Evaluates empirical privacy metrics against sealed holdout D_H."},
    {"id": "M7", "name": "IDS utility and fidelity", "description": "Evaluates TRTR, TSTR, augmented, baseline IDS utility and data fidelity."},
    {"id": "M8", "name": "Reporting and scorecard", "description": "Aggregates metrics.json and renders scorecard.md with the limits statement."},
]

DATAFLOW_EDGES: list[dict[str, str]] = [
    {"source": "M0", "target": "M1", "artifact": "config.yaml"},
    {"source": "M0", "target": "M2", "artifact": "config.yaml"},
    {"source": "M0", "target": "M4", "artifact": "config.yaml"},
    {"source": "M0", "target": "M5", "artifact": "config.yaml"},
    {"source": "M0", "target": "M8", "artifact": "manifest.json"},
    {"source": "M1", "target": "M2", "artifact": "split_manifest.json"},
    {"source": "M1", "target": "M5", "artifact": "split_manifest.json"},
    {"source": "M1", "target": "M6", "artifact": "split_manifest.json"},
    {"source": "M2", "target": "M3", "artifact": "candidate_pool.parquet"},
    {"source": "M2", "target": "M4", "artifact": "candidate_pool.parquet"},
    {"source": "M3", "target": "M4", "artifact": "candidate_risk.parquet"},
    {"source": "M4", "target": "M5", "artifact": "released.parquet"},
    {"source": "M4", "target": "M6", "artifact": "released.parquet"},
    {"source": "M4", "target": "M6", "artifact": "released_risk.parquet"},
    {"source": "M4", "target": "M7", "artifact": "released.parquet"},
    {"source": "M4", "target": "M8", "artifact": "attempt_log.parquet"},
    {"source": "M5", "target": "M7", "artifact": "baseline_manifest.json"},
    {"source": "M5", "target": "M7", "artifact": "baseline_uniform_subsampling.parquet"},
    {"source": "M5", "target": "M7", "artifact": "baseline_noise.parquet"},
    {"source": "M6", "target": "M8", "artifact": "privacy_metrics.json"},
    {"source": "M7", "target": "M8", "artifact": "utility_metrics.json"},
    {"source": "M8", "target": "M8", "artifact": "metrics.json"},
    {"source": "M8", "target": "M8", "artifact": "scorecard.md"},
]


class CreateRunPayload(BaseModel):
    """Accepts either a preset name (with optional overrides) or RunConfig fields directly."""

    model_config = ConfigDict(extra="allow")

    preset: str | None = None


def get_runs_dir() -> Path:
    return DEFAULT_RUNS_DIR


def _load_run_or_404(run_id: str, runs_dir: Path) -> dict[str, Any]:
    try:
        return load_run(run_id, runs_dir=runs_dir)
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Run '{run_id}' not found.",
        ) from exc


def _resolve_artifact_entry(
    run_data: dict[str, Any],
    artifact_name: str,
) -> tuple[dict[str, Any], Path]:
    run_dir = Path(run_data["run_dir"])
    manifest = run_data["manifest"]
    registry = get_full_artifact_registry(run_dir, manifest)

    entry = next((item for item in registry if item["name"] == artifact_name), None)
    if entry is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Artifact '{artifact_name}' not found in run '{run_data['run_id']}'.",
        )

    stage_id = entry["available_after_stage"]
    if not is_stage_completed(manifest, stage_id):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Artifact '{artifact_name}' is not available yet; "
                f"producing stage '{stage_id}' has not completed."
            ),
        )

    artifact_path = run_dir / entry["name"]
    if not artifact_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Artifact file '{artifact_name}' is missing on disk.",
        )
    return entry, artifact_path


@router.get("/presets")
def get_presets() -> dict[str, Any]:
    items = []
    for name, cfg in PRESETS.items():
        meta = PRESET_METADATA.get(name, {"label": name, "description": ""})
        items.append(
            {
                "name": name,
                "label": meta["label"],
                "description": meta["description"],
                "config": cfg.model_dump(mode="json"),
            }
        )
    return {"presets": items, "simulated": True}


@router.get("/dataflow")
def get_dataflow() -> dict[str, Any]:
    return {
        "nodes": DATAFLOW_NODES,
        "edges": DATAFLOW_EDGES,
        "simulated": True,
    }


@router.post("/runs")
def post_run(
    payload: CreateRunPayload | None = None,
    runs_dir: Path = Depends(get_runs_dir),
) -> dict[str, Any]:
    raw = payload.model_dump(exclude_none=True) if payload is not None else {}
    preset_name = raw.pop("preset", None)

    if preset_name is not None:
        try:
            base_cfg = get_preset(preset_name)
        except KeyError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(exc),
            ) from exc
        merged = {**base_cfg.model_dump(mode="json"), **raw}
    else:
        merged = raw

    try:
        config = RunConfig.model_validate(merged)
    except ValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=exc.errors(),
        ) from exc

    run_id = create_run(config, runs_dir=runs_dir)
    return {"run_id": run_id, "simulated": True}


@router.get("/runs")
def get_runs(runs_dir: Path = Depends(get_runs_dir)) -> dict[str, Any]:
    items = list_runs(runs_dir=runs_dir)
    return {"runs": items, "simulated": True}


@router.get("/runs/{run_id}")
def get_run(
    run_id: str,
    runs_dir: Path = Depends(get_runs_dir),
) -> dict[str, Any]:
    run_data = _load_run_or_404(run_id, runs_dir)
    manifest = run_data["manifest"]
    current_status = stage_status(manifest)
    return {
        "run_id": run_id,
        "manifest": manifest,
        "config": run_data["config"],
        "stage_status": current_status,
        "simulated": True,
    }


@router.get("/runs/{run_id}/status")
def get_run_status(
    run_id: str,
    runs_dir: Path = Depends(get_runs_dir),
) -> dict[str, Any]:
    run_data = _load_run_or_404(run_id, runs_dir)
    manifest = run_data["manifest"]
    st = stage_status(manifest)
    stages = st["stages"]
    completed_count = sum(1 for s in stages if s["status"] == "completed")
    progress = round(completed_count / len(stages), 4) if stages else 1.0
    return {
        **st,
        "progress": progress,
        "simulated": True,
    }


@router.get("/runs/{run_id}/artifacts")
def get_run_artifacts(
    run_id: str,
    runs_dir: Path = Depends(get_runs_dir),
) -> dict[str, Any]:
    run_data = _load_run_or_404(run_id, runs_dir)
    manifest = run_data["manifest"]
    run_dir = Path(run_data["run_dir"])
    registry = get_full_artifact_registry(run_dir, manifest)

    items = []
    for entry in registry:
        available = is_stage_completed(manifest, entry["available_after_stage"])
        items.append(
            {
                "name": entry["name"],
                "producer": entry["producer"],
                "consumers": entry["consumers"],
                "columns": entry["columns"],
                "rows": entry["row_count"],
                "row_count": entry["row_count"],
                "checksum": entry["checksum"],
                "available_after_stage": entry["available_after_stage"],
                "available": available,
            }
        )

    return {
        "run_id": run_id,
        "artifacts": items,
        "simulated": True,
    }


@router.get("/runs/{run_id}/artifacts/{artifact_name}")
def get_run_artifact(
    run_id: str,
    artifact_name: str,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=500),
    attack_cat: str | None = Query(default=None),
    decision: str | None = Query(default=None),
    runs_dir: Path = Depends(get_runs_dir),
) -> dict[str, Any]:
    run_data = _load_run_or_404(run_id, runs_dir)
    entry, artifact_path = _resolve_artifact_entry(run_data, artifact_name)

    suffix = artifact_path.suffix.lower()
    if suffix == ".parquet":
        df = pd.read_parquet(artifact_path)
        if attack_cat is not None and "attack_cat" in df.columns:
            df = df[df["attack_cat"] == attack_cat]
        if decision is not None and "decision" in df.columns:
            df = df[df["decision"] == decision]

        total = int(len(df))
        start = (page - 1) * page_size
        end = start + page_size
        page_df = df.iloc[start:end]
        rows = page_df.to_dict(orient="records")
        return {
            "run_id": run_id,
            "name": artifact_name,
            "kind": "table",
            "columns": list(df.columns),
            "rows": rows,
            "total": total,
            "page": page,
            "page_size": page_size,
            "checksum": entry["checksum"],
            "simulated": True,
        }

    if suffix == ".json":
        data = json.loads(artifact_path.read_text(encoding="utf-8"))
        return {
            "run_id": run_id,
            "name": artifact_name,
            "kind": "json",
            "data": data,
            "checksum": entry["checksum"],
            "simulated": True,
        }

    text = artifact_path.read_text(encoding="utf-8")
    response: dict[str, Any] = {
        "run_id": run_id,
        "name": artifact_name,
        "kind": "text",
        "content": text,
        "checksum": entry["checksum"],
        "simulated": True,
    }
    if suffix in (".yaml", ".yml"):
        response["data"] = yaml.safe_load(text)
    return response


@router.get("/runs/{run_id}/artifacts/{artifact_name}/download")
def download_run_artifact(
    run_id: str,
    artifact_name: str,
    runs_dir: Path = Depends(get_runs_dir),
) -> FileResponse:
    run_data = _load_run_or_404(run_id, runs_dir)
    _, artifact_path = _resolve_artifact_entry(run_data, artifact_name)

    media_types = {
        ".json": "application/json",
        ".md": "text/markdown; charset=utf-8",
        ".yaml": "application/x-yaml",
        ".parquet": "application/octet-stream",
    }
    media_type = media_types.get(artifact_path.suffix.lower(), "application/octet-stream")
    return FileResponse(path=artifact_path, filename=artifact_name, media_type=media_type)


@router.get("/runs/{run_id}/whatif")
def get_run_whatif(
    run_id: str,
    tau: float = Query(..., ge=0.0, le=1.0),
    runs_dir: Path = Depends(get_runs_dir),
) -> dict[str, Any]:
    run_data = _load_run_or_404(run_id, runs_dir)
    config = RunConfig.model_validate(run_data["config"])
    return simulate_whatif(config, tau=tau)


@router.get("/runs/{run_id}/scorecard")
def get_run_scorecard(
    run_id: str,
    runs_dir: Path = Depends(get_runs_dir),
) -> dict[str, Any]:
    run_data = _load_run_or_404(run_id, runs_dir)
    manifest = run_data["manifest"]
    if not is_stage_completed(manifest, "render_scorecard"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Scorecard is not available yet; stage 'render_scorecard' has not completed.",
        )

    return {
        "run_id": run_id,
        "metrics": run_data["metrics"],
        "scorecard_md": run_data["scorecard_md"],
        "limits_statement": LIMITS_STATEMENT,
        "simulated": True,
    }
