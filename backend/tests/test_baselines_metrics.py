import pandas as pd

from app.core.baselines import BASELINE_COLUMNS, build_baselines
from app.core.config import CLASS_NAMES, RunConfig, get_preset
from app.core.metrics import LIMITS_STATEMENT, compute_all_metrics
from app.core.rng import derive_generator
from app.core.simulate import simulate_release
from app.core.splits import generate_split_manifest


def _run_pipeline(cfg: RunConfig):
    split_manifest = generate_split_manifest(derive_generator(cfg.seed, "split"))
    sim = simulate_release(cfg, split_manifest, run_id="test-run")
    baselines = build_baselines(cfg, split_manifest, sim.released)
    privacy, utility = compute_all_metrics(
        cfg,
        split_manifest,
        sim.summary,
        sim.released,
        sim.released_risk,
        baselines.manifest,
    )
    return split_manifest, sim, baselines, privacy, utility


def test_baseline_sizes_match_released_count_even_when_underfilled() -> None:
    cfg = get_preset("underfilled_rare_class")
    _, sim, baselines, _, _ = _run_pipeline(cfg)

    released_count = len(sim.released)
    assert released_count < cfg.target_size
    assert baselines.manifest["released_count"] == released_count
    assert baselines.manifest["underfilled"] is True

    for method in ("uniform_subsampling", "noise"):
        df = baselines.frames[method]
        assert list(df.columns) == BASELINE_COLUMNS
        assert len(df) == released_count

    for entry in baselines.manifest["methods"]:
        assert entry["status"] == "implemented"
        assert entry["target_size"] == released_count
        assert entry["row_count"] == released_count


def test_dp_baseline_marked_not_implemented_with_no_data() -> None:
    cfg = RunConfig(baselines=["uniform_subsampling", "noise", "dp"])
    _, _, baselines, _, utility = _run_pipeline(cfg)

    assert "dp" not in baselines.frames
    dp_entries = [m for m in baselines.manifest["methods"] if m["method_id"] == "dp"]
    assert len(dp_entries) == 1
    assert dp_entries[0]["status"] == "not_implemented"
    assert dp_entries[0]["status_label"] == "Not implemented"
    assert dp_entries[0]["has_data"] is False
    assert dp_entries[0]["row_count"] == 0

    assert utility["baselines"]["dp"]["status"] == "not_implemented"


def test_worms_privacy_interval_wider_than_analysis() -> None:
    cfg = get_preset("typical")
    split_manifest, _, _, privacy, _ = _run_pipeline(cfg)

    assert privacy["limits_statement"] == LIMITS_STATEMENT
    assert privacy["simulated"] is True

    worms = privacy["per_class"]["Worms"]
    analysis = privacy["per_class"]["Analysis"]

    assert worms["n_holdout"] == split_manifest["per_class"]["Worms"]["D_H"] == 26
    assert analysis["n_holdout"] == split_manifest["per_class"]["Analysis"]["D_H"] == 400

    for metric_key in ("tpr_at_1pct_fpr", "tpr_at_5pct_fpr"):
        worms_ci = worms["intervals"][metric_key]
        analysis_ci = analysis["intervals"][metric_key]
        worms_width = worms_ci["high"] - worms_ci["low"]
        analysis_width = analysis_ci["high"] - analysis_ci["low"]
        assert worms_width > analysis_width, (
            f"Expected Worms CI ({worms_width:.4f}) to be wider than Analysis CI "
            f"({analysis_width:.4f}) for {metric_key}"
        )

    overall = privacy["overall"]
    assert overall["n_holdout"] == split_manifest["totals"]["D_H"]
    assert 0.5 <= overall["roc_auc"] <= 0.99
    assert 0.0 <= overall["attack_advantage"] <= 1.0


def test_utility_low_fill_reduces_worms_recall_and_fidelity_present() -> None:
    cfg = get_preset("underfilled_rare_class")
    _, sim, _, _, utility = _run_pipeline(cfg)

    assert sim.summary["per_class"]["Worms"]["fill_rate"] < 0.60
    assert 0.74 <= utility["real_only"]["macro_f1"] <= 0.82

    real_worms_recall = utility["real_only"]["per_class_recall"]["Worms"]
    aug_worms_recall = utility["augmented"]["per_class_recall"]["Worms"]
    assert aug_worms_recall < real_worms_recall

    for regime_key in ("real_only", "synthetic_only", "augmented"):
        regime = utility[regime_key]
        assert set(regime["per_class_recall"].keys()) == set(CLASS_NAMES)
        assert 0.0 <= regime["macro_f1"] <= 1.0
        assert 0.0 <= regime["rare_class_pr_auc"] <= 1.0

    fidelity = utility["fidelity"]
    assert 0.0 <= fidelity["distribution_similarity"] <= 1.0
    assert 0.0 <= fidelity["correlation_preservation"] <= 1.0
    dcr = fidelity["distance_to_closest_record"]
    assert 0.0 < dcr["p05"] <= dcr["median"] <= 1.0
    assert 0.0 < dcr["mean"] <= 1.0


def test_same_seed_gives_identical_baselines_and_metrics() -> None:
    cfg = RunConfig(seed=101, baselines=["uniform_subsampling", "noise", "dp"])
    _, _, base_1, priv_1, util_1 = _run_pipeline(cfg)
    _, _, base_2, priv_2, util_2 = _run_pipeline(cfg)

    assert base_1.manifest == base_2.manifest
    for key in base_1.frames:
        pd.testing.assert_frame_equal(base_1.frames[key], base_2.frames[key])
    assert priv_1 == priv_2
    assert util_1 == util_2
