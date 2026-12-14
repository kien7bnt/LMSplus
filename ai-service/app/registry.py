"""Minimal thread-safe versioned model artifact registry for AI Service."""

from __future__ import annotations

from dataclasses import dataclass
import json
from pathlib import Path
import threading
import time
from typing import Any, Dict, List, Optional
from fastapi import HTTPException, status
import torch

from app.config import get_artifacts_dir
from models.dkt_lstm import DktLstmModel


@dataclass
class LoadedArtifact:
    artifact_id: str
    manifest: Dict[str, Any]
    vocabulary: Dict[str, Any]
    weights_path: Path
    model: Optional[DktLstmModel]

    @property
    def weights_loaded(self) -> bool:
        return self.model is not None


class ArtifactRegistry:
    """Discovers and lazily loads versioned PyTorch DKT checkpoints from `artifacts_dir`."""

    def __init__(self, artifacts_dir: Optional[Path] = None) -> None:
        self.artifacts_dir = artifacts_dir or get_artifacts_dir()
        self._lock = threading.Lock()
        self._cache: Dict[str, LoadedArtifact] = {}
        self._mtimes: Dict[str, float] = {}
        self._last_scan_mono: float = 0.0

    def _scan_locked(self, *, force: bool = False) -> List[LoadedArtifact]:
        now_mono = time.monotonic()
        if not force and self._cache and (now_mono - self._last_scan_mono) < 2.0:
            return list(self._cache.values())
        self._last_scan_mono = now_mono

        if not self.artifacts_dir.exists():
            self._cache.clear()
            self._mtimes.clear()
            return []

        seen_ids: set[str] = set()
        for sub in sorted(self.artifacts_dir.iterdir(), key=lambda p: p.name):
            if not sub.is_dir():
                continue
            manifest_path = sub / "model_manifest.json"
            vocab_path = sub / "vocabulary.json"
            weights_path = sub / "model.pt"
            if not manifest_path.exists() or not vocab_path.exists():
                continue

            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            vocabulary = json.loads(vocab_path.read_text(encoding="utf-8"))
            artifact_id = str(manifest.get("artifact_id") or sub.name)
            seen_ids.add(artifact_id)

            weights_mtime = weights_path.stat().st_mtime if weights_path.exists() else -1.0
            manifest_mtime = manifest_path.stat().st_mtime
            vocab_mtime = vocab_path.stat().st_mtime
            fingerprint = max(weights_mtime, manifest_mtime, vocab_mtime)
            if not force and artifact_id in self._cache and self._mtimes.get(artifact_id) == fingerprint:
                continue

            model: Optional[DktLstmModel] = None
            if weights_path.exists():
                ckpt = torch.load(weights_path, map_location="cpu", weights_only=True)
                cfg = ckpt.get("model_config") or manifest.get("architecture") or {}
                model = DktLstmModel(
                    num_kcs=int(cfg.get("num_kcs", vocabulary["num_kcs"])),
                    embedding_dim=int(cfg.get("embedding_dim", 64)),
                    hidden_dim=int(cfg.get("hidden_dim", 128)),
                    num_layers=int(cfg.get("num_layers", 1)),
                    dropout=float(cfg.get("dropout", 0.2)),
                )
                model.load_state_dict(ckpt["state_dict"])
                model.eval()

            entry = LoadedArtifact(
                artifact_id=artifact_id,
                manifest=manifest,
                vocabulary=vocabulary,
                weights_path=weights_path,
                model=model,
            )
            self._cache[artifact_id] = entry
            self._mtimes[artifact_id] = fingerprint

        for stale_id in [k for k in self._cache.keys() if k not in seen_ids]:
            self._cache.pop(stale_id, None)
            self._mtimes.pop(stale_id, None)

        return list(self._cache.values())

    def refresh(self) -> List[LoadedArtifact]:
        with self._lock:
            return self._scan_locked(force=True)

    def list_manifests(self) -> List[Dict[str, Any]]:
        with self._lock:
            if not self._cache:
                self._scan_locked(force=True)
            entries = list(self._cache.values())
        return [
            {
                **entry.manifest,
                "weights_loaded": entry.weights_loaded,
                "vocab_kc_count": int(entry.vocabulary.get("num_kcs", 0)),
            }
            for entry in entries
        ]

    def get(self, model_version_id: str, *, require_weights: bool = False) -> LoadedArtifact:
        with self._lock:
            if not self._cache or model_version_id not in self._cache:
                self._scan_locked(force=False)
            entry = self._cache.get(model_version_id)
        if not entry:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"code": "MODEL_ARTIFACT_NOT_FOUND", "message": f"Không tìm thấy model artifact '{model_version_id}'."},
            )
        if require_weights and entry.model is None:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail={
                    "code": "MODEL_WEIGHTS_MISSING",
                    "message": f"Model '{model_version_id}' chưa có tệp trọng số model.pt đã huấn luyện.",
                },
            )
        return entry
