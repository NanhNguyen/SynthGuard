from pathlib import Path

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app.api.routes import get_runs_dir
from app.core.artifacts import sha256_file
from app.core.config import CLASS_NAMES, PRESETS
from app.core.metrics import LIMITS_STATEMENT
from app.main import app


@pytest.mark.parametrize("preset_name", list(PRESETS.keys()))
def test_preset_full_demo_path_and_invariants(tmp_path: Path, preset_name: str) -> None:
    app.dependency_overrides[get_runs_dir] = lambda: tmp_path
    try:
        with TestClient(app) as client:
            # 1. Launcher: create run from preset with demo_speed=0
            create_resp = client.post(
                "/runs",
                json={"preset": preset_name, "demo_speed": 0},
            )
            assert create_resp.status_code == 200
            run_id = create_resp.json()["run_id"]
            assert create_resp.json()["simulated"] is True

            # 2. Timeline: /runs/{id} and /runs/{id}/status
            run_detail = client.get(f"/runs/{run_id}").json()
            assert run_detail["simulated"] is True
            cfg = run_detail["config"]
            saved_summary = run_detail["manifest"]["summary"]

            status_resp = client.get(f"/runs/{run_id}/status").json()
            assert status_resp["overall_status"] == "completed"
            assert status_resp["progress"] == 1.0

            # 3. Data and splits: disjointness and D_H access log
            split_resp = client.get(
                f"/runs/{run_id}/artifacts/split_manifest.json"
            ).json()
            split_data = split_resp["data"]
            assert split_data["hash_overlap"] == 0
            assert len(split_data["dh_access_log"]) >= 1
            assert all(
                e["stage"] == "privacy_audit" for e in split_data["dh_access_log"]
            )
            assert "record_ids" not in split_data

            # 4. Generate, score, release invariants
            run_dir = tmp_path / run_id
            released_risk = pd.read_parquet(run_dir / "released_risk.parquet")
            attempt_log = pd.read_parquet(run_dir / "attempt_log.parquet")

            # Invariant: no released record has risk above tau
            assert (released_risk["risk_score"] <= cfg["tau"]).all()

            # Invariant: every slot has 1..max_attempts attempts and 1 final decision
            total_slots = sum(cfg["quotas"].values())
            assert attempt_log["slot_id"].nunique() == total_slots
            for _, grp in attempt_log.groupby("slot_id", sort=False):
                decisions = list(grp["decision"])
                assert 1 <= len(decisions) <= cfg["max_attempts"]
                assert sum(d in ("ACCEPTED", "DROPPED") for d in decisions) == 1
                assert decisions[-1] in ("ACCEPTED", "DROPPED")
                assert all(d == "REGENERATED" for d in decisions[:-1])

            # Invariant: accepted + dropped slots == total slots
            assert (
                saved_summary["accepted"] + saved_summary["dropped_slots"]
                == total_slots
            )

            # Invariant: what-if with saved tau equals saved run summary
            wi_same = client.get(
                f"/runs/{run_id}/whatif?tau={cfg['tau']}"
            ).json()
            assert wi_same["summary"] == saved_summary
            assert len(wi_same["risk_histogram"]) == 20

            # 5. Baselines: sizes equal released count
            base_manifest = client.get(
                f"/runs/{run_id}/artifacts/baseline_manifest.json"
            ).json()["data"]
            released_count = saved_summary["accepted"]
            assert base_manifest["released_count"] == released_count
            for method in base_manifest["methods"]:
                if method["status"] == "implemented":
                    assert method["target_size"] == released_count
                    assert method["row_count"] == released_count

            # 6. Evaluation: privacy & utility
            privacy = client.get(
                f"/runs/{run_id}/artifacts/privacy_metrics.json"
            ).json()["data"]
            utility = client.get(
                f"/runs/{run_id}/artifacts/utility_metrics.json"
            ).json()["data"]
            assert privacy["limits_statement"] == LIMITS_STATEMENT

            worms_ci = privacy["per_class"]["Worms"]["intervals"]["tpr_at_5pct_fpr"]
            analysis_ci = privacy["per_class"]["Analysis"]["intervals"]["tpr_at_5pct_fpr"]
            assert (worms_ci["high"] - worms_ci["low"]) > (
                analysis_ci["high"] - analysis_ci["low"]
            )

            if preset_name == "underfilled_rare_class":
                assert saved_summary["per_class"]["Worms"]["status"] == "underfilled"
                assert (
                    utility["augmented"]["per_class_recall"]["Worms"]
                    < utility["real_only"]["per_class_recall"]["Worms"]
                )

            # 7. Scorecard & downloads
            scorecard = client.get(f"/runs/{run_id}/scorecard").json()
            assert scorecard["simulated"] is True
            assert LIMITS_STATEMENT in scorecard["scorecard_md"]
            assert client.get(
                f"/runs/{run_id}/artifacts/scorecard.md/download"
            ).status_code == 200
            assert client.get(
                f"/runs/{run_id}/artifacts/metrics.json/download"
            ).status_code == 200

            # 8. Artifacts & dataflow
            dataflow = client.get("/dataflow").json()
            assert len(dataflow["nodes"]) == 9
            registry = client.get(f"/runs/{run_id}/artifacts").json()["artifacts"]
            for art in registry:
                assert art["available"] is True
                assert art["checksum"] == sha256_file(run_dir / art["name"])
                r_art = client.get(f"/runs/{run_id}/artifacts/{art['name']}")
                assert r_art.status_code == 200
                assert r_art.json()["simulated"] is True

            # Verify all 4 classes present across per-class summaries
            assert set(saved_summary["per_class"].keys()) == set(CLASS_NAMES)
    finally:
        app.dependency_overrides.clear()
