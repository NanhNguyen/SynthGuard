from __future__ import annotations

from typing import Any, NamedTuple

import numpy as np
import pandas as pd

from app.core.config import CLASS_NAMES, RunConfig
from app.core.rng import derive_rng_streams

RISK_METHOD_VERSION = "distance_v1"

CLASS_RISK_MEANS: dict[str, float] = {
    "Analysis": 0.30,
    "Backdoor": 0.30,
    "Shellcode": 0.35,
    "Worms": 0.50,
}

RISK_STD: float = 0.15

PROTOCOLS: tuple[str, ...] = ("tcp", "udp", "icmp", "unas", "ospf")

CANDIDATE_POOL_COLUMNS: list[str] = [
    "run_id",
    "slot_id",
    "candidate_id",
    "attempt_no",
    "attack_cat",
    "dur",
    "proto",
    "sbytes",
    "dbytes",
]

CANDIDATE_RISK_COLUMNS: list[str] = [
    "candidate_id",
    "risk_score",
    "method_version",
]

ATTEMPT_LOG_COLUMNS: list[str] = [
    "run_id",
    "slot_id",
    "candidate_id",
    "attempt_no",
    "attack_cat",
    "risk_score",
    "decision",
    "reason",
]

RELEASED_COLUMNS: list[str] = [
    "candidate_id",
    "attack_cat",
    "dur",
    "proto",
    "sbytes",
    "dbytes",
]

RELEASED_RISK_COLUMNS: list[str] = [
    "candidate_id",
    "risk_score",
]


class SimulationResult(NamedTuple):
    candidate_pool: pd.DataFrame
    candidate_risk: pd.DataFrame
    attempt_log: pd.DataFrame
    released: pd.DataFrame
    released_risk: pd.DataFrame
    summary: dict[str, Any]


def _sample_features(rng: np.random.Generator, attack_cat: str) -> tuple[float, str, int, int]:
    """Generate synthetic UNSW-NB15-like flow features from the generate RNG stream."""
    if attack_cat == "Worms":
        dur = round(float(rng.exponential(scale=1.2)), 6)
        proto = str(PROTOCOLS[int(rng.choice([0, 1], p=[0.85, 0.15]))])
        sbytes = int(rng.integers(200, 12000))
        dbytes = int(rng.integers(0, 18000))
    elif attack_cat == "Shellcode":
        dur = round(float(rng.exponential(scale=0.6)), 6)
        proto = str(PROTOCOLS[int(rng.choice([0, 1], p=[0.6, 0.4]))])
        sbytes = int(rng.integers(100, 4000))
        dbytes = int(rng.integers(0, 6000))
    elif attack_cat == "Backdoor":
        dur = round(float(rng.exponential(scale=2.5)), 6)
        proto = str(PROTOCOLS[int(rng.choice([0, 1, 3], p=[0.65, 0.2, 0.15]))])
        sbytes = int(rng.integers(80, 8000))
        dbytes = int(rng.integers(0, 10000))
    else:  # Analysis
        dur = round(float(rng.exponential(scale=1.5)), 6)
        proto = str(PROTOCOLS[int(rng.choice([0, 1, 2, 3, 4], p=[0.5, 0.25, 0.1, 0.1, 0.05]))])
        sbytes = int(rng.integers(60, 6000))
        dbytes = int(rng.integers(0, 8000))
    return dur, proto, sbytes, dbytes


def _sample_risk(rng: np.random.Generator, attack_cat: str) -> float:
    mean = CLASS_RISK_MEANS[attack_cat]
    raw = float(np.clip(mean + RISK_STD * rng.normal(), 0.0, 1.0))
    return round(raw, 6)


def simulate_release(
    config: RunConfig,
    split_manifest: dict[str, Any] | None = None,
    run_id: str = "sim-run",
) -> SimulationResult:
    """Run the deterministic generate-score-decide loop per class and slot."""
    _ = split_manifest  # Retained in signature to reflect pipeline dataflow (M1 -> M2/M3/M4)
    streams = derive_rng_streams(config.seed)
    gen_rng = streams.generate
    risk_rng = streams.risk

    pool_rows: list[dict[str, Any]] = []
    risk_rows: list[dict[str, Any]] = []
    log_rows: list[dict[str, Any]] = []
    released_rows: list[dict[str, Any]] = []
    released_risk_rows: list[dict[str, Any]] = []

    per_class_summary: dict[str, dict[str, Any]] = {}
    candidate_counter = 0

    total_accepted = 0
    total_dropped = 0
    total_regenerated = 0

    for attack_cat in CLASS_NAMES:
        quota = config.quotas[attack_cat]
        cls_accepted = 0
        cls_dropped = 0
        cls_regenerated = 0
        cls_released_risks: list[float] = []

        for slot_idx in range(1, quota + 1):
            slot_id = f"{attack_cat.lower()}-{slot_idx:04d}"
            attempt_no = 1

            while True:
                candidate_counter += 1
                candidate_id = f"cand-{candidate_counter:06d}"
                dur, proto, sbytes, dbytes = _sample_features(gen_rng, attack_cat)
                risk_score = _sample_risk(risk_rng, attack_cat)

                pool_rows.append(
                    {
                        "run_id": run_id,
                        "slot_id": slot_id,
                        "candidate_id": candidate_id,
                        "attempt_no": attempt_no,
                        "attack_cat": attack_cat,
                        "dur": dur,
                        "proto": proto,
                        "sbytes": sbytes,
                        "dbytes": dbytes,
                    }
                )
                risk_rows.append(
                    {
                        "candidate_id": candidate_id,
                        "risk_score": risk_score,
                        "method_version": RISK_METHOD_VERSION,
                    }
                )

                if risk_score <= config.tau:
                    decision = "ACCEPTED"
                    reason = "risk_within_threshold"
                    cls_accepted += 1
                    cls_released_risks.append(risk_score)
                    released_rows.append(
                        {
                            "candidate_id": candidate_id,
                            "attack_cat": attack_cat,
                            "dur": dur,
                            "proto": proto,
                            "sbytes": sbytes,
                            "dbytes": dbytes,
                        }
                    )
                    released_risk_rows.append(
                        {
                            "candidate_id": candidate_id,
                            "risk_score": risk_score,
                        }
                    )
                    log_rows.append(
                        {
                            "run_id": run_id,
                            "slot_id": slot_id,
                            "candidate_id": candidate_id,
                            "attempt_no": attempt_no,
                            "attack_cat": attack_cat,
                            "risk_score": risk_score,
                            "decision": decision,
                            "reason": reason,
                        }
                    )
                    break

                if attempt_no < config.max_attempts:
                    decision = "REGENERATED"
                    reason = "risk_above_tau_retry"
                    cls_regenerated += 1
                    log_rows.append(
                        {
                            "run_id": run_id,
                            "slot_id": slot_id,
                            "candidate_id": candidate_id,
                            "attempt_no": attempt_no,
                            "attack_cat": attack_cat,
                            "risk_score": risk_score,
                            "decision": decision,
                            "reason": reason,
                        }
                    )
                    attempt_no += 1
                else:
                    decision = "DROPPED"
                    reason = "max_attempts_exceeded"
                    cls_dropped += 1
                    log_rows.append(
                        {
                            "run_id": run_id,
                            "slot_id": slot_id,
                            "candidate_id": candidate_id,
                            "attempt_no": attempt_no,
                            "attack_cat": attack_cat,
                            "risk_score": risk_score,
                            "decision": decision,
                            "reason": reason,
                        }
                    )
                    break

        total_accepted += cls_accepted
        total_dropped += cls_dropped
        total_regenerated += cls_regenerated

        cls_fill_rate = round(cls_accepted / quota, 4) if quota > 0 else 1.0
        mean_risk = (
            round(float(np.mean(cls_released_risks)), 6) if cls_released_risks else None
        )
        per_class_summary[attack_cat] = {
            "target": quota,
            "accepted": cls_accepted,
            "dropped_slots": cls_dropped,
            "regenerated_attempts": cls_regenerated,
            "fill_rate": cls_fill_rate,
            "mean_released_risk": mean_risk,
            "status": "complete" if cls_accepted == quota else "underfilled",
        }

    candidate_pool_df = pd.DataFrame(pool_rows, columns=CANDIDATE_POOL_COLUMNS)
    candidate_risk_df = pd.DataFrame(risk_rows, columns=CANDIDATE_RISK_COLUMNS)
    attempt_log_df = pd.DataFrame(log_rows, columns=ATTEMPT_LOG_COLUMNS)
    released_df = pd.DataFrame(released_rows, columns=RELEASED_COLUMNS)
    released_risk_df = pd.DataFrame(released_risk_rows, columns=RELEASED_RISK_COLUMNS)

    target_size = config.target_size
    overall_status = "complete" if total_accepted == target_size else "underfilled"

    summary: dict[str, Any] = {
        "target": target_size,
        "accepted": total_accepted,
        "dropped_slots": total_dropped,
        "regenerated_attempts": total_regenerated,
        "total_candidates": len(pool_rows),
        "fill_rate": round(total_accepted / target_size, 4) if target_size > 0 else 1.0,
        "tau": config.tau,
        "max_attempts": config.max_attempts,
        "status": overall_status,
        "per_class": per_class_summary,
        "simulated": True,
    }

    return SimulationResult(
        candidate_pool=candidate_pool_df,
        candidate_risk=candidate_risk_df,
        attempt_log=attempt_log_df,
        released=released_df,
        released_risk=released_risk_df,
        summary=summary,
    )


def _build_risk_histogram(
    candidate_risks: pd.Series,
    released_risks: pd.Series,
    bins: int = 20,
) -> list[dict[str, Any]]:
    edges = np.linspace(0.0, 1.0, bins + 1)
    cand_counts, _ = np.histogram(candidate_risks.to_numpy(dtype=float), bins=edges)
    rel_counts, _ = np.histogram(released_risks.to_numpy(dtype=float), bins=edges)

    histogram: list[dict[str, Any]] = []
    for i in range(bins):
        histogram.append(
            {
                "bin_start": round(float(edges[i]), 4),
                "bin_end": round(float(edges[i + 1]), 4),
                "candidate_count": int(cand_counts[i]),
                "released_count": int(rel_counts[i]),
            }
        )
    return histogram


def simulate_whatif(config: RunConfig, tau: float) -> dict[str, Any]:
    """Rerun the release loop with a different tau, returning summary + 20-bin histogram without writing files."""
    if not (0.0 <= tau <= 1.0):
        raise ValueError(f"tau must be between 0.0 and 1.0, got {tau}")

    whatif_config = config.model_copy(update={"tau": float(tau)})
    result = simulate_release(whatif_config, split_manifest=None)
    histogram = _build_risk_histogram(
        result.candidate_risk["risk_score"],
        result.released_risk["risk_score"],
        bins=20,
    )

    return {
        "tau": float(tau),
        "summary": result.summary,
        "risk_histogram": histogram,
        "recalculated_not_saved": True,
        "simulated": True,
    }
