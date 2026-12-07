import re
from datetime import datetime, timedelta
from pathlib import Path

import pandas as pd
import pytest

from app.core.artifacts import sha256_file
from app.core.config import RunConfig
from app.core.metrics import LIMITS_STATEMENT
from app.core.runs import create_run, list_runs, load_run
from app.core.stages import STAGE_IDS, stage_status

EXPECTED_FILES = {
    "config.yaml",
    "manifest.json",
    "split_manifest.json",
    "candidate_pool.parquet",
    "candidate_risk.parquet",
    "attempt_log.parquet",
    "released.parquet",
    "released_risk.parquet",
    "baseline_uniform_subsampling.parquet",
    "baseline_noise.parquet",
    "baseline_manifest.json",
    "privacy_metrics.json",
    "utility_metrics.json",
    "metrics.json",
    "scorecard.md",
}


def test_create_run_writes_all_files_and_matching_checksums(tmp_path: Path) -> None:
    cfg = RunConfig(demo_speed=1.0)
    run_id = create_run(cfg, runs_dir=tmp_path)

    assert re.match(r"^run_\d{8}_\d{6}_[0-9a-f]{4}$", run_id)

    run_dir = tmp_path / run_id
    actual_files = {p.name for p in run_dir.iterdir() if p.is_file()}
    assert actual_files == EXPECTED_FILES

    loaded = load_run(run_id, runs_dir=tmp_path)
    manifest = loaded["manifest"]

    # Check required manifest.json fields
    for field in (
        "run_id",
        "config_hash",
        "dataset_fingerprints",
        "git_commit",
        "dependencies",
        "seeds",
        "created_at",
        "mode",
    ):
        assert field in manifest
    assert manifest["mode"] == "simulated"
    assert manifest["run_id"] == run_id

    # Verify every file is in registry and every SHA-256 checksum matches disk
    registry = loaded["artifacts"]
    registry_names = {entry["name"] for entry in registry}
    assert registry_names == EXPECTED_FILES

    for entry in registry:
        file_path = run_dir / entry["name"]
        assert entry["checksum"] == sha256_file(file_path), f"Checksum mismatch for {entry['name']}"
        assert entry["producer"].startswith("M")
        assert isinstance(entry["consumers"], list)
        assert isinstance(entry["columns"], list)
        assert entry["available_after_stage"] in STAGE_IDS

    # Scorecard contains limits statement
    assert LIMITS_STATEMENT in loaded["scorecard_md"]


def test_stage_status_at_start_end_and_loop_logs(tmp_path: Path) -> None:
    cfg = RunConfig(demo_speed=1.0)
    run_id = create_run(cfg, runs_dir=tmp_path)
    loaded = load_run(run_id, runs_dir=tmp_path)
    manifest = loaded["manifest"]

    created_at = datetime.fromisoformat(manifest["created_at"])

    # At time 0: first stage running, all others pending
    status_t0 = stage_status(manifest, now=created_at)
    assert len(status_t0["stages"]) == len(STAGE_IDS)
    assert status_t0["stages"][0]["status"] == "running"
    assert all(s["status"] == "pending" for s in status_t0["stages"][1:])
    assert status_t0["overall_status"] == "running"

    # At the end: all stages completed
    total_dur = status_t0["total_duration_s"]
    status_end = stage_status(manifest, now=created_at + timedelta(seconds=total_dur + 1.0))
    assert all(s["status"] == "completed" for s in status_end["stages"])
    assert status_end["overall_status"] == "completed"

    # Loop stage logs come from real rows of attempt_log.parquet
    attempt_log = pd.read_parquet(tmp_path / run_id / "attempt_log.parquet")
    real_cand_ids = set(attempt_log["candidate_id"].tolist())
    loop_log_lines = [line for line in status_end["logs"] if "cand=" in line]
    assert len(loop_log_lines) > 0
    for line in loop_log_lines:
        match = re.search(r"cand=(cand-\d+)", line)
        assert match is not None
        assert match.group(1) in real_cand_ids


def test_stage_status_instant_when_demo_speed_zero(tmp_path: Path) -> None:
    cfg = RunConfig(demo_speed=0.0)
    run_id = create_run(cfg, runs_dir=tmp_path)
    loaded = load_run(run_id, runs_dir=tmp_path)
    manifest = loaded["manifest"]
    created_at = datetime.fromisoformat(manifest["created_at"])

    status_t0 = stage_status(manifest, now=created_at)
    assert all(s["status"] == "completed" for s in status_t0["stages"])
    assert status_t0["overall_status"] == "completed"


def test_list_runs_and_missing_run(tmp_path: Path) -> None:
    id_1 = create_run(RunConfig(seed=1, demo_speed=0.0), runs_dir=tmp_path)
    id_2 = create_run(RunConfig(seed=2, demo_speed=0.0), runs_dir=tmp_path)

    runs = list_runs(runs_dir=tmp_path)
    run_ids = [r["run_id"] for r in runs]
    assert set(run_ids) == {id_1, id_2}

    with pytest.raises(FileNotFoundError):
        load_run("run_nonexistent_0000", runs_dir=tmp_path)
