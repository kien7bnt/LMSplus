"""Tests for FastAPI internal endpoints, token guard, incremental == replay parity, and state isolation."""

from __future__ import annotations

import shutil
from fastapi.testclient import TestClient

from app.main import create_app
from preprocessing.synthetic_generator import generate_synthetic_dataset
from training.train_dkt import train_and_evaluate_dkt_artifact


def test_internal_fastapi_auth_inference_and_replay_parity(tmp_path, monkeypatch) -> None:
    monkeypatch.setenv("LMSPLUS_AI_INTERNAL_TOKEN", "unit-secret-token")

    bundle = generate_synthetic_dataset(
        num_students=40,
        min_seq_len=15,
        max_seq_len=25,
        kc_pairs=[
            ("ENG.GRAMMAR.VERB_TENSE", "PART_5"),
            ("ENG.VOCAB.CONTEXT", "PART_6"),
            ("ENG.READING.DETAIL", "PART_7"),
        ],
        seed=11,
    )
    train_and_evaluate_dkt_artifact(
        dataset_bundle=bundle,
        artifact_id="dkt_api_v1",
        model_code="DKT_API",
        name="API Test DKT",
        artifacts_dir=tmp_path,
        hyperparameters={"max_epochs": 3, "batch_size": 16},
    )

    client = TestClient(create_app(artifacts_dir=tmp_path))
    hdrs = {"X-LMS-Internal-Token": "unit-secret-token"}

    # Missing or wrong token must be rejected 401
    assert client.get("/internal/v1/health").status_code == 401
    assert client.get("/internal/v1/models", headers={"X-LMS-Internal-Token": "wrong"}).status_code == 401

    h = client.get("/internal/v1/health", headers=hdrs)
    assert h.status_code == 200
    assert h.json()["loaded_models_count"] == 1

    comp = client.post(
        "/internal/v1/compatibility/validate",
        headers=hdrs,
        json={"model_version_id": "dkt_api_v1", "kc_keys": ["ENG.GRAMMAR.VERB_TENSE", "UNKNOWN_KC"]},
    )
    assert comp.status_code == 200
    assert comp.json()["compatible"] is True
    assert comp.json()["unmapped_kcs"] == ["UNKNOWN_KC"]

    # Incremental init + 2 updates MUST equal single full replay within 1e-4 (rounding 4 decimals)
    init_res = client.post("/internal/v1/state/init", headers=hdrs, json={"model_version_id": "dkt_api_v1", "student_ref": "stu_1"}).json()
    u1 = client.post(
        "/internal/v1/state/update",
        headers=hdrs,
        json={
            "model_version_id": "dkt_api_v1",
            "state_payload": init_res["state_payload"],
            "interactions": [
                {"kc_key": "ENG.GRAMMAR.VERB_TENSE", "is_correct": 1},
                {"kc_key": "ENG.VOCAB.CONTEXT", "is_correct": 0},
            ],
        },
    ).json()
    u2 = client.post(
        "/internal/v1/state/update",
        headers=hdrs,
        json={
            "model_version_id": "dkt_api_v1",
            "state_payload": u1["new_state_payload"],
            "interactions": [{"kc_key": "ENG.GRAMMAR.VERB_TENSE", "is_correct": 1}],
        },
    ).json()
    rep = client.post(
        "/internal/v1/state/replay",
        headers=hdrs,
        json={
            "model_version_id": "dkt_api_v1",
            "interactions_ordered": [
                {"kc_key": "ENG.GRAMMAR.VERB_TENSE", "is_correct": 1},
                {"kc_key": "ENG.VOCAB.CONTEXT", "is_correct": 0},
                {"kc_key": "ENG.GRAMMAR.VERB_TENSE", "is_correct": 1},
            ],
        },
    ).json()

    p_inc = {p["kc_key"]: p for p in u2["predictions"]}
    p_rep = {p["kc_key"]: p for p in rep["predictions"]}
    assert p_inc["ENG.READING.DETAIL"]["metric_value"] is None  # zero evidence -> NEVER fake metric_value
    assert abs(p_inc["ENG.GRAMMAR.VERB_TENSE"]["metric_value"] - p_rep["ENG.GRAMMAR.VERB_TENSE"]["metric_value"]) <= 1e-4
    assert abs(p_inc["ENG.VOCAB.CONTEXT"]["raw_dkt_next_correctness"] - p_rep["ENG.VOCAB.CONTEXT"]["raw_dkt_next_correctness"]) <= 1e-4

    # Batch prediction endpoint
    batch = client.post(
        "/internal/v1/predict/batch",
        headers=hdrs,
        json={"model_version_id": "dkt_api_v1", "items": [{"student_ref": "stu_1", "state_payload": u2["new_state_payload"]}]},
    )
    assert batch.status_code == 200
    assert len(batch.json()["results"]) == 1

    # Missing model.pt weights -> fail cleanly with 503 MODEL_WEIGHTS_MISSING (never dummy random weights)
    no_weights_dir = tmp_path / "dkt_no_weights"
    shutil.copytree(tmp_path / "dkt_api_v1", no_weights_dir)
    (no_weights_dir / "model.pt").unlink()
    manifest_nw = (no_weights_dir / "model_manifest.json").read_text(encoding="utf-8").replace("dkt_api_v1", "dkt_no_weights")
    (no_weights_dir / "model_manifest.json").write_text(manifest_nw, encoding="utf-8")

    client2 = TestClient(create_app(artifacts_dir=tmp_path))
    missing_resp = client2.post("/internal/v1/state/init", headers=hdrs, json={"model_version_id": "dkt_no_weights", "student_ref": "stu_1"})
    assert missing_resp.status_code == 503
    assert missing_resp.json()["detail"]["code"] == "MODEL_WEIGHTS_MISSING"

    # Security & Registry Hardening checks (Audit P1/P2):
    # 1. OpenAPI / Docs disabled on internal AI service
    assert client.get("/openapi.json").status_code == 404
    assert client.get("/docs").status_code == 404

    # 2. Unknown model lookup returns 404 WITHOUT evicting already-loaded PyTorch models
    unknown_resp = client.post("/internal/v1/state/init", headers=hdrs, json={"model_version_id": "non_existent_artifact_xyz", "student_ref": "stu_x"})
    assert unknown_resp.status_code == 404
    assert unknown_resp.json()["detail"]["code"] == "MODEL_ARTIFACT_NOT_FOUND"
    h_after = client.get("/internal/v1/health", headers=hdrs)
    assert h_after.status_code == 200
    assert h_after.json()["loaded_models_count"] >= 1

    # 3. Malformed hidden_state fails cleanly with 422 INVALID_HIDDEN_STATE rather than 500
    bad_state_resp = client.post(
        "/internal/v1/state/update",
        headers=hdrs,
        json={
            "model_version_id": "dkt_api_v1",
            "state_payload": {
                "artifact_id": "dkt_api_v1",
                "hidden_state": {"h": [[999.0]], "c": [[0.0]]},
                "kc_counts": {},
            },
            "interactions": [{"kc_key": "ENG.GRAMMAR.VERB_TENSE", "is_correct": 1}],
        },
    )
    assert bad_state_resp.status_code == 422
    assert bad_state_resp.json()["detail"]["code"] == "INVALID_HIDDEN_STATE"
