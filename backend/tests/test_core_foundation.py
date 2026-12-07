import pytest
from pydantic import ValidationError

from app.core.config import CLASS_NAMES, PRESETS, RunConfig, get_preset
from app.core.rng import RNG_PURPOSES, derive_generator, derive_rng_streams
from app.core.splits import (
    DATASET_PROFILE,
    IDS_TEST_COUNT,
    build_splits,
    generate_split_manifest,
)


def test_run_config_defaults() -> None:
    cfg = RunConfig()
    assert cfg.dataset == "UNSW-NB15"
    assert cfg.generator == "CTGAN"
    assert cfg.quotas == {
        "Analysis": 300,
        "Backdoor": 300,
        "Shellcode": 300,
        "Worms": 100,
    }
    assert cfg.target_size == 1000
    assert cfg.tau == 0.42
    assert cfg.max_attempts == 5
    assert cfg.seed == 42
    assert cfg.baselines == ["uniform_subsampling", "noise"]
    assert cfg.demo_speed == 1.0


def test_run_config_validation() -> None:
    with pytest.raises(ValidationError):
        RunConfig(tau=-0.01)
    with pytest.raises(ValidationError):
        RunConfig(tau=1.01)
    with pytest.raises(ValidationError):
        RunConfig(max_attempts=0)
    with pytest.raises(ValidationError):
        RunConfig(max_attempts=11)
    with pytest.raises(ValidationError):
        RunConfig(generator="GAN")  # type: ignore[arg-type]
    with pytest.raises(ValidationError):
        RunConfig(quotas={"Analysis": 100})
    with pytest.raises(ValidationError):
        RunConfig(quotas={"Analysis": -1, "Backdoor": 0, "Shellcode": 0, "Worms": 0})


def test_presets_exist_and_are_valid() -> None:
    assert set(PRESETS.keys()) == {"typical", "underfilled_rare_class", "high_threshold"}

    typical = get_preset("typical")
    underfilled = get_preset("underfilled_rare_class")
    high = get_preset("high_threshold")

    assert typical == RunConfig()
    assert underfilled.tau < typical.tau < high.tau
    assert underfilled.max_attempts <= typical.max_attempts

    # Verify that returning a preset returns an independent copy
    typical.tau = 0.99
    assert PRESETS["typical"].tau == 0.42


def test_rng_streams_deterministic_and_independent() -> None:
    streams_a = derive_rng_streams(42)
    streams_b = derive_rng_streams(42)
    streams_c = derive_rng_streams(99)

    assert tuple(streams_a.stream_seeds.keys()) == RNG_PURPOSES

    draws_a = {p: streams_a.get(p).random(5).tolist() for p in RNG_PURPOSES}
    draws_b = {p: streams_b.get(p).random(5).tolist() for p in RNG_PURPOSES}
    draws_c = {p: streams_c.get(p).random(5).tolist() for p in RNG_PURPOSES}

    # Same seed gives identical streams
    assert draws_a == draws_b

    # Different seed gives different streams
    for purpose in RNG_PURPOSES:
        assert draws_a[purpose] != draws_c[purpose]

    # Different purposes within the same seed are independent
    unique_draws = {tuple(v) for v in draws_a.values()}
    assert len(unique_draws) == len(RNG_PURPOSES)

    # Single-purpose helper matches full stream derivation
    single_split = derive_generator(42, "split").random(5).tolist()
    assert single_split == draws_a["split"]


def test_splits_counts_add_up() -> None:
    rng = derive_generator(42, "split")
    result = build_splits(rng)
    manifest = result.manifest

    assert manifest["dataset"] == "UNSW-NB15"
    assert manifest["IDS_TEST"] == IDS_TEST_COUNT
    assert manifest["hash_overlap"] == 0
    assert manifest["simulated"] is True

    expected_counts = {
        "Analysis": (2000, 1200, 400, 400),
        "Backdoor": (1746, 1048, 349, 349),
        "Shellcode": (1133, 680, 226, 227),
        "Worms": (130, 78, 26, 26),
    }

    for cls_name in CLASS_NAMES:
        row = manifest["per_class"][cls_name]
        total, d_g, d_s, d_h = expected_counts[cls_name]
        assert row["total"] == DATASET_PROFILE[cls_name] == total
        assert row["D_G"] == d_g
        assert row["D_S"] == d_s
        assert row["D_H"] == d_h
        assert row["D_G"] + row["D_S"] + row["D_H"] == row["total"]

        # Record ID counts match manifest counts
        assert len(result.record_ids[cls_name]["D_G"]) == d_g
        assert len(result.record_ids[cls_name]["D_S"]) == d_s
        assert len(result.record_ids[cls_name]["D_H"]) == d_h

    totals = manifest["totals"]
    assert totals["total"] == sum(DATASET_PROFILE.values())
    assert totals["D_G"] + totals["D_S"] + totals["D_H"] == totals["total"]


def test_splits_sets_are_disjoint_and_dh_sealed() -> None:
    result = build_splits(derive_generator(42, "split"))

    all_g = result.all_ids_for_split("D_G")
    all_s = result.all_ids_for_split("D_S")
    all_h = result.all_ids_for_split("D_H")

    assert all_g.isdisjoint(all_s)
    assert all_g.isdisjoint(all_h)
    assert all_s.isdisjoint(all_h)
    assert len(all_g) + len(all_s) + len(all_h) == sum(DATASET_PROFILE.values())

    # D_H access log lists only privacy_audit
    access_log = result.manifest["dh_access_log"]
    assert len(access_log) >= 1
    assert all(entry["stage"] == "privacy_audit" for entry in access_log)

    # Manifest does not expose any D_H hashes
    manifest_str = str(result.manifest)
    sample_dh_hash = result.record_ids["Worms"]["D_H"][0]
    assert sample_dh_hash not in manifest_str


def test_splits_determinism_and_seed_sensitivity() -> None:
    res_1 = build_splits(derive_generator(42, "split"))
    res_2 = build_splits(derive_generator(42, "split"))
    res_other = build_splits(derive_generator(123, "split"))

    assert res_1.manifest == res_2.manifest
    assert res_1.record_ids == res_2.record_ids
    assert generate_split_manifest(derive_generator(42, "split")) == res_1.manifest

    # Different seed produces identical counts but different hashes
    assert res_1.manifest == res_other.manifest
    assert res_1.record_ids != res_other.record_ids
    assert res_1.all_ids_for_split("D_G").isdisjoint(res_other.all_ids_for_split("D_G"))
    assert res_1.all_ids_for_split("D_H").isdisjoint(res_other.all_ids_for_split("D_H"))
