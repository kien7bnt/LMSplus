"""Stateless inference, incremental LSTM state update, replay, and compatibility check."""

from __future__ import annotations

import time
from typing import Any, Dict, List, Optional
import torch

from app.registry import LoadedArtifact
from app.schemas import InteractionInput
from models.dkt_lstm import deserialize_hidden_state, serialize_hidden_state


def check_compatibility(artifact: LoadedArtifact, kc_keys: List[str]) -> Dict[str, Any]:
    vocab_keys = set(artifact.vocabulary.get("kc_stable_keys") or [])
    requested = [str(k).strip() for k in kc_keys if str(k).strip()]
    mapped = [k for k in requested if k in vocab_keys]
    unmapped = [k for k in requested if k not in vocab_keys]
    reasons: List[str] = []
    if not artifact.weights_loaded:
        reasons.append("MODEL_WEIGHTS_MISSING")
    if requested and not mapped:
        reasons.append("NO_OVERLAPPING_KC_VOCABULARY")
    coverage = round((len(mapped) / len(requested)) * 100.0, 2) if requested else 100.0
    return {
        "compatible": len(reasons) == 0,
        "reasons": reasons,
        "mapped_kcs": mapped,
        "unmapped_kcs": unmapped,
        "coverage_pct": coverage,
        "weights_loaded": artifact.weights_loaded,
    }


def _build_predictions(
    *,
    artifact: LoadedArtifact,
    probs_tensor: torch.Tensor,
    kc_counts: Dict[str, Dict[str, int]],
    target_kc_keys: Optional[List[str]] = None,
) -> List[Dict[str, Any]]:
    kc_to_idx: Dict[str, int] = artifact.vocabulary["kc_to_idx"]
    keys = target_kc_keys if target_kc_keys else list(artifact.vocabulary["kc_stable_keys"])
    out: List[Dict[str, Any]] = []
    for kc_key in keys:
        idx = kc_to_idx.get(kc_key)
        raw_prob = round(float(probs_tensor[idx].item()), 4) if idx is not None else None
        cnt = kc_counts.get(kc_key, {"eligible_count": 0, "correct_count": 0})
        elig = int(cnt.get("eligible_count", 0))
        corr = int(cnt.get("correct_count", 0))
        out.append(
            {
                "kc_key": kc_key,
                "metric_type": "PREDICTED_CORRECTNESS",
                "metric_value": raw_prob if elig > 0 else None,
                "raw_dkt_next_correctness": raw_prob,
                "eligible_count": elig,
                "correct_count": corr,
            }
        )
    return out


def init_student_state(artifact: LoadedArtifact) -> Dict[str, Any]:
    assert artifact.model is not None
    hx, probs = artifact.model.initial_state_and_probs(device="cpu")
    state_payload = {
        "provider_code": "DKT",
        "artifact_id": artifact.artifact_id,
        "hidden_state": serialize_hidden_state(hx),
        "kc_counts": {},
    }
    initial_preds = _build_predictions(artifact=artifact, probs_tensor=probs, kc_counts={})
    return {
        "state_payload": state_payload,
        "initial_predictions": initial_preds,
    }


def update_student_state(
    artifact: LoadedArtifact,
    state_payload: Optional[Dict[str, Any]],
    interactions: List[InteractionInput],
) -> Dict[str, Any]:
    assert artifact.model is not None
    t0 = time.perf_counter()
    model = artifact.model
    kc_to_idx: Dict[str, int] = artifact.vocabulary["kc_to_idx"]

    prev_payload = state_payload or {}
    # Strictly isolate hidden state by artifact_id (never copy hidden state across model versions)
    if prev_payload.get("artifact_id") == artifact.artifact_id:
        hx = deserialize_hidden_state(
            prev_payload.get("hidden_state"),
            num_layers=model.num_layers,
            hidden_dim=model.hidden_dim,
            device="cpu",
        )
        kc_counts = {
            k: dict(v) for k, v in (prev_payload.get("kc_counts") or {}).items()
        }
    else:
        hx = None
        kc_counts = {}

    encoded_tokens: List[int] = []
    processed_count = len(interactions)
    eligible_count = 0
    for inter in interactions:
        if inter.kc_key not in kc_to_idx:
            continue
        k_idx = kc_to_idx[inter.kc_key]
        y = 1 if int(inter.is_correct) == 1 else 0
        encoded_tokens.append(model.encode_interaction(k_idx, y))
        eligible_count += 1
        bucket = kc_counts.setdefault(inter.kc_key, {"eligible_count": 0, "correct_count": 0})
        bucket["eligible_count"] = int(bucket.get("eligible_count", 0)) + 1
        bucket["correct_count"] = int(bucket.get("correct_count", 0)) + y

    next_hx, probs = model.step_tokens(encoded_tokens, hx=hx, device="cpu")
    new_payload = {
        "provider_code": "DKT",
        "artifact_id": artifact.artifact_id,
        "hidden_state": serialize_hidden_state(next_hx),
        "kc_counts": kc_counts,
    }
    preds = _build_predictions(artifact=artifact, probs_tensor=probs, kc_counts=kc_counts)
    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    return {
        "new_state_payload": new_payload,
        "predictions": preds,
        "processed_count": processed_count,
        "eligible_count": eligible_count,
        "inference_ms": elapsed_ms,
    }


def replay_student_state(
    artifact: LoadedArtifact,
    interactions_ordered: List[InteractionInput],
) -> Dict[str, Any]:
    assert artifact.model is not None
    t0 = time.perf_counter()
    model = artifact.model
    kc_to_idx: Dict[str, int] = artifact.vocabulary["kc_to_idx"]

    encoded_tokens: List[int] = []
    kc_counts: Dict[str, Dict[str, int]] = {}
    eligible_count = 0
    for inter in interactions_ordered:
        if inter.kc_key not in kc_to_idx:
            continue
        k_idx = kc_to_idx[inter.kc_key]
        y = 1 if int(inter.is_correct) == 1 else 0
        encoded_tokens.append(model.encode_interaction(k_idx, y))
        eligible_count += 1
        bucket = kc_counts.setdefault(inter.kc_key, {"eligible_count": 0, "correct_count": 0})
        bucket["eligible_count"] = int(bucket.get("eligible_count", 0)) + 1
        bucket["correct_count"] = int(bucket.get("correct_count", 0)) + y

    final_hx, probs, _ = model.replay_interactions(encoded_tokens, device="cpu")
    new_payload = {
        "provider_code": "DKT",
        "artifact_id": artifact.artifact_id,
        "hidden_state": serialize_hidden_state(final_hx),
        "kc_counts": kc_counts,
    }
    preds = _build_predictions(artifact=artifact, probs_tensor=probs, kc_counts=kc_counts)
    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    return {
        "new_state_payload": new_payload,
        "predictions": preds,
        "processed_count": len(interactions_ordered),
        "eligible_count": eligible_count,
        "inference_ms": elapsed_ms,
    }


def predict_from_state(
    artifact: LoadedArtifact,
    state_payload: Optional[Dict[str, Any]],
    target_kc_keys: Optional[List[str]] = None,
) -> List[Dict[str, Any]]:
    assert artifact.model is not None
    model = artifact.model
    prev = state_payload or {}
    if prev.get("artifact_id") == artifact.artifact_id:
        hx = deserialize_hidden_state(
            prev.get("hidden_state"),
            num_layers=model.num_layers,
            hidden_dim=model.hidden_dim,
            device="cpu",
        )
        kc_counts = {k: dict(v) for k, v in (prev.get("kc_counts") or {}).items()}
    else:
        hx = None
        kc_counts = {}

    _, probs = model.step_tokens([], hx=hx, device="cpu")
    return _build_predictions(
        artifact=artifact,
        probs_tensor=probs,
        kc_counts=kc_counts,
        target_kc_keys=target_kc_keys or None,
    )
