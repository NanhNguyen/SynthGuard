from __future__ import annotations

import hashlib
import importlib.metadata
import json
import platform
from pathlib import Path
from typing import Any

import pandas as pd
import yaml

from app.core.baselines import BaselineResult
from app.core.config import CLASS_NAMES, RunConfig
from app.core.metrics import LIMITS_STATEMENT
from app.core.rng import RunRNG
from app.core.simulate import SimulationResult
from app.core.stages import build_stage_schedule, extract_loop_log_samples


def sha256_file(path: Path) -> str:
    """Compute the SHA-256 hex digest of a file."""
    hasher = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            hasher.update(chunk)
    return hasher.hexdigest()


def _sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _collect_dependencies() -> dict[str, str]:
    deps: dict[str, str] = {"python": platform.python_version()}
    for pkg in ("fastapi", "uvicorn", "pydantic", "numpy", "pandas", "pyarrow"):
        try:
            deps[pkg] = importlib.metadata.version(pkg)
        except importlib.metadata.PackageNotFoundError:
            deps[pkg] = "unknown"
    return deps


def _fake_dataset_fingerprints(seed: int) -> dict[str, str]:
    return {
        "UNSW-NB15_train": _sha256_text(f"simulated:UNSW-NB15:train:{seed}")[:24],
        "D_G": _sha256_text(f"simulated:UNSW-NB15:D_G:{seed}")[:24],
        "D_S": _sha256_text(f"simulated:UNSW-NB15:D_S:{seed}")[:24],
        "D_H": _sha256_text(f"simulated:UNSW-NB15:D_H:{seed}:sealed")[:24],
        "IDS_TEST": _sha256_text(f"simulated:UNSW-NB15:IDS_TEST:{seed}")[:24],
    }


def render_scorecard_markdown(
    run_id: str,
    config: RunConfig,
    metrics: dict[str, Any],
) -> str:
    """Render scorecard.md from aggregated metrics with neutral wording and the limits statement."""
    summary = metrics["release_summary"]
    privacy = metrics["privacy"]
    utility = metrics["utility"]
    fidelity = utility["fidelity"]

    lines: list[str] = [
        f"# SynthGuard Scorecard — `{run_id}`",
        "",
        "> **Simulated output. Not a real experiment.**",
        "",
        "## Run configuration",
        "",
        f"- Dataset: `{config.dataset}`",
        f"- Generator: `{config.generator}`",
        f"- Target size (N'): {summary['target']}",
        f"- Risk threshold (tau): {config.tau}",
        f"- Max attempts: {config.max_attempts}",
        f"- Seed: `{config.seed}`",
        f"- Release status: `{summary['status']}`",
        "",
        "## Release summary",
        "",
        f"- Accepted: {summary['accepted']} / {summary['target']} (fill rate {summary['fill_rate']:.2%})",
        f"- Dropped slots: {summary['dropped_slots']}",
        f"- Regenerated attempts: {summary['regenerated_attempts']}",
        "",
        "| Class | Target | Accepted | Dropped | Regenerated | Fill rate | Status |",
        "|---|---:|---:|---:|---:|---:|---|",
    ]

    for cls_name in CLASS_NAMES:
        row = summary["per_class"][cls_name]
        lines.append(
            f"| {cls_name} | {row['target']} | {row['accepted']} | "
            f"{row['dropped_slots']} | {row['regenerated_attempts']} | "
            f"{row['fill_rate']:.2%} | {row['status']} |"
        )

    lines.extend(
        [
            "",
            "## Privacy audit (sealed holdout D_H)",
            "",
            "| Class | n_holdout | TPR @ 1% FPR (95% CI) | TPR @ 5% FPR (95% CI) | ROC-AUC | Advantage |",
            "|---|---:|---:|---:|---:|---:|",
        ]
    )

    for cls_name in CLASS_NAMES:
        p = privacy["per_class"][cls_name]
        ci1 = p["intervals"]["tpr_at_1pct_fpr"]
        ci5 = p["intervals"]["tpr_at_5pct_fpr"]
        lines.append(
            f"| {cls_name} | {p['n_holdout']} | "
            f"{p['tpr_at_1pct_fpr']:.4f} [{ci1['low']:.4f}, {ci1['high']:.4f}] | "
            f"{p['tpr_at_5pct_fpr']:.4f} [{ci5['low']:.4f}, {ci5['high']:.4f}] | "
            f"{p['roc_auc']:.4f} | {p['attack_advantage']:.4f} |"
        )

    ov = privacy["overall"]
    ov_ci1 = ov["intervals"]["tpr_at_1pct_fpr"]
    ov_ci5 = ov["intervals"]["tpr_at_5pct_fpr"]
    lines.append(
        f"| **Overall** | {ov['n_holdout']} | "
        f"{ov['tpr_at_1pct_fpr']:.4f} [{ov_ci1['low']:.4f}, {ov_ci1['high']:.4f}] | "
        f"{ov['tpr_at_5pct_fpr']:.4f} [{ov_ci5['low']:.4f}, {ov_ci5['high']:.4f}] | "
        f"{ov['roc_auc']:.4f} | {ov['attack_advantage']:.4f} |"
    )

    lines.extend(
        [
            "",
            f"> {LIMITS_STATEMENT}",
            "",
            "## IDS utility and baselines",
            "",
            "| Regime | Macro-F1 | Rare-class PR-AUC | Analysis recall | Backdoor recall | Shellcode recall | Worms recall |",
            "|---|---:|---:|---:|---:|---:|---:|",
        ]
    )

    regime_rows: list[tuple[str, dict[str, Any]]] = [
        ("Real only (TRTR)", utility["real_only"]),
        ("Synthetic only (TSTR)", utility["synthetic_only"]),
        ("Augmented (SynthGuard)", utility["augmented"]),
    ]
    for method_id, b_metrics in utility["baselines"].items():
        if b_metrics.get("status") == "implemented":
            regime_rows.append((f"Baseline: {method_id}", b_metrics))
        else:
            lines.append(f"| Baseline: {method_id} | Not implemented | — | — | — | — | — |")

    for label, reg in regime_rows:
        rec = reg["per_class_recall"]
        lines.append(
            f"| {label} | {reg['macro_f1']:.4f} | {reg['rare_class_pr_auc']:.4f} | "
            f"{rec['Analysis']:.4f} | {rec['Backdoor']:.4f} | "
            f"{rec['Shellcode']:.4f} | {rec['Worms']:.4f} |"
        )

    dcr = fidelity["distance_to_closest_record"]
    lines.extend(
        [
            "",
            "## Data fidelity",
            "",
            f"- Distribution similarity: {fidelity['distribution_similarity']:.4f}",
            f"- Correlation preservation: {fidelity['correlation_preservation']:.4f}",
            f"- Distance to closest record (mean / median / p05): {dcr['mean']:.4f} / {dcr['median']:.4f} / {dcr['p05']:.4f}",
            "",
            "## Limits",
            "",
            LIMITS_STATEMENT,
            "",
        ]
    )

    return "\n".join(lines)


def _registry_entry(
    path: Path,
    producer: str,
    consumers: list[str],
    columns: list[str],
    row_count: int | None,
    available_after_stage: str,
) -> dict[str, Any]:
    return {
        "name": path.name,
        "producer": producer,
        "consumers": consumers,
        "columns": columns,
        "row_count": row_count,
        "checksum": sha256_file(path),
        "available_after_stage": available_after_stage,
    }


def _write_json(path: Path, payload: dict[str, Any]) -> None:
    path.write_text(json.dumps(payload, indent=2, sort_keys=False) + "\n", encoding="utf-8")


def write_run_artifacts(
    run_dir: Path,
    run_id: str,
    created_at: str,
    config: RunConfig,
    rng_streams: RunRNG,
    split_manifest: dict[str, Any],
    simulation: SimulationResult,
    baselines: BaselineResult,
    privacy_metrics: dict[str, Any],
    utility_metrics: dict[str, Any],
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """Write all pipeline artifacts to run_dir, compute SHA-256 checksums, and build the registry."""
    run_dir.mkdir(parents=True, exist_ok=True)
    registry: list[dict[str, Any]] = []

    # 1. config.yaml
    config_dict = config.model_dump(mode="json")
    config_yaml_text = yaml.safe_dump(config_dict, sort_keys=False)
    config_path = run_dir / "config.yaml"
    config_path.write_text(config_yaml_text, encoding="utf-8")
    config_hash = _sha256_text(config_yaml_text)
    registry.append(
        _registry_entry(
            config_path,
            producer="M0",
            consumers=["M1", "M2", "M4", "M5", "M8"],
            columns=list(config_dict.keys()),
            row_count=None,
            available_after_stage="validate_config",
        )
    )

    # 2. split_manifest.json
    split_path = run_dir / "split_manifest.json"
    _write_json(split_path, split_manifest)
    registry.append(
        _registry_entry(
            split_path,
            producer="M1",
            consumers=["M2", "M5", "M6", "M8"],
            columns=list(split_manifest.keys()),
            row_count=len(split_manifest["per_class"]),
            available_after_stage="save_split_manifest",
        )
    )

    # 3. Parquet tables from M2 / M3 / M4
    parquet_specs: list[tuple[str, pd.DataFrame, str, list[str], str]] = [
        ("candidate_pool.parquet", simulation.candidate_pool, "M2", ["M3", "M4"], "generate_score_decide"),
        ("candidate_risk.parquet", simulation.candidate_risk, "M3", ["M4"], "generate_score_decide"),
        ("attempt_log.parquet", simulation.attempt_log, "M4", ["M8"], "generate_score_decide"),
        ("released.parquet", simulation.released, "M4", ["M5", "M6", "M7", "M8"], "generate_score_decide"),
        ("released_risk.parquet", simulation.released_risk, "M4", ["M6", "M8"], "generate_score_decide"),
    ]
    for filename, df, producer, consumers, stage_id in parquet_specs:
        path = run_dir / filename
        df.to_parquet(path, index=False)
        registry.append(
            _registry_entry(
                path,
                producer=producer,
                consumers=consumers,
                columns=list(df.columns),
                row_count=int(len(df)),
                available_after_stage=stage_id,
            )
        )

    # 4. Baseline parquet tables and baseline_manifest.json (M5)
    for method_id, df in baselines.frames.items():
        path = run_dir / f"baseline_{method_id}.parquet"
        df.to_parquet(path, index=False)
        registry.append(
            _registry_entry(
                path,
                producer="M5",
                consumers=["M6", "M7", "M8"],
                columns=list(df.columns),
                row_count=int(len(df)),
                available_after_stage="build_baselines",
            )
        )

    baseline_manifest_path = run_dir / "baseline_manifest.json"
    _write_json(baseline_manifest_path, baselines.manifest)
    registry.append(
        _registry_entry(
            baseline_manifest_path,
            producer="M5",
            consumers=["M7", "M8"],
            columns=list(baselines.manifest.keys()),
            row_count=len(baselines.manifest.get("methods", [])),
            available_after_stage="build_baselines",
        )
    )

    # 5. privacy_metrics.json (M6)
    privacy_path = run_dir / "privacy_metrics.json"
    _write_json(privacy_path, privacy_metrics)
    registry.append(
        _registry_entry(
            privacy_path,
            producer="M6",
            consumers=["M8"],
            columns=list(privacy_metrics.keys()),
            row_count=len(privacy_metrics["per_class"]),
            available_after_stage="privacy_audit",
        )
    )

    # 6. utility_metrics.json (M7)
    utility_path = run_dir / "utility_metrics.json"
    _write_json(utility_path, utility_metrics)
    registry.append(
        _registry_entry(
            utility_path,
            producer="M7",
            consumers=["M8"],
            columns=list(utility_metrics.keys()),
            row_count=None,
            available_after_stage="utility_and_fidelity",
        )
    )

    # 7. metrics.json (M8)
    aggregated_metrics: dict[str, Any] = {
        "run_id": run_id,
        "release_summary": simulation.summary,
        "privacy": privacy_metrics,
        "utility": utility_metrics,
        "baselines": baselines.manifest,
        "limits_statement": LIMITS_STATEMENT,
        "simulated": True,
    }
    metrics_path = run_dir / "metrics.json"
    _write_json(metrics_path, aggregated_metrics)
    registry.append(
        _registry_entry(
            metrics_path,
            producer="M8",
            consumers=["M8"],
            columns=list(aggregated_metrics.keys()),
            row_count=None,
            available_after_stage="save_manifest_and_metrics",
        )
    )

    # 8. scorecard.md (M8)
    scorecard_md = render_scorecard_markdown(run_id, config, aggregated_metrics)
    scorecard_path = run_dir / "scorecard.md"
    scorecard_path.write_text(scorecard_md, encoding="utf-8")
    registry.append(
        _registry_entry(
            scorecard_path,
            producer="M8",
            consumers=[],
            columns=[],
            row_count=len(scorecard_md.splitlines()),
            available_after_stage="render_scorecard",
        )
    )

    # 9. manifest.json (M0) — stores metadata, schedule, loop samples, and registry of all other files
    stage_schedule = build_stage_schedule(config.demo_speed)
    loop_log_samples = extract_loop_log_samples(simulation.attempt_log)

    manifest: dict[str, Any] = {
        "run_id": run_id,
        "config_hash": config_hash,
        "dataset": config.dataset,
        "generator": config.generator,
        "demo_speed": config.demo_speed,
        "dataset_fingerprints": _fake_dataset_fingerprints(config.seed),
        "git_commit": f"sim-{config_hash[:12]}",
        "dependencies": _collect_dependencies(),
        "seeds": {
            "run_seed": config.seed,
            **rng_streams.stream_seeds,
        },
        "created_at": created_at,
        "mode": "simulated",
        "simulated": True,
        "summary": simulation.summary,
        "stage_schedule": stage_schedule,
        "loop_log_samples": loop_log_samples,
        "artifact_registry": registry,
    }
    manifest_path = run_dir / "manifest.json"
    _write_json(manifest_path, manifest)

    full_registry = list(registry) + [
        _registry_entry(
            manifest_path,
            producer="M0",
            consumers=["M8"],
            columns=list(manifest.keys()),
            row_count=None,
            available_after_stage="save_manifest_and_metrics",
        )
    ]

    return manifest, full_registry


def get_full_artifact_registry(run_dir: Path, manifest: dict[str, Any]) -> list[dict[str, Any]]:
    """Return the complete artifact registry including manifest.json's live SHA-256 checksum."""
    manifest_path = run_dir / "manifest.json"
    entries = list(manifest.get("artifact_registry", []))
    entries.append(
        _registry_entry(
            manifest_path,
            producer="M0",
            consumers=["M8"],
            columns=list(manifest.keys()),
            row_count=None,
            available_after_stage="save_manifest_and_metrics",
        )
    )
    return entries
