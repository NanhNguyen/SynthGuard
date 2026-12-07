from __future__ import annotations

from typing import Any, NamedTuple

import numpy as np
import pandas as pd

from app.core.config import CLASS_NAMES, RunConfig
from app.core.rng import derive_rng_streams
from app.core.simulate import _sample_features

BASELINE_COLUMNS: list[str] = [
    "record_id",
    "method_id",
    "attack_cat",
    "dur",
    "proto",
    "sbytes",
    "dbytes",
]

NOISE_SCALE_DURATION: float = 0.15
NOISE_SCALE_BYTES: float = 0.12


class BaselineResult(NamedTuple):
    frames: dict[str, pd.DataFrame]
    manifest: dict[str, Any]


def _build_uniform_subsampling(
    rng: np.random.Generator,
    split_manifest: dict[str, Any],
    released_count: int,
) -> pd.DataFrame:
    """Uniformly subsample `released_count` records from the D_G pool."""
    if released_count == 0:
        return pd.DataFrame(columns=BASELINE_COLUMNS)

    dg_counts = np.array(
        [int(split_manifest["per_class"][cls_name]["D_G"]) for cls_name in CLASS_NAMES],
        dtype=float,
    )
    probs = dg_counts / dg_counts.sum()
    sampled_classes = rng.choice(CLASS_NAMES, size=released_count, replace=True, p=probs)

    rows: list[dict[str, Any]] = []
    for idx, attack_cat in enumerate(sampled_classes, start=1):
        cls_name = str(attack_cat)
        dur, proto, sbytes, dbytes = _sample_features(rng, cls_name)
        rows.append(
            {
                "record_id": f"base-unif-{idx:06d}",
                "method_id": "uniform_subsampling",
                "attack_cat": cls_name,
                "dur": dur,
                "proto": proto,
                "sbytes": sbytes,
                "dbytes": dbytes,
            }
        )
    return pd.DataFrame(rows, columns=BASELINE_COLUMNS)


def _build_noise_control(
    rng: np.random.Generator,
    released: pd.DataFrame,
    released_count: int,
) -> pd.DataFrame:
    """Apply deterministic Gaussian perturbation to the released set at matched size."""
    if released_count == 0 or released.empty:
        return pd.DataFrame(columns=BASELINE_COLUMNS)

    subset = released.iloc[:released_count].reset_index(drop=True)
    dur_noise = rng.normal(0.0, NOISE_SCALE_DURATION, size=released_count)
    sbytes_mult = np.clip(1.0 + rng.normal(0.0, NOISE_SCALE_BYTES, size=released_count), 0.1, 3.0)
    dbytes_mult = np.clip(1.0 + rng.normal(0.0, NOISE_SCALE_BYTES, size=released_count), 0.0, 3.0)

    rows: list[dict[str, Any]] = []
    for idx in range(released_count):
        row = subset.iloc[idx]
        noisy_dur = round(max(0.0, float(row["dur"]) + float(dur_noise[idx])), 6)
        noisy_sbytes = max(0, int(round(float(row["sbytes"]) * float(sbytes_mult[idx]))))
        noisy_dbytes = max(0, int(round(float(row["dbytes"]) * float(dbytes_mult[idx]))))
        rows.append(
            {
                "record_id": f"base-noise-{idx + 1:06d}",
                "method_id": "noise",
                "attack_cat": str(row["attack_cat"]),
                "dur": noisy_dur,
                "proto": str(row["proto"]),
                "sbytes": noisy_sbytes,
                "dbytes": noisy_dbytes,
            }
        )
    return pd.DataFrame(rows, columns=BASELINE_COLUMNS)


def _per_class_counts(df: pd.DataFrame) -> dict[str, int]:
    counts = {cls_name: 0 for cls_name in CLASS_NAMES}
    if not df.empty:
        vc = df["attack_cat"].value_counts()
        for cls_name in CLASS_NAMES:
            counts[cls_name] = int(vc.get(cls_name, 0))
    return counts


def build_baselines(
    config: RunConfig,
    split_manifest: dict[str, Any],
    released: pd.DataFrame,
) -> BaselineResult:
    """Build requested baseline controls trimmed to the actually released record count."""
    streams = derive_rng_streams(config.seed)
    base_rng = streams.baselines

    released_count = int(len(released))
    frames: dict[str, pd.DataFrame] = {}
    methods_manifest: list[dict[str, Any]] = []

    for method in config.baselines:
        if method == "uniform_subsampling":
            df = _build_uniform_subsampling(base_rng, split_manifest, released_count)
            frames[method] = df
            methods_manifest.append(
                {
                    "method_id": "uniform_subsampling",
                    "display_name": "Uniform subsampling (D_G)",
                    "status": "implemented",
                    "status_label": "Implemented",
                    "target_size": released_count,
                    "row_count": len(df),
                    "has_data": True,
                    "configuration": {
                        "source": "D_G",
                        "sampling": "uniform_proportional_to_D_G",
                        "matched_to": "released_count",
                    },
                    "per_class_counts": _per_class_counts(df),
                }
            )
        elif method == "noise":
            df = _build_noise_control(base_rng, released, released_count)
            frames[method] = df
            methods_manifest.append(
                {
                    "method_id": "noise",
                    "display_name": "Noise-based control",
                    "status": "implemented",
                    "status_label": "Implemented",
                    "target_size": released_count,
                    "row_count": len(df),
                    "has_data": True,
                    "configuration": {
                        "mechanism": "gaussian_feature_perturbation",
                        "dur_std": NOISE_SCALE_DURATION,
                        "bytes_rel_std": NOISE_SCALE_BYTES,
                        "matched_to": "released_count",
                    },
                    "per_class_counts": _per_class_counts(df),
                }
            )
        elif method == "dp":
            methods_manifest.append(
                {
                    "method_id": "dp",
                    "display_name": "Differentially private generator (DP)",
                    "status": "not_implemented",
                    "status_label": "Not implemented",
                    "target_size": None,
                    "row_count": 0,
                    "has_data": False,
                    "configuration": {
                        "note": "DP baseline is not implemented in v1.",
                    },
                    "per_class_counts": {},
                }
            )

    manifest: dict[str, Any] = {
        "released_count": released_count,
        "requested_target_size": config.target_size,
        "underfilled": released_count < config.target_size,
        "matched_size_reason": (
            "Each implemented baseline is trimmed to the actually released count "
            "so privacy and utility comparisons remain at matched sample size."
        ),
        "methods": methods_manifest,
        "simulated": True,
    }

    return BaselineResult(frames=frames, manifest=manifest)
