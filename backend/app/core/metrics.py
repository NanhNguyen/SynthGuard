from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd

from app.core.config import CLASS_NAMES, RunConfig
from app.core.rng import derive_rng_streams

LIMITS_STATEMENT = (
    "Risk is empirical, not guaranteed. A low score means the attacks we tried "
    "failed, not that the data is anonymous."
)

# 95% two-sided normal quantile
Z_95 = 1.96

# Real-only (TRTR) baseline per-class recall anchors for UNSW-NB15 rare classes
REAL_ONLY_RECALL_BASE: dict[str, float] = {
    "Analysis": 0.81,
    "Backdoor": 0.79,
    "Shellcode": 0.76,
    "Worms": 0.58,
}


def _normal_ci_95(p: float, n: int) -> dict[str, float]:
    """95% normal-approximation confidence interval for a proportion with sample size n.

    Formula: p +/- 1.96 * sqrt(p * (1 - p) / n), clipped to [0, 1].
    Smaller holdout classes (e.g. Worms with n_holdout=26) naturally yield wider intervals
    than larger classes (e.g. Analysis with n_holdout=400).
    """
    if n <= 0:
        return {"low": 0.0, "high": 1.0}
    se = float(np.sqrt(max(p * (1.0 - p), 1e-9) / n))
    low = round(float(np.clip(p - Z_95 * se, 0.0, 1.0)), 4)
    high = round(float(np.clip(p + Z_95 * se, 0.0, 1.0)), 4)
    return {"low": low, "high": high}


def _compute_privacy_entry(
    mean_risk: float,
    n_holdout: int,
    rng: np.random.Generator,
) -> dict[str, Any]:
    """Structured synthetic privacy audit metrics derived from mean released risk and holdout size.

    Formulas (simulated):
    - tpr_at_1pct_fpr = clip(0.01 + 0.08 * mean_risk + N(0, 0.002), 0, 1)
    - tpr_at_5pct_fpr = clip(0.05 + 0.22 * mean_risk + N(0, 0.005), tpr_at_1pct_fpr, 1)
    - roc_auc         = clip(0.50 + 0.35 * mean_risk + N(0, 0.008), 0.50, 0.99)
    - attack_advantage = clip(2 * (roc_auc - 0.50), 0, 1)
    """
    tpr_1 = round(
        float(np.clip(0.01 + 0.08 * mean_risk + rng.normal(0.0, 0.002), 0.0, 1.0)),
        4,
    )
    tpr_5 = round(
        float(np.clip(0.05 + 0.22 * mean_risk + rng.normal(0.0, 0.005), tpr_1, 1.0)),
        4,
    )
    roc_auc = round(
        float(np.clip(0.50 + 0.35 * mean_risk + rng.normal(0.0, 0.008), 0.50, 0.99)),
        4,
    )
    attack_advantage = round(float(np.clip(2.0 * (roc_auc - 0.50), 0.0, 1.0)), 4)

    return {
        "n_holdout": int(n_holdout),
        "mean_released_risk": round(float(mean_risk), 4),
        "tpr_at_1pct_fpr": tpr_1,
        "tpr_at_5pct_fpr": tpr_5,
        "intervals": {
            "tpr_at_1pct_fpr": _normal_ci_95(tpr_1, n_holdout),
            "tpr_at_5pct_fpr": _normal_ci_95(tpr_5, n_holdout),
        },
        "roc_auc": roc_auc,
        "attack_advantage": attack_advantage,
    }


def compute_privacy_metrics(
    config: RunConfig,
    split_manifest: dict[str, Any],
    simulation_summary: dict[str, Any],
    rng: np.random.Generator | None = None,
) -> dict[str, Any]:
    """Compute simulated per-class and overall privacy audit metrics against sealed D_H."""
    metrics_rng = rng if rng is not None else derive_rng_streams(config.seed).metrics

    per_class: dict[str, dict[str, Any]] = {}
    weighted_risk_num = 0.0
    weighted_risk_den = 0

    for cls_name in CLASS_NAMES:
        n_holdout = int(split_manifest["per_class"][cls_name]["D_H"])
        cls_summary = simulation_summary["per_class"][cls_name]
        mean_risk = cls_summary["mean_released_risk"]
        effective_mean_risk = float(mean_risk) if mean_risk is not None else 0.0

        accepted = int(cls_summary["accepted"])
        weighted_risk_num += effective_mean_risk * accepted
        weighted_risk_den += accepted

        per_class[cls_name] = _compute_privacy_entry(
            effective_mean_risk, n_holdout, metrics_rng
        )

    overall_holdout = int(split_manifest["totals"]["D_H"])
    overall_mean_risk = (
        weighted_risk_num / weighted_risk_den if weighted_risk_den > 0 else 0.0
    )
    overall = _compute_privacy_entry(overall_mean_risk, overall_holdout, metrics_rng)

    return {
        "per_class": per_class,
        "overall": overall,
        "limits_statement": LIMITS_STATEMENT,
        "simulated": True,
    }


def _build_regime_metrics(
    recalls: dict[str, float],
    macro_f1_offset: float,
    pr_auc_base: float,
    rng: np.random.Generator,
) -> dict[str, Any]:
    """Package per-class recall, Macro-F1, and rare-class PR-AUC for one training regime."""
    clipped_recalls = {
        cls_name: round(float(np.clip(val, 0.05, 0.99)), 4)
        for cls_name, val in recalls.items()
    }
    mean_recall = float(np.mean(list(clipped_recalls.values())))
    macro_f1 = round(
        float(np.clip(mean_recall + macro_f1_offset + rng.normal(0.0, 0.004), 0.10, 0.99)),
        4,
    )
    rare_class_pr_auc = round(
        float(np.clip(pr_auc_base + rng.normal(0.0, 0.006), 0.05, 0.99)),
        4,
    )
    return {
        "status": "implemented",
        "macro_f1": macro_f1,
        "per_class_recall": clipped_recalls,
        "rare_class_pr_auc": rare_class_pr_auc,
    }


def compute_utility_metrics(
    config: RunConfig,
    simulation_summary: dict[str, Any],
    released: pd.DataFrame,
    released_risk: pd.DataFrame,
    baseline_manifest: dict[str, Any],
    rng: np.random.Generator | None = None,
) -> dict[str, Any]:
    """Compute simulated IDS utility (TRTR, TSTR, augmented, baselines) and data fidelity.

    Formulas (simulated):
    - real_only (TRTR): Macro-F1 anchored around ~0.78 using REAL_ONLY_RECALL_BASE.
    - synthetic_only (TSTR): scales with overall fill_rate; lower than TRTR because it
      trains solely on synthetic samples.
    - augmented (real + SynthGuard released):
      * For most classes, gain scales smoothly with class fill_rate.
      * For Worms: when fill_rate < 0.60, heavy filtering strips minority modes and
        causes a recall drop below real_only (-0.03 to -0.09). This ensures the
        simulation does not always make SynthGuard win.
    - uniform_subsampling: modest recall gain even when SynthGuard is underfilled
      (since it draws from D_G without rejecting high-risk rare patterns), illustrating
      the privacy-utility trade-off.
    - noise: additive feature perturbation degrades Macro-F1 and rare-class PR-AUC.
    - dp: marked not_implemented with no scores.
    - fidelity: distribution_similarity, correlation_preservation, distance_to_closest_record
      derived deterministically from fill_rate, generator, and mean released risk.
    """
    metrics_rng = rng if rng is not None else derive_rng_streams(config.seed).metrics

    gen_shift = 0.012 if config.generator == "CTGAN" else -0.006
    overall_fill = float(simulation_summary["fill_rate"])

    # 1. Real-only (TRTR) — anchored around Macro-F1 ~ 0.78
    real_recalls = {
        cls_name: REAL_ONLY_RECALL_BASE[cls_name] + float(metrics_rng.normal(0.0, 0.004))
        for cls_name in CLASS_NAMES
    }
    real_only = _build_regime_metrics(
        real_recalls,
        macro_f1_offset=0.045,
        pr_auc_base=0.64,
        rng=metrics_rng,
    )

    # 2. Synthetic-only (TSTR)
    tstr_recalls: dict[str, float] = {}
    for cls_name in CLASS_NAMES:
        cls_fill = float(simulation_summary["per_class"][cls_name]["fill_rate"])
        tstr_recalls[cls_name] = (
            real_only["per_class_recall"][cls_name]
            - 0.14
            + 0.08 * cls_fill
            + gen_shift
            + float(metrics_rng.normal(0.0, 0.005))
        )
    synthetic_only = _build_regime_metrics(
        tstr_recalls,
        macro_f1_offset=0.02,
        pr_auc_base=0.46 + 0.12 * overall_fill + gen_shift,
        rng=metrics_rng,
    )

    # 3. Augmented (Real + SynthGuard released)
    aug_recalls: dict[str, float] = {}
    for cls_name in CLASS_NAMES:
        base_r = real_only["per_class_recall"][cls_name]
        cls_fill = float(simulation_summary["per_class"][cls_name]["fill_rate"])

        if cls_name == "Worms" and cls_fill < 0.60:
            # Explicit trade-off case: low fill rate for Worms degrades recall below real_only
            shortfall = (0.60 - cls_fill) / 0.60
            delta = -(0.03 + 0.06 * shortfall)
        elif cls_name == "Worms":
            delta = 0.05 * ((cls_fill - 0.60) / 0.40) + gen_shift
        else:
            delta = 0.035 * (cls_fill - 0.35) + 0.5 * gen_shift

        aug_recalls[cls_name] = base_r + delta + float(metrics_rng.normal(0.0, 0.003))

    worms_fill = float(simulation_summary["per_class"]["Worms"]["fill_rate"])
    aug_pr_auc = (
        0.64
        + (0.06 * overall_fill - (0.04 if worms_fill < 0.60 else 0.0))
        + gen_shift
    )
    augmented = _build_regime_metrics(
        aug_recalls,
        macro_f1_offset=0.042,
        pr_auc_base=aug_pr_auc,
        rng=metrics_rng,
    )

    # 4. Baselines
    baselines_out: dict[str, dict[str, Any]] = {}
    for method_info in baseline_manifest.get("methods", []):
        method_id = method_info["method_id"]
        if method_info["status"] != "implemented":
            baselines_out[method_id] = {
                "status": "not_implemented",
                "status_label": "Not implemented",
            }
            continue

        if method_id == "uniform_subsampling":
            unif_recalls = {
                cls_name: real_only["per_class_recall"][cls_name]
                + (0.025 if cls_name == "Worms" else 0.015)
                + float(metrics_rng.normal(0.0, 0.004))
                for cls_name in CLASS_NAMES
            }
            baselines_out[method_id] = _build_regime_metrics(
                unif_recalls,
                macro_f1_offset=0.042,
                pr_auc_base=0.665,
                rng=metrics_rng,
            )
        elif method_id == "noise":
            noise_recalls = {
                cls_name: real_only["per_class_recall"][cls_name]
                - (0.035 if cls_name == "Worms" else 0.02)
                + float(metrics_rng.normal(0.0, 0.004))
                for cls_name in CLASS_NAMES
            }
            baselines_out[method_id] = _build_regime_metrics(
                noise_recalls,
                macro_f1_offset=0.038,
                pr_auc_base=0.60,
                rng=metrics_rng,
            )

    # 5. Fidelity metrics
    mean_rel_risk = (
        float(released_risk["risk_score"].mean()) if not released_risk.empty else 0.0
    )
    dist_sim = round(
        float(np.clip(0.76 + 0.14 * overall_fill + gen_shift + metrics_rng.normal(0.0, 0.008), 0.1, 0.99)),
        4,
    )
    corr_pres = round(
        float(np.clip(0.72 + 0.16 * overall_fill + gen_shift + metrics_rng.normal(0.0, 0.008), 0.1, 0.99)),
        4,
    )
    # Distance to closest record (DCR): inversely related to mean risk (lower risk -> larger distance)
    dcr_mean = round(
        float(np.clip(0.45 - 0.30 * mean_rel_risk + metrics_rng.normal(0.0, 0.01), 0.05, 0.95)),
        4,
    )
    dcr_p05 = round(float(np.clip(dcr_mean * 0.42, 0.01, dcr_mean)), 4)
    dcr_median = round(float(np.clip(dcr_mean * 0.96, dcr_p05, 0.95)), 4)

    fidelity = {
        "distribution_similarity": dist_sim,
        "correlation_preservation": corr_pres,
        "distance_to_closest_record": {
            "mean": dcr_mean,
            "median": dcr_median,
            "p05": dcr_p05,
        },
        "released_row_count": int(len(released)),
    }

    return {
        "real_only": real_only,
        "synthetic_only": synthetic_only,
        "augmented": augmented,
        "baselines": baselines_out,
        "fidelity": fidelity,
        "simulated": True,
    }


def compute_all_metrics(
    config: RunConfig,
    split_manifest: dict[str, Any],
    simulation_summary: dict[str, Any],
    released: pd.DataFrame,
    released_risk: pd.DataFrame,
    baseline_manifest: dict[str, Any],
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Compute both privacy_metrics and utility_metrics from a single metrics RNG stream."""
    metrics_rng = derive_rng_streams(config.seed).metrics
    privacy = compute_privacy_metrics(config, split_manifest, simulation_summary, rng=metrics_rng)
    utility = compute_utility_metrics(
        config,
        simulation_summary,
        released,
        released_risk,
        baseline_manifest,
        rng=metrics_rng,
    )
    return privacy, utility
