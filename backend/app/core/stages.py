from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

import pandas as pd

# Ordered stages matching Sequence_Diagram.png and PROJECT_BRIEF.md section 4
STAGE_DEFINITIONS: tuple[dict[str, Any], ...] = (
    {
        "id": "validate_config",
        "label": "Validate configuration",
        "module": "M0",
        "base_duration_s": 0.5,
    },
    {
        "id": "assign_ids_and_seeds",
        "label": "Assign run_id and seeds",
        "module": "M0",
        "base_duration_s": 0.5,
    },
    {
        "id": "prepare_and_split",
        "label": "Prepare and split",
        "module": "M1",
        "base_duration_s": 1.2,
    },
    {
        "id": "save_split_manifest",
        "label": "Save split manifest",
        "module": "M1",
        "base_duration_s": 0.6,
    },
    {
        "id": "fit_generator",
        "label": "Fit generator",
        "module": "M2",
        "base_duration_s": 2.0,
    },
    {
        "id": "generate_score_decide",
        "label": "Generate-score-decide loop",
        "module": "M2/M3/M4",
        "base_duration_s": 4.0,
    },
    {
        "id": "build_baselines",
        "label": "Build baselines",
        "module": "M5",
        "base_duration_s": 1.5,
    },
    {
        "id": "privacy_audit",
        "label": "Privacy audit",
        "module": "M6",
        "base_duration_s": 2.0,
    },
    {
        "id": "utility_and_fidelity",
        "label": "IDS utility and fidelity",
        "module": "M7",
        "base_duration_s": 2.0,
    },
    {
        "id": "verify_checksums",
        "label": "Verify checksums",
        "module": "M0",
        "base_duration_s": 0.8,
    },
    {
        "id": "save_manifest_and_metrics",
        "label": "Save manifest and metrics",
        "module": "M0/M8",
        "base_duration_s": 0.9,
    },
    {
        "id": "render_scorecard",
        "label": "Render scorecard",
        "module": "M8",
        "base_duration_s": 1.0,
    },
)

STAGE_IDS: tuple[str, ...] = tuple(s["id"] for s in STAGE_DEFINITIONS)


def build_stage_schedule(demo_speed: float) -> list[dict[str, Any]]:
    """Build the ordered stage schedule with start/end offsets scaled by demo_speed.

    demo_speed == 0 means instant completion (all durations 0.0).
    demo_speed > 0 scales base durations by 1 / demo_speed.
    """
    schedule: list[dict[str, Any]] = []
    cursor = 0.0
    for stage in STAGE_DEFINITIONS:
        duration = (
            0.0
            if demo_speed == 0
            else round(float(stage["base_duration_s"]) / float(demo_speed), 3)
        )
        start_s = round(cursor, 3)
        end_s = round(cursor + duration, 3)
        schedule.append(
            {
                "id": stage["id"],
                "label": stage["label"],
                "module": stage["module"],
                "start_offset_s": start_s,
                "end_offset_s": end_s,
                "duration_s": duration,
            }
        )
        cursor = end_s
    return schedule


def extract_loop_log_samples(attempt_log: pd.DataFrame, max_rows: int = 12) -> list[dict[str, Any]]:
    """Pick representative real rows from attempt_log (ACCEPTED, REGENERATED, DROPPED) for CLI logs."""
    if attempt_log.empty:
        return []

    selected_indices: list[int] = []
    for decision in ("ACCEPTED", "REGENERATED", "DROPPED"):
        matches = attempt_log.index[attempt_log["decision"] == decision].tolist()
        selected_indices.extend(matches[:4])

    if len(selected_indices) < max_rows:
        for idx in attempt_log.index.tolist():
            if idx not in selected_indices:
                selected_indices.append(idx)
            if len(selected_indices) >= max_rows:
                break

    selected_indices = sorted(set(selected_indices))[:max_rows]
    rows: list[dict[str, Any]] = []
    for idx in selected_indices:
        row = attempt_log.loc[idx]
        rows.append(
            {
                "slot_id": str(row["slot_id"]),
                "candidate_id": str(row["candidate_id"]),
                "attempt_no": int(row["attempt_no"]),
                "attack_cat": str(row["attack_cat"]),
                "risk_score": float(row["risk_score"]),
                "decision": str(row["decision"]),
                "reason": str(row["reason"]),
            }
        )
    return rows


def _parse_utc(value: datetime | str) -> datetime:
    if isinstance(value, datetime):
        if value.tzinfo is None:
            return value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc)
    dt = datetime.fromisoformat(value)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _format_stage_logs(
    stage: dict[str, Any],
    status: str,
    manifest: dict[str, Any],
    loop_rows: list[dict[str, Any]],
) -> list[str]:
    if status == "pending":
        return []

    stage_id = stage["id"]
    module = stage["module"]
    run_id = manifest.get("run_id", "unknown")
    summary = manifest.get("summary", {})

    lines: list[str] = [f"[{module}] {stage['label']} ({status})"]

    if stage_id == "validate_config":
        lines.append(
            f"[M0] Config validated: generator={manifest.get('generator', 'CTGAN')}, "
            f"tau={summary.get('tau')}, max_attempts={summary.get('max_attempts')}"
        )
    elif stage_id == "assign_ids_and_seeds":
        seed = manifest.get("seeds", {}).get("run_seed")
        lines.append(f"[M0] Assigned run_id={run_id} seed={seed} mode=simulated")
    elif stage_id == "prepare_and_split":
        lines.append("[M1] Split UNSW-NB15 rare classes into D_G (60%), D_S (20%), D_H (20% sealed)")
    elif stage_id == "save_split_manifest":
        lines.append("[M1] Saved split_manifest.json (hash_overlap=0, D_H sealed)")
    elif stage_id == "fit_generator":
        lines.append(
            f"[M2] Fitted simulated {manifest.get('generator', 'CTGAN')} generator on D_G"
        )
    elif stage_id == "generate_score_decide":
        for row in loop_rows:
            lines.append(
                f"[M4] slot={row['slot_id']} cand={row['candidate_id']} "
                f"attempt={row['attempt_no']} class={row['attack_cat']} "
                f"risk={row['risk_score']:.4f} decision={row['decision']}"
            )
        if status == "completed":
            lines.append(
                f"[M4] Loop finished: accepted={summary.get('accepted')}/{summary.get('target')}, "
                f"dropped={summary.get('dropped_slots')}, regenerated={summary.get('regenerated_attempts')}, "
                f"status={summary.get('status')}"
            )
    elif stage_id == "build_baselines":
        lines.append(
            f"[M5] Built matched-size baselines trimmed to released={summary.get('accepted')}"
        )
    elif stage_id == "privacy_audit":
        lines.append("[M6] Accessed sealed D_H for empirical privacy audit (0 records exposed)")
    elif stage_id == "utility_and_fidelity":
        lines.append("[M7] Evaluated IDS utility (TRTR, TSTR, augmented, baselines) and fidelity")
    elif stage_id == "verify_checksums":
        count = len(manifest.get("artifact_registry", [])) + 1
        lines.append(f"[M0] Verified SHA-256 checksums for {count} artifacts")
    elif stage_id == "save_manifest_and_metrics":
        lines.append("[M8] Saved manifest.json and aggregated metrics.json")
    elif stage_id == "render_scorecard":
        lines.append("[M8] Rendered scorecard.md with empirical risk limits statement")

    return lines


def stage_status(
    manifest: dict[str, Any],
    now: datetime | str | float | None = None,
    attempt_log: pd.DataFrame | None = None,
) -> dict[str, Any]:
    """Compute live stage statuses (pending/running/completed) and CLI log lines.

    `now` may be a UTC datetime, ISO timestamp string, elapsed seconds float, or None (current UTC time).
    """
    schedule: list[dict[str, Any]] = manifest.get("stage_schedule") or build_stage_schedule(
        float(manifest.get("demo_speed", 1.0))
    )
    created_at = _parse_utc(manifest["created_at"])

    if now is None:
        elapsed = (datetime.now(timezone.utc) - created_at).total_seconds()
    elif isinstance(now, (int, float)):
        elapsed = float(now)
    else:
        elapsed = (_parse_utc(now) - created_at).total_seconds()

    elapsed = max(0.0, elapsed)
    instant = float(manifest.get("demo_speed", 1.0)) == 0.0

    loop_rows = (
        extract_loop_log_samples(attempt_log)
        if attempt_log is not None
        else list(manifest.get("loop_log_samples", []))
    )

    stages_out: list[dict[str, Any]] = []
    logs: list[str] = []

    for stage in schedule:
        start_s = float(stage["start_offset_s"])
        end_s = float(stage["end_offset_s"])

        if instant or elapsed >= end_s:
            status = "completed"
        elif elapsed >= start_s:
            status = "running"
        else:
            status = "pending"

        stages_out.append(
            {
                "id": stage["id"],
                "label": stage["label"],
                "module": stage["module"],
                "status": status,
                "start_offset_s": start_s,
                "end_offset_s": end_s,
                "duration_s": float(stage["duration_s"]),
            }
        )
        logs.extend(_format_stage_logs(stage, status, manifest, loop_rows))

    all_completed = all(s["status"] == "completed" for s in stages_out)
    total_duration_s = float(schedule[-1]["end_offset_s"]) if schedule else 0.0

    return {
        "run_id": manifest["run_id"],
        "elapsed_s": round(elapsed, 3),
        "total_duration_s": total_duration_s,
        "overall_status": "completed" if all_completed else "running",
        "stages": stages_out,
        "logs": logs,
        "simulated": True,
    }


def is_stage_completed(
    manifest: dict[str, Any],
    stage_id: str,
    now: datetime | str | float | None = None,
) -> bool:
    """Return True if the specified stage has completed by `now`."""
    status_info = stage_status(manifest, now=now)
    for stage in status_info["stages"]:
        if stage["id"] == stage_id:
            return stage["status"] == "completed"
    raise ValueError(f"Unknown stage_id '{stage_id}'")
