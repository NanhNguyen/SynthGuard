from __future__ import annotations

import json
import secrets
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import yaml

from app.core.artifacts import get_full_artifact_registry, write_run_artifacts
from app.core.baselines import build_baselines
from app.core.config import RunConfig
from app.core.metrics import compute_all_metrics
from app.core.rng import derive_rng_streams
from app.core.simulate import simulate_release
from app.core.splits import build_splits

DEFAULT_RUNS_DIR: Path = Path(__file__).resolve().parents[2] / "runs"


def _resolve_runs_dir(runs_dir: Path | None) -> Path:
    target = runs_dir if runs_dir is not None else DEFAULT_RUNS_DIR
    target.mkdir(parents=True, exist_ok=True)
    return target


def _generate_run_id(now: datetime) -> str:
    stamp = now.strftime("%Y%m%d_%H%M%S")
    suffix = secrets.token_hex(2)
    return f"run_{stamp}_{suffix}"


def create_run(
    config: RunConfig,
    runs_dir: Path | None = None,
) -> str:
    """Execute the full simulated pipeline, write all artifacts to disk, and return run_id."""
    base_dir = _resolve_runs_dir(runs_dir)
    now = datetime.now(timezone.utc)
    run_id = _generate_run_id(now)
    created_at = now.isoformat()

    rng_streams = derive_rng_streams(config.seed)
    split_result = build_splits(rng_streams.split)
    simulation = simulate_release(config, split_result.manifest, run_id=run_id)
    baselines = build_baselines(config, split_result.manifest, simulation.released)
    privacy_metrics, utility_metrics = compute_all_metrics(
        config,
        split_result.manifest,
        simulation.summary,
        simulation.released,
        simulation.released_risk,
        baselines.manifest,
    )

    run_dir = base_dir / run_id
    write_run_artifacts(
        run_dir=run_dir,
        run_id=run_id,
        created_at=created_at,
        config=config,
        rng_streams=rng_streams,
        split_manifest=split_result.manifest,
        simulation=simulation,
        baselines=baselines,
        privacy_metrics=privacy_metrics,
        utility_metrics=utility_metrics,
    )
    return run_id


def list_runs(runs_dir: Path | None = None) -> list[dict[str, Any]]:
    """List all stored runs sorted by created_at descending."""
    base_dir = _resolve_runs_dir(runs_dir)
    runs: list[dict[str, Any]] = []

    for entry in base_dir.iterdir():
        if not entry.is_dir():
            continue
        manifest_path = entry / "manifest.json"
        if not manifest_path.is_file():
            continue
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        summary = manifest.get("summary", {})
        runs.append(
            {
                "run_id": manifest["run_id"],
                "created_at": manifest["created_at"],
                "dataset": manifest.get("dataset", "UNSW-NB15"),
                "generator": manifest.get("generator", "CTGAN"),
                "status": summary.get("status"),
                "accepted": summary.get("accepted"),
                "target": summary.get("target"),
                "tau": summary.get("tau"),
                "seed": manifest.get("seeds", {}).get("run_seed"),
                "mode": manifest.get("mode", "simulated"),
                "simulated": True,
            }
        )

    runs.sort(key=lambda item: item["created_at"], reverse=True)
    return runs


def load_run(run_id: str, runs_dir: Path | None = None) -> dict[str, Any]:
    """Load a run's metadata, config, manifests, metrics, scorecard, and artifact registry."""
    base_dir = _resolve_runs_dir(runs_dir)
    run_dir = base_dir / run_id
    manifest_path = run_dir / "manifest.json"
    if not manifest_path.is_file():
        raise FileNotFoundError(f"Run '{run_id}' not found in {base_dir}")

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    config_dict = yaml.safe_load((run_dir / "config.yaml").read_text(encoding="utf-8"))
    split_manifest = json.loads((run_dir / "split_manifest.json").read_text(encoding="utf-8"))
    baseline_manifest = json.loads((run_dir / "baseline_manifest.json").read_text(encoding="utf-8"))
    privacy_metrics = json.loads((run_dir / "privacy_metrics.json").read_text(encoding="utf-8"))
    utility_metrics = json.loads((run_dir / "utility_metrics.json").read_text(encoding="utf-8"))
    metrics = json.loads((run_dir / "metrics.json").read_text(encoding="utf-8"))
    scorecard_md = (run_dir / "scorecard.md").read_text(encoding="utf-8")
    registry = get_full_artifact_registry(run_dir, manifest)

    return {
        "run_id": run_id,
        "run_dir": str(run_dir),
        "manifest": manifest,
        "config": config_dict,
        "split_manifest": split_manifest,
        "baseline_manifest": baseline_manifest,
        "privacy_metrics": privacy_metrics,
        "utility_metrics": utility_metrics,
        "metrics": metrics,
        "scorecard_md": scorecard_md,
        "artifacts": registry,
        "simulated": True,
    }
