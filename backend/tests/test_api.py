from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.api.routes import get_runs_dir
from app.core.metrics import LIMITS_STATEMENT
from app.main import app


@pytest.fixture()
def client(tmp_path: Path):
    app.dependency_overrides[get_runs_dir] = lambda: tmp_path
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


def test_presets_and_dataflow(client: TestClient) -> None:
    presets_resp = client.get("/presets")
    assert presets_resp.status_code == 200
    presets_body = presets_resp.json()
    assert presets_body["simulated"] is True
    names = {p["name"] for p in presets_body["presets"]}
    assert names == {"typical", "underfilled_rare_class", "high_threshold"}

    df_resp = client.get("/dataflow")
    assert df_resp.status_code == 200
    df_body = df_resp.json()
    assert df_body["simulated"] is True
    node_ids = [n["id"] for n in df_body["nodes"]]
    assert node_ids == [f"M{i}" for i in range(9)]
    assert len(df_body["edges"]) > 0
    assert all("source" in e and "target" in e and "artifact" in e for e in df_body["edges"])


def test_full_run_lifecycle_demo_speed_zero(client: TestClient) -> None:
    # Create run with demo_speed=0
    create_resp = client.post("/runs", json={"demo_speed": 0, "seed": 42, "tau": 0.42})
    assert create_resp.status_code == 200
    create_body = create_resp.json()
    assert create_body["simulated"] is True
    run_id = create_body["run_id"]
    assert run_id.startswith("run_")

    # Also test creating from preset name
    preset_resp = client.post("/runs", json={"preset": "underfilled_rare_class", "demo_speed": 0})
    assert preset_resp.status_code == 200
    assert preset_resp.json()["simulated"] is True

    # GET /runs
    list_resp = client.get("/runs")
    assert list_resp.status_code == 200
    list_body = list_resp.json()
    assert list_body["simulated"] is True
    assert any(r["run_id"] == run_id and "created_at" in r and "status" in r for r in list_body["runs"])

    # GET /runs/{id}
    run_resp = client.get(f"/runs/{run_id}")
    assert run_resp.status_code == 200
    run_body = run_resp.json()
    assert run_body["simulated"] is True
    assert run_body["manifest"]["run_id"] == run_id
    assert run_body["stage_status"]["overall_status"] == "completed"

    # GET /runs/{id}/status
    status_resp = client.get(f"/runs/{run_id}/status")
    assert status_resp.status_code == 200
    status_body = status_resp.json()
    assert status_body["simulated"] is True
    assert status_body["progress"] == 1.0
    assert status_body["overall_status"] == "completed"
    assert len(status_body["stages"]) == 12
    assert len(status_body["logs"]) > 0

    # GET /runs/{id}/artifacts
    arts_resp = client.get(f"/runs/{run_id}/artifacts")
    assert arts_resp.status_code == 200
    arts_body = arts_resp.json()
    assert arts_body["simulated"] is True
    assert len(arts_body["artifacts"]) >= 14
    assert all(a["available"] is True for a in arts_body["artifacts"])
    assert all("checksum" in a and "producer" in a and "consumers" in a for a in arts_body["artifacts"])

    # GET /runs/{id}/artifacts/{name} — Parquet table paginated
    table_resp = client.get(f"/runs/{run_id}/artifacts/attempt_log.parquet?page=1&page_size=25")
    assert table_resp.status_code == 200
    table_body = table_resp.json()
    assert table_body["simulated"] is True
    assert table_body["kind"] == "table"
    assert len(table_body["rows"]) == 25
    assert table_body["total"] >= 1000

    # GET /runs/{id}/artifacts/{name} — JSON whole (split_manifest has counts & access log, no D_H hashes)
    split_resp = client.get(f"/runs/{run_id}/artifacts/split_manifest.json")
    assert split_resp.status_code == 200
    split_body = split_resp.json()
    assert split_body["simulated"] is True
    assert split_body["kind"] == "json"
    assert split_body["data"]["hash_overlap"] == 0
    assert all(e["stage"] == "privacy_audit" for e in split_body["data"]["dh_access_log"])
    assert "record_ids" not in split_body["data"]

    # GET /runs/{id}/artifacts/{name}/download
    dl_resp = client.get(f"/runs/{run_id}/artifacts/scorecard.md/download")
    assert dl_resp.status_code == 200
    assert LIMITS_STATEMENT in dl_resp.text

    # GET /runs/{id}/whatif — counts change when tau changes
    wi_low = client.get(f"/runs/{run_id}/whatif?tau=0.25")
    wi_high = client.get(f"/runs/{run_id}/whatif?tau=0.75")
    assert wi_low.status_code == 200
    assert wi_high.status_code == 200
    assert wi_low.json()["simulated"] is True
    assert wi_high.json()["simulated"] is True
    assert wi_low.json()["summary"]["accepted"] < wi_high.json()["summary"]["accepted"]
    assert len(wi_low.json()["risk_histogram"]) == 20

    # GET /runs/{id}/scorecard
    sc_resp = client.get(f"/runs/{run_id}/scorecard")
    assert sc_resp.status_code == 200
    sc_body = sc_resp.json()
    assert sc_body["simulated"] is True
    assert LIMITS_STATEMENT in sc_body["scorecard_md"]
    assert sc_body["limits_statement"] == LIMITS_STATEMENT
    assert "privacy" in sc_body["metrics"] and "utility" in sc_body["metrics"]


def test_404_and_409_behaviour(client: TestClient) -> None:
    # 404 unknown run
    r_missing = client.get("/runs/run_does_not_exist")
    assert r_missing.status_code == 404
    assert r_missing.json()["simulated"] is True
    assert "not found" in r_missing.json()["detail"].lower()

    # Create slow run (demo_speed=0.05) so downstream stages are not completed yet
    create_resp = client.post("/runs", json={"demo_speed": 0.05})
    assert create_resp.status_code == 200
    run_id = create_resp.json()["run_id"]

    # 404 unknown artifact
    r_art_404 = client.get(f"/runs/{run_id}/artifacts/nonexistent.parquet")
    assert r_art_404.status_code == 404
    assert r_art_404.json()["simulated"] is True

    # 409 artifact requested before producing stage completes
    r_art_409 = client.get(f"/runs/{run_id}/artifacts/released.parquet")
    assert r_art_409.status_code == 409
    assert r_art_409.json()["simulated"] is True
    assert "not available" in r_art_409.json()["detail"].lower()

    r_dl_409 = client.get(f"/runs/{run_id}/artifacts/released.parquet/download")
    assert r_dl_409.status_code == 409

    r_sc_409 = client.get(f"/runs/{run_id}/scorecard")
    assert r_sc_409.status_code == 409
    assert r_sc_409.json()["simulated"] is True


def test_swagger_docs_and_openapi_expose_all_endpoints(client: TestClient) -> None:
    docs_resp = client.get("/docs")
    assert docs_resp.status_code == 200
    assert "Swagger UI" in docs_resp.text

    schema = client.get("/openapi.json").json()
    paths = set(schema["paths"].keys())
    expected_paths = {
        "/health",
        "/presets",
        "/dataflow",
        "/runs",
        "/runs/{run_id}",
        "/runs/{run_id}/status",
        "/runs/{run_id}/artifacts",
        "/runs/{run_id}/artifacts/{artifact_name}",
        "/runs/{run_id}/artifacts/{artifact_name}/download",
        "/runs/{run_id}/whatif",
        "/runs/{run_id}/scorecard",
    }
    assert expected_paths.issubset(paths)
