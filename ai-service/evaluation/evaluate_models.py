"""Evaluation metrics & comparative benchmark scripts (Majority Baseline vs BKT vs PyTorch DKT)."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
import numpy as np
from sklearn.metrics import accuracy_score, brier_score_loss, log_loss, precision_score, recall_score, roc_auc_score
import torch

from models.dkt_lstm import DktLstmModel
from providers.bkt import BktBaselinePredictor, DEFAULT_BKT_PARAMS
from providers.majority import MajorityRateBaseline


def compute_ece(y_true: np.ndarray, y_prob: np.ndarray, n_bins: int = 10) -> Optional[float]:
    if len(y_true) == 0:
        return None
    bins = np.linspace(0.0, 1.0, n_bins + 1)
    ece = 0.0
    n = float(len(y_true))
    for i in range(n_bins):
        lo, hi = bins[i], bins[i + 1]
        if i == n_bins - 1:
            mask = (y_prob >= lo) & (y_prob <= hi)
        else:
            mask = (y_prob >= lo) & (y_prob < hi)
        cnt = int(np.sum(mask))
        if cnt == 0:
            continue
        acc_bin = float(np.mean(y_true[mask]))
        conf_bin = float(np.mean(y_prob[mask]))
        ece += (cnt / n) * abs(acc_bin - conf_bin)
    return round(float(ece), 5)


def compute_binary_metrics(y_true_list: List[int], y_prob_list: List[float]) -> Dict[str, Any]:
    n = len(y_true_list)
    if n == 0:
        return {
            "n_predictions": 0,
            "positive_rate": None,
            "auc": None,
            "accuracy": None,
            "log_loss": None,
            "brier_score": None,
            "ece_10bin": None,
            "precision": None,
            "recall": None,
        }
    yt = np.asarray(y_true_list, dtype=np.int64)
    yp = np.clip(np.asarray(y_prob_list, dtype=np.float64), 1e-6, 1.0 - 1e-6)
    y_pred = (yp >= 0.5).astype(np.int64)
    unique_classes = np.unique(yt)

    auc_val: Optional[float] = None
    if len(unique_classes) == 2:
        auc_val = round(float(roc_auc_score(yt, yp)), 5)
    # Use explicit labels=[0,1] for log_loss when slice contains only one class
    ll_val = round(float(log_loss(yt, yp, labels=[0, 1])), 5)

    return {
        "n_predictions": int(n),
        "positive_rate": round(float(np.mean(yt)), 5),
        "auc": auc_val,
        "accuracy": round(float(accuracy_score(yt, y_pred)), 5),
        "log_loss": ll_val,
        "brier_score": round(float(brier_score_loss(yt, yp)), 5),
        "ece_10bin": compute_ece(yt, yp, n_bins=10),
        "precision": round(float(precision_score(yt, y_pred, zero_division=0)), 5),
        "recall": round(float(recall_score(yt, y_pred, zero_division=0)), 5),
    }


def _skill_group_of(kc_key: str) -> str:
    parts = str(kc_key).split(".")
    if len(parts) >= 2 and parts[0] == "ENG":
        return f"{parts[0]}.{parts[1]}"
    return parts[0] or "GENERAL"


def _depth_bucket(step_idx: int) -> str:
    if step_idx < 3:
        return "steps_1_3"
    if step_idx < 10:
        return "steps_4_10"
    return "steps_11_plus"


def _predict_dkt_student(
    model: DktLstmModel,
    student: Dict[str, Any],
    kc_to_idx: Dict[str, int],
) -> List[Optional[float]]:
    events = student.get("interactions", [])
    valid_pairs: List[Tuple[int, int, int]] = []
    for pos, ev in enumerate(events):
        kc = str(ev["kc_stable_key"])
        if kc not in kc_to_idx:
            continue
        k_idx = kc_to_idx[kc]
        tok = model.encode_interaction(k_idx, int(ev["is_correct"]))
        valid_pairs.append((pos, k_idx, tok))

    out: List[Optional[float]] = [None] * len(events)
    if not valid_pairs:
        return out

    tokens = [tok for _, _, tok in valid_pairs]
    _, _, per_step_probs = model.replay_interactions(tokens, device="cpu")
    for idx_in_seq, (orig_pos, k_idx, _) in enumerate(valid_pairs):
        out[orig_pos] = float(per_step_probs[idx_in_seq][k_idx].item())
    return out


def evaluate_all_models(
    *,
    splits: Dict[str, List[Dict[str, Any]]],
    vocabulary: Dict[str, Any],
    dkt_model: DktLstmModel,
) -> Dict[str, Any]:
    """Compare Majority Rate, Uncalibrated BKT, Train-Calibrated BKT, and PyTorch DKT fairly on held-out test students."""
    train_students = splits.get("train", [])
    test_students = splits.get("test", [])
    kc_to_idx: Dict[str, int] = vocabulary["kc_to_idx"]

    majority_model = MajorityRateBaseline(smoothing_alpha=1.0).fit(train_students)
    bkt_default_model = BktBaselinePredictor(params=DEFAULT_BKT_PARAMS)
    bkt_fit_model = BktBaselinePredictor(params=DEFAULT_BKT_PARAMS).fit(train_students)

    model_preds_fn = {
        "MAJORITY_BASELINE": lambda stu: majority_model.predict_student_steps(stu),
        "BKT_UNTOUCHED": lambda stu: bkt_default_model.predict_student_steps(stu),
        "BKT_CALIBRATED": lambda stu: bkt_fit_model.predict_student_steps(stu),
        "DKT_PYTORCH": lambda stu: _predict_dkt_student(dkt_model, stu, kc_to_idx),
    }

    per_model_records: Dict[str, Dict[str, Any]] = {
        name: {
            "y_true": [],
            "y_prob": [],
            "by_group": {},
            "by_part": {},
            "by_depth": {},
        }
        for name in model_preds_fn
    }

    for stu in test_students:
        events = stu.get("interactions", [])
        if not events:
            continue
        per_model_step_probs = {name: fn(stu) for name, fn in model_preds_fn.items()}
        for t_idx, ev in enumerate(events):
            kc = str(ev["kc_stable_key"])
            if kc not in kc_to_idx:
                continue
            y = 1 if int(ev["is_correct"]) == 1 else 0
            grp = _skill_group_of(kc)
            part = str(ev.get("dimension_part") or "UNSPECIFIED")
            depth = _depth_bucket(t_idx)

            for name in model_preds_fn:
                p_val = per_model_step_probs[name][t_idx]
                if p_val is None:
                    continue
                rec = per_model_records[name]
                rec["y_true"].append(y)
                rec["y_prob"].append(float(p_val))
                for bucket_key, val in (("by_group", grp), ("by_part", part), ("by_depth", depth)):
                    store = rec[bucket_key].setdefault(val, {"y_true": [], "y_prob": []})
                    store["y_true"].append(y)
                    store["y_prob"].append(float(p_val))

    summary_by_model: Dict[str, Any] = {}
    for name, rec in per_model_records.items():
        summary_by_model[name] = {
            "overall": compute_binary_metrics(rec["y_true"], rec["y_prob"]),
            "by_skill_group": {
                g: compute_binary_metrics(d["y_true"], d["y_prob"])
                for g, d in sorted(rec["by_group"].items())
            },
            "by_part": {
                p: compute_binary_metrics(d["y_true"], d["y_prob"])
                for p, d in sorted(rec["by_part"].items())
            },
            "by_interaction_depth": {
                k: compute_binary_metrics(d["y_true"], d["y_prob"])
                for k, d in sorted(rec["by_depth"].items())
            },
        }

    return {
        "n_train_students": len(train_students),
        "n_val_students": len(splits.get("val", [])),
        "n_test_students": len(test_students),
        "bkt_calibrated_params": bkt_fit_model.params,
        "models": summary_by_model,
    }


def _cli() -> None:
    parser = argparse.ArgumentParser(description="Evaluate saved DKT artifact report.")
    parser.add_argument("--report", type=str, required=True, help="Path to evaluation_report.json")
    args = parser.parse_args()
    data = json.loads(Path(args.report).read_text(encoding="utf-8"))
    print(json.dumps(data.get("models", {}), indent=2))


if __name__ == "__main__":
    _cli()
