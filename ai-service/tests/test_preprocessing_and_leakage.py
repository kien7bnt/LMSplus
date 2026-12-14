"""Tests for student-level splits, autoregressive zero-future-leakage, EdNet 11-step pipeline & CC-BY-NC guard."""

from __future__ import annotations

import pytest
import torch

from models.dkt_lstm import DktLstmModel
from preprocessing.ednet.license_guard import assert_ednet_research_only
from preprocessing.ednet.pipeline import run_ednet_preprocessing_pipeline
from preprocessing.synthetic_generator import generate_synthetic_dataset, write_ednet_schema_csv_fixture
from training.train_dkt import build_next_step_tensors


def test_student_level_split_has_zero_overlap() -> None:
    bundle = generate_synthetic_dataset(num_students=60, min_seq_len=15, max_seq_len=25, seed=7)
    tr = {s["student_id"] for s in bundle["splits"]["train"]}
    va = {s["student_id"] for s in bundle["splits"]["val"]}
    te = {s["student_id"] for s in bundle["splits"]["test"]}
    assert tr and va and te
    assert tr.isdisjoint(va)
    assert tr.isdisjoint(te)
    assert va.isdisjoint(te)


def test_next_step_dkt_has_zero_future_leakage() -> None:
    kc_to_idx = {"KC_A": 0, "KC_B": 1, "KC_C": 2}
    stu_a = {
        "student_id": "s1",
        "interactions": [
            {"kc_stable_key": "KC_A", "is_correct": 1},
            {"kc_stable_key": "KC_B", "is_correct": 0},
            {"kc_stable_key": "KC_C", "is_correct": 1},
        ],
    }
    stu_mutated_future = {
        "student_id": "s1",
        "interactions": [
            {"kc_stable_key": "KC_A", "is_correct": 1},
            {"kc_stable_key": "KC_B", "is_correct": 1},  # changed future event at t=1!
            {"kc_stable_key": "KC_C", "is_correct": 0},
        ],
    }
    inp1, tkc1, _, _ = build_next_step_tensors([stu_a], kc_to_idx, num_kcs=3, max_seq_len=10)
    inp2, _, _, _ = build_next_step_tensors([stu_mutated_future], kc_to_idx, num_kcs=3, max_seq_len=10)

    # First two inputs (<BOS> and (KC_A, 1)) must be identical; logits for steps t=0 and t=1 must be identical!
    model = DktLstmModel(num_kcs=3, embedding_dim=16, hidden_dim=32, num_layers=1, dropout=0.0)
    model.eval()
    with torch.no_grad():
        logits1, _ = model(inp1)
        logits2, _ = model(inp2)

    assert torch.allclose(logits1[0, 0], logits2[0, 0], atol=1e-7)
    assert torch.allclose(logits1[0, 1], logits2[0, 1], atol=1e-7)
    assert not torch.allclose(logits1[0, 2], logits2[0, 2], atol=1e-7)
    assert int(tkc1[0, 1].item()) == 1  # predicts KC_B at t=1


def test_ednet_pipeline_and_cc_by_nc_license_guard(tmp_path) -> None:
    assert_ednet_research_only(license_scope="RESEARCH_NON_COMMERCIAL", allow_production=False)
    with pytest.raises(PermissionError):
        assert_ednet_research_only(license_scope="COMMERCIAL_APPROVED", allow_production=False)
    with pytest.raises(PermissionError):
        assert_ednet_research_only(license_scope="RESEARCH_NON_COMMERCIAL", allow_production=True)

    ednet_dir = write_ednet_schema_csv_fixture(tmp_path / "ednet", num_students=30, min_seq_len=20, max_seq_len=30, seed=99)
    res = run_ednet_preprocessing_pipeline(ednet_dir, mapping_mode="part", seed=99)
    assert res["stats"]["dropped_missing_answer"] > 0
    assert res["stats"]["unique_bundles"] > 0
    assert res["vocabulary"]["num_kcs"] == 7
    assert res["vocabulary"]["kc_stable_keys"][0] == "TOEIC.PART_1"

    # Verify chronological sorting inside every cleaned user trajectory
    for stu in res["splits"]["train"] + res["splits"]["test"]:
        ts_list = [ev["timestamp"] for ev in stu["interactions"]]
        assert ts_list == sorted(ts_list)
