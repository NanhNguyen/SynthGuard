import pandas as pd
import pytest

from app.core.config import CLASS_NAMES, RunConfig, get_preset
from app.core.rng import derive_generator
from app.core.simulate import (
    ATTEMPT_LOG_COLUMNS,
    CANDIDATE_POOL_COLUMNS,
    CANDIDATE_RISK_COLUMNS,
    RELEASED_COLUMNS,
    RELEASED_RISK_COLUMNS,
    simulate_release,
    simulate_whatif,
)
from app.core.splits import generate_split_manifest


def _run_for_config(cfg: RunConfig):
    manifest = generate_split_manifest(derive_generator(cfg.seed, "split"))
    return simulate_release(cfg, manifest, run_id="test-run-001")


def test_output_columns_and_no_released_risk_above_tau() -> None:
    cfg = RunConfig()
    res = _run_for_config(cfg)

    assert list(res.candidate_pool.columns) == CANDIDATE_POOL_COLUMNS
    assert list(res.candidate_risk.columns) == CANDIDATE_RISK_COLUMNS
    assert list(res.attempt_log.columns) == ATTEMPT_LOG_COLUMNS
    assert list(res.released.columns) == RELEASED_COLUMNS
    assert list(res.released_risk.columns) == RELEASED_RISK_COLUMNS

    assert len(res.released) == len(res.released_risk) == res.summary["accepted"]
    assert list(res.released["candidate_id"]) == list(res.released_risk["candidate_id"])
    assert (res.released_risk["risk_score"] <= cfg.tau).all()


def test_each_slot_attempts_and_single_final_decision() -> None:
    cfg = RunConfig()
    res = _run_for_config(cfg)
    log = res.attempt_log

    assert log["slot_id"].nunique() == cfg.target_size

    final_decisions = {"ACCEPTED", "DROPPED"}
    for slot_id, group in log.groupby("slot_id", sort=False):
        attempts = list(group["attempt_no"])
        decisions = list(group["decision"])

        assert 1 <= len(attempts) <= cfg.max_attempts, f"Invalid attempt count for {slot_id}"
        assert attempts == list(range(1, len(attempts) + 1)), f"Non-sequential attempts for {slot_id}"

        final_count = sum(1 for d in decisions if d in final_decisions)
        assert final_count == 1, f"Slot {slot_id} must have exactly one final decision"
        assert decisions[-1] in final_decisions
        assert all(d == "REGENERATED" for d in decisions[:-1])

        if decisions[-1] == "DROPPED":
            assert len(attempts) == cfg.max_attempts


def test_accepted_plus_dropped_equals_total_slots() -> None:
    for preset_name in ("typical", "underfilled_rare_class", "high_threshold"):
        cfg = get_preset(preset_name)
        res = _run_for_config(cfg)
        summary = res.summary

        assert summary["target"] == cfg.target_size
        assert summary["accepted"] + summary["dropped_slots"] == cfg.target_size
        assert (
            summary["accepted"] + summary["dropped_slots"] + summary["regenerated_attempts"]
            == summary["total_candidates"]
            == len(res.candidate_pool)
            == len(res.candidate_risk)
            == len(res.attempt_log)
        )

        for cls_name in CLASS_NAMES:
            cls_sum = summary["per_class"][cls_name]
            assert cls_sum["target"] == cfg.quotas[cls_name]
            assert cls_sum["accepted"] + cls_sum["dropped_slots"] == cfg.quotas[cls_name]


def test_determinism_same_config_and_seed() -> None:
    cfg = RunConfig(seed=77, tau=0.40, max_attempts=4)
    res_1 = _run_for_config(cfg)
    res_2 = _run_for_config(cfg)

    pd.testing.assert_frame_equal(res_1.candidate_pool, res_2.candidate_pool)
    pd.testing.assert_frame_equal(res_1.candidate_risk, res_2.candidate_risk)
    pd.testing.assert_frame_equal(res_1.attempt_log, res_2.attempt_log)
    pd.testing.assert_frame_equal(res_1.released, res_2.released)
    pd.testing.assert_frame_equal(res_1.released_risk, res_2.released_risk)
    assert res_1.summary == res_2.summary


def test_underfilled_preset_leaves_worms_underfilled() -> None:
    cfg = get_preset("underfilled_rare_class")
    res = _run_for_config(cfg)

    worms = res.summary["per_class"]["Worms"]
    assert worms["accepted"] < worms["target"]
    assert worms["dropped_slots"] > 0
    assert worms["status"] == "underfilled"
    assert res.summary["status"] == "underfilled"


def test_whatif_matches_saved_summary_and_returns_20_bins() -> None:
    cfg = get_preset("typical")
    saved = _run_for_config(cfg)
    whatif_same = simulate_whatif(cfg, cfg.tau)

    assert whatif_same["summary"] == saved.summary
    assert whatif_same["recalculated_not_saved"] is True
    assert whatif_same["simulated"] is True

    hist = whatif_same["risk_histogram"]
    assert len(hist) == 20
    assert sum(b["candidate_count"] for b in hist) == saved.summary["total_candidates"]
    assert sum(b["released_count"] for b in hist) == saved.summary["accepted"]

    whatif_strict = simulate_whatif(cfg, 0.25)
    whatif_loose = simulate_whatif(cfg, 0.80)
    assert whatif_strict["summary"]["accepted"] < whatif_loose["summary"]["accepted"]

    with pytest.raises(ValueError):
        simulate_whatif(cfg, 1.5)
