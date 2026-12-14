"""Tests for PyTorch DKT training, multi-baseline evaluation, and domain agnosticism."""

from __future__ import annotations

import json
import pytest

from preprocessing.synthetic_generator import generate_synthetic_dataset
from training.train_dkt import train_and_evaluate_dkt_artifact


def test_train_and_evaluate_synthetic_and_non_english(tmp_path) -> None:
    bundle = generate_synthetic_dataset(
        num_students=60,
        min_seq_len=25,
        max_seq_len=40,
        kc_pairs=[
            ("ENG.GRAMMAR.VERB_TENSE", "PART_5"),
            ("ENG.VOCAB.CONTEXT", "PART_6"),
            ("ENG.LISTENING.MAIN_IDEA", "PART_3"),
            ("ENG.READING.DETAIL", "PART_7"),
        ],
        seed=17,
    )
    manifest = train_and_evaluate_dkt_artifact(
        dataset_bundle=bundle,
        artifact_id="dkt_test_eng_4",
        model_code="DKT_TEST_ENG",
        name="Test ENG DKT",
        artifacts_dir=tmp_path,
        license_scope="INTERNAL_PROPRIETARY",
        allow_production=False,
        hyperparameters={"max_epochs": 4, "batch_size": 16, "early_stopping_patience": 2},
    )
    art_dir = tmp_path / "dkt_test_eng_4"
    assert (art_dir / "model.pt").exists()
    assert (art_dir / "vocabulary.json").exists()
    assert (art_dir / "model_manifest.json").exists()
    report = json.loads((art_dir / "evaluation_report.json").read_text(encoding="utf-8"))

    for model_key in ("MAJORITY_BASELINE", "BKT_UNTOUCHED", "BKT_CALIBRATED", "DKT_PYTORCH"):
        ov = report["models"][model_key]["overall"]
        assert ov["n_predictions"] > 0
        assert 0.0 <= ov["accuracy"] <= 1.0
        assert ov["log_loss"] > 0.0
        assert 0.0 <= ov["brier_score"] <= 1.0
        assert 0.0 <= ov["ece_10bin"] <= 1.0

    assert "ENG.GRAMMAR" in report["models"]["DKT_PYTORCH"]["by_skill_group"]
    assert "PART_5" in report["models"]["DKT_PYTORCH"]["by_part"]
    assert "steps_1_3" in report["models"]["DKT_PYTORCH"]["by_interaction_depth"]
    assert manifest["supported_kc_count"] == 4

    # Verify non-English Programming Fundamentals training works identically without code changes
    prog_bundle = generate_synthetic_dataset(
        num_students=40,
        min_seq_len=15,
        max_seq_len=25,
        kc_pairs=[
            ("PROG.VARS", "THEORY"),
            ("PROG.LOOPS", "CODE_TRACE"),
            ("PROG.FUNCS", "WRITE_CODE"),
        ],
        profile_code="PROG_FUND",
        taxonomy_code="PROG_CORE",
        seed=21,
    )
    prog_manifest = train_and_evaluate_dkt_artifact(
        dataset_bundle=prog_bundle,
        artifact_id="dkt_test_prog",
        model_code="DKT_TEST_PROG",
        name="Test Prog DKT",
        artifacts_dir=tmp_path,
        hyperparameters={"max_epochs": 3, "batch_size": 16},
    )
    assert prog_manifest["profile_code"] == "PROG_FUND"
    assert prog_manifest["taxonomy_code"] == "PROG_CORE"


def test_ednet_allow_production_blocked_on_train(tmp_path) -> None:
    bundle = generate_synthetic_dataset(num_students=30, min_seq_len=10, max_seq_len=15, seed=3)
    with pytest.raises(PermissionError):
        train_and_evaluate_dkt_artifact(
            dataset_bundle=bundle,
            artifact_id="dkt_bad",
            model_code="BAD",
            name="Bad",
            artifacts_dir=tmp_path,
            license_scope="RESEARCH_NON_COMMERCIAL",
            allow_production=True,
        )
