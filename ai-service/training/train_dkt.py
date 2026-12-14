"""Offline DKT Training Pipeline (PyTorch LSTM + Early Stopping + Versioned Artifacts)."""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import random
import tempfile
from typing import Any, Dict, List, Optional, Tuple
import numpy as np
import torch
import torch.nn as nn
from torch.utils.data import DataLoader, TensorDataset

from evaluation.evaluate_models import evaluate_all_models
from models.dkt_lstm import DktLstmModel
from preprocessing.ednet.license_guard import EDNET_REQUIRED_LICENSE_SCOPE, assert_ednet_research_only
from preprocessing.ednet.pipeline import run_ednet_preprocessing_pipeline
from preprocessing.synthetic_generator import generate_synthetic_dataset, write_ednet_schema_csv_fixture

DEFAULT_HYPERPARAMETERS: Dict[str, Any] = {
    "embedding_dim": 64,
    "hidden_dim": 128,
    "num_layers": 1,
    "dropout": 0.2,
    "batch_size": 64,
    "max_seq_len": 200,
    "learning_rate": 0.001,
    "optimizer": "Adam",
    "loss": "BCEWithLogitsLoss",
    "early_stopping_patience": 4,
    "max_epochs": 25,
    "random_seed": 42,
}


def set_deterministic_seed(seed: int) -> None:
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)


def build_next_step_tensors(
    students: List[Dict[str, Any]],
    kc_to_idx: Dict[str, int],
    num_kcs: int,
    max_seq_len: int = 200,
) -> Tuple[torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor]:
    """Convert ordered student interactions into autoregressive next-step tensors.

    Zero future leakage invariant:
      position `t` receives `<BOS>` (if t == 0) or `(kc_{t-1}, r_{t-1})` (if t > 0),
      and is evaluated strictly against `(kc_t, r_t)`.
    """
    bos_token = 2 * num_kcs + 1
    input_rows: List[List[int]] = []
    target_kc_rows: List[List[int]] = []
    target_label_rows: List[List[float]] = []
    mask_rows: List[List[float]] = []

    for stu in students:
        encoded: List[Tuple[int, int, int]] = []
        for ev in stu.get("interactions", []):
            kc = str(ev["kc_stable_key"])
            if kc not in kc_to_idx:
                continue
            k_idx = kc_to_idx[kc]
            y = 1 if int(ev["is_correct"]) == 1 else 0
            tok = k_idx + y * num_kcs + 1
            encoded.append((k_idx, y, tok))

        if not encoded:
            continue

        for start in range(0, len(encoded), max_seq_len):
            chunk = encoded[start : start + max_seq_len]
            seq_len = len(chunk)
            inp = [0] * max_seq_len
            tkc = [0] * max_seq_len
            tlbl = [0.0] * max_seq_len
            msk = [0.0] * max_seq_len

            for t, (k_idx, y, _tok) in enumerate(chunk):
                inp[t] = bos_token if t == 0 else chunk[t - 1][2]
                tkc[t] = k_idx
                tlbl[t] = float(y)
                msk[t] = 1.0

            input_rows.append(inp)
            target_kc_rows.append(tkc)
            target_label_rows.append(tlbl)
            mask_rows.append(msk)

    if not input_rows:
        return (
            torch.zeros((0, max_seq_len), dtype=torch.long),
            torch.zeros((0, max_seq_len), dtype=torch.long),
            torch.zeros((0, max_seq_len), dtype=torch.float32),
            torch.zeros((0, max_seq_len), dtype=torch.float32),
        )

    return (
        torch.tensor(input_rows, dtype=torch.long),
        torch.tensor(target_kc_rows, dtype=torch.long),
        torch.tensor(target_label_rows, dtype=torch.float32),
        torch.tensor(mask_rows, dtype=torch.float32),
    )


def _compute_masked_bce(
    model: DktLstmModel,
    batch: Tuple[torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor],
    criterion: nn.BCEWithLogitsLoss,
) -> Tuple[torch.Tensor, float]:
    inp, tkc, tlbl, msk = batch
    logits, _ = model(inp)  # [B, T, K]
    gathered = logits.gather(dim=2, index=tkc.unsqueeze(-1)).squeeze(-1)  # [B, T]
    per_elem = criterion(gathered, tlbl) * msk
    denom = msk.sum().clamp(min=1.0)
    loss = per_elem.sum() / denom
    return loss, float(msk.sum().item())


def train_and_evaluate_dkt_artifact(
    *,
    dataset_bundle: Dict[str, Any],
    artifact_id: str,
    model_code: str,
    name: str,
    artifacts_dir: Path | str,
    license_scope: str = "INTERNAL_PROPRIETARY",
    allow_production: bool = False,
    version_label: str = "1.0",
    dataset_version: str = "1.0",
    hyperparameters: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Train DKT with Early Stopping, evaluate vs Baselines, and persist versioned artifacts."""
    hp = {**DEFAULT_HYPERPARAMETERS, **(hyperparameters or {})}
    seed = int(hp["random_seed"])
    set_deterministic_seed(seed)

    dataset_origin = str(dataset_bundle.get("dataset_origin", "SYNTHETIC"))
    if dataset_origin.startswith("EDNET"):
        assert_ednet_research_only(license_scope=license_scope, allow_production=allow_production)
    elif license_scope == EDNET_REQUIRED_LICENSE_SCOPE and allow_production:
        raise PermissionError("RESEARCH_NON_COMMERCIAL models cannot enable allow_production=True.")

    vocab = dataset_bundle["vocabulary"]
    splits = dataset_bundle["splits"]
    num_kcs = int(vocab["num_kcs"])
    kc_to_idx: Dict[str, int] = vocab["kc_to_idx"]
    max_seq_len = int(hp["max_seq_len"])
    batch_size = int(hp["batch_size"])

    train_tensors = build_next_step_tensors(splits["train"], kc_to_idx, num_kcs, max_seq_len)
    val_tensors = build_next_step_tensors(splits["val"], kc_to_idx, num_kcs, max_seq_len)

    model = DktLstmModel(
        num_kcs=num_kcs,
        embedding_dim=int(hp["embedding_dim"]),
        hidden_dim=int(hp["hidden_dim"]),
        num_layers=int(hp["num_layers"]),
        dropout=float(hp["dropout"]),
    )
    criterion = nn.BCEWithLogitsLoss(reduction="none")
    optimizer = torch.optim.Adam(model.parameters(), lr=float(hp["learning_rate"]))

    train_loader = DataLoader(TensorDataset(*train_tensors), batch_size=batch_size, shuffle=True)
    has_val = val_tensors[0].shape[0] > 0
    val_loader = DataLoader(TensorDataset(*val_tensors), batch_size=batch_size, shuffle=False) if has_val else None

    best_val_loss = float("inf")
    best_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
    best_epoch = 0
    no_improve = 0
    patience = int(hp["early_stopping_patience"])
    history: List[Dict[str, Any]] = []

    for epoch in range(1, int(hp["max_epochs"]) + 1):
        model.train()
        tr_loss_sum = 0.0
        tr_weight = 0.0
        for batch in train_loader:
            optimizer.zero_grad()
            loss, w = _compute_masked_bce(model, batch, criterion)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), max_norm=5.0)
            optimizer.step()
            tr_loss_sum += float(loss.item()) * w
            tr_weight += w
        avg_tr = tr_loss_sum / max(1.0, tr_weight)

        avg_val = avg_tr
        if val_loader is not None:
            model.eval()
            val_loss_sum = 0.0
            val_weight = 0.0
            with torch.no_grad():
                for vbatch in val_loader:
                    vloss, vw = _compute_masked_bce(model, vbatch, criterion)
                    val_loss_sum += float(vloss.item()) * vw
                    val_weight += vw
            avg_val = val_loss_sum / max(1.0, val_weight)

        history.append({"epoch": epoch, "train_loss": round(avg_tr, 5), "val_loss": round(avg_val, 5)})
        if avg_val < best_val_loss - 1e-5:
            best_val_loss = avg_val
            best_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
            best_epoch = epoch
            no_improve = 0
        else:
            no_improve += 1
            if no_improve >= patience:
                break

    model.load_state_dict(best_state)
    model.eval()

    eval_report = evaluate_all_models(splits=splits, vocabulary=vocab, dkt_model=model)
    dkt_overall = eval_report["models"]["DKT_PYTORCH"]["overall"]
    bkt_overall = eval_report["models"]["BKT_CALIBRATED"]["overall"]
    maj_overall = eval_report["models"]["MAJORITY_BASELINE"]["overall"]

    out_dir = Path(artifacts_dir) / artifact_id
    out_dir.mkdir(parents=True, exist_ok=True)

    # Save weights (`model.pt`)
    model_config = {
        "num_kcs": num_kcs,
        "embedding_dim": model.embedding_dim,
        "hidden_dim": model.hidden_dim,
        "num_layers": model.num_layers,
        "dropout": model.dropout_rate,
    }
    torch.save({"state_dict": best_state, "model_config": model_config, "artifact_id": artifact_id}, out_dir / "model.pt")

    # Save versioned vocabulary (`vocabulary.json`)
    (out_dir / "vocabulary.json").write_text(json.dumps(vocab, ensure_ascii=False, indent=2), encoding="utf-8")

    eval_payload = {
        "artifact_id": artifact_id,
        "dataset_origin": dataset_origin,
        "dataset_version": dataset_version,
        "license_scope": license_scope,
        "random_seed": seed,
        "best_epoch": best_epoch,
        "best_val_loss": round(best_val_loss, 5),
        "training_history": history,
        **eval_report,
    }
    (out_dir / "evaluation_report.json").write_text(json.dumps(eval_payload, ensure_ascii=False, indent=2), encoding="utf-8")

    manifest = {
        "artifact_id": artifact_id,
        "provider_code": "DKT",
        "model_code": model_code,
        "version_label": version_label,
        "name": name,
        "profile_code": vocab.get("profile_code", "TOEIC_LR"),
        "taxonomy_code": vocab.get("taxonomy_code", "ENG_CORE"),
        "vocab_version": vocab.get("vocab_version", "1.0"),
        "supported_kc_count": num_kcs,
        "supported_kc_stable_keys": vocab["kc_stable_keys"],
        "supported_evidence_types": ["BINARY"],
        "output_metric_type": "PREDICTED_CORRECTNESS",
        "architecture": model_config,
        "hyperparameters": hp,
        "dataset_origin": dataset_origin,
        "dataset_version": dataset_version,
        "random_seed": seed,
        "license_scope": license_scope,
        "allow_production": bool(allow_production),
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "evaluation_summary": {
            "dataset_origin": dataset_origin,
            "best_epoch": best_epoch,
            "n_test_students": eval_report["n_test_students"],
            "dkt": dkt_overall,
            "bkt_calibrated": bkt_overall,
            "majority_baseline": maj_overall,
        },
    }
    (out_dir / "model_manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    return manifest


def bootstrap_default_research_artifacts(artifacts_dir: Optional[Path | str] = None) -> Dict[str, Any]:
    """Generate both the 44-KC TOEIC L&R synthetic validation artifact and the 7-Part EdNet-schema CC-BY-NC artifact."""
    base_dir = Path(artifacts_dir) if artifacts_dir else Path(__file__).resolve().parents[1] / "artifacts"
    base_dir.mkdir(parents=True, exist_ok=True)

    # 1. TOEIC_LR 44-KC Synthetic Validation Artifact
    synth_bundle = generate_synthetic_dataset(num_students=240, min_seq_len=45, max_seq_len=85, seed=42)
    m_synth = train_and_evaluate_dkt_artifact(
        dataset_bundle=synth_bundle,
        artifact_id="dkt_toeic_lr_synth_v1",
        model_code="DKT_TOEIC_LR_SYNTH",
        name="Deep KT (PyTorch LSTM) — Kiểm chứng Synthetic 44 KCs TOEIC L&R",
        artifacts_dir=base_dir,
        license_scope="INTERNAL_PROPRIETARY",
        allow_production=False,
        version_label="1.0",
        dataset_version="synth_v1_seed42",
    )

    # 2. EdNet-KT1 11-step Pipeline Research Artifact (strictly RESEARCH_NON_COMMERCIAL)
    with tempfile.TemporaryDirectory(prefix="lms_ednet_schema_") as tmp_dir:
        write_ednet_schema_csv_fixture(tmp_dir, num_students=120, min_seq_len=40, max_seq_len=65, seed=123)
        ednet_bundle = run_ednet_preprocessing_pipeline(
            tmp_dir,
            mapping_mode="part",
            seed=123,
            license_scope=EDNET_REQUIRED_LICENSE_SCOPE,
            allow_production=False,
        )
        m_ednet = train_and_evaluate_dkt_artifact(
            dataset_bundle=ednet_bundle,
            artifact_id="dkt_ednet_part_research_v1",
            model_code="DKT_EDNET_RESEARCH",
            name="Deep KT (PyTorch LSTM) — Nghiên cứu EdNet Part 1–7 (Phi thương mại)",
            artifacts_dir=base_dir,
            license_scope=EDNET_REQUIRED_LICENSE_SCOPE,
            allow_production=False,
            version_label="1.0",
            dataset_version="ednet_schema_fixture_v1",
        )

    return {"dkt_toeic_lr_synth_v1": m_synth, "dkt_ednet_part_research_v1": m_ednet}


def _cli() -> None:
    parser = argparse.ArgumentParser(description="Train PyTorch DKT model and generate evaluation artifacts.")
    parser.add_argument("--bootstrap-defaults", action="store_true", help="Train both TOEIC 44-KC synthetic and EdNet Part research artifacts.")
    parser.add_argument("--ednet-dir", type=str, default=None, help="Path to local EdNet dataset root (with contents/questions.csv & KT1/).")
    parser.add_argument("--artifact-id", type=str, default="dkt_ednet_custom_v1")
    parser.add_argument("--artifacts-dir", type=str, default=None)
    args = parser.parse_args()

    if args.bootstrap_defaults:
        res = bootstrap_default_research_artifacts(args.artifacts_dir)
        print(json.dumps({k: v["evaluation_summary"] for k, v in res.items()}, ensure_ascii=False, indent=2))
    elif args.ednet_dir:
        bundle = run_ednet_preprocessing_pipeline(args.ednet_dir, mapping_mode="part")
        out_base = Path(args.artifacts_dir) if args.artifacts_dir else Path(__file__).resolve().parents[1] / "artifacts"
        manifest = train_and_evaluate_dkt_artifact(
            dataset_bundle=bundle,
            artifact_id=args.artifact_id,
            model_code="DKT_EDNET_RESEARCH",
            name="Deep KT (PyTorch LSTM) — EdNet Research",
            artifacts_dir=out_base,
            license_scope=EDNET_REQUIRED_LICENSE_SCOPE,
            allow_production=False,
        )
        print(json.dumps(manifest["evaluation_summary"], ensure_ascii=False, indent=2))
    else:
        parser.print_help()


if __name__ == "__main__":
    _cli()
