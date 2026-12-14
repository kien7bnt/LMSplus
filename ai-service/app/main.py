"""FastAPI entrypoint for LMS+ Learning Intelligence AI Service (port 8010)."""

from __future__ import annotations

import logging
from pathlib import Path
import time
from typing import Any, Dict, Optional
from fastapi import Depends, FastAPI, HTTPException, status
import torch

from app.config import verify_internal_token
from app.inference import (
    check_compatibility,
    init_student_state,
    predict_from_state,
    replay_student_state,
    update_student_state,
)
from app.registry import ArtifactRegistry
from app.schemas import (
    BatchPredictRequest,
    CompatibilityValidateRequest,
    StateInitRequest,
    StateReplayRequest,
    StateUpdateRequest,
)

logger = logging.getLogger("lmsplus.ai_service")


def create_app(artifacts_dir: Optional[Path] = None) -> FastAPI:
    started_at = time.monotonic()
    registry = ArtifactRegistry(artifacts_dir=artifacts_dir)
    registry.refresh()

    application = FastAPI(
        title="LMS+ Learning Intelligence AI Service",
        version="0.3.0",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
    )
    application.state.registry = registry

    @application.get("/internal/v1/health")
    def health(_tok: str = Depends(verify_internal_token)) -> Dict[str, Any]:
        manifests = registry.list_manifests()
        loaded = sum(1 for m in manifests if m.get("weights_loaded"))
        return {
            "status": "ok",
            "pytorch_version": torch.__version__,
            "loaded_models_count": loaded,
            "available_artifacts_count": len(manifests),
            "uptime_sec": round(time.monotonic() - started_at, 2),
        }

    @application.get("/internal/v1/models")
    def list_models(_tok: str = Depends(verify_internal_token)) -> Dict[str, Any]:
        return {"items": registry.list_manifests()}

    @application.post("/internal/v1/compatibility/validate")
    def validate_compatibility(
        req: CompatibilityValidateRequest,
        _tok: str = Depends(verify_internal_token),
    ) -> Dict[str, Any]:
        artifact = registry.get(req.model_version_id, require_weights=False)
        return check_compatibility(artifact, req.kc_keys)

    @application.post("/internal/v1/state/init")
    def state_init(
        req: StateInitRequest,
        _tok: str = Depends(verify_internal_token),
    ) -> Dict[str, Any]:
        artifact = registry.get(req.model_version_id, require_weights=True)
        return init_student_state(artifact)

    @application.post("/internal/v1/state/update")
    def state_update(
        req: StateUpdateRequest,
        _tok: str = Depends(verify_internal_token),
    ) -> Dict[str, Any]:
        artifact = registry.get(req.model_version_id, require_weights=True)
        try:
            return update_student_state(artifact, req.state_payload, req.interactions)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail={"code": "INVALID_HIDDEN_STATE", "message": str(exc)},
            ) from exc

    @application.post("/internal/v1/state/replay")
    def state_replay(
        req: StateReplayRequest,
        _tok: str = Depends(verify_internal_token),
    ) -> Dict[str, Any]:
        artifact = registry.get(req.model_version_id, require_weights=True)
        return replay_student_state(artifact, req.interactions_ordered)

    @application.post("/internal/v1/predict/batch")
    def predict_batch(
        req: BatchPredictRequest,
        _tok: str = Depends(verify_internal_token),
    ) -> Dict[str, Any]:
        artifact = registry.get(req.model_version_id, require_weights=True)
        try:
            results = [
                {
                    "student_ref": item.student_ref,
                    "predictions": predict_from_state(
                        artifact,
                        item.state_payload,
                        item.target_kc_keys or None,
                    ),
                }
                for item in req.items
            ]
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail={"code": "INVALID_HIDDEN_STATE", "message": str(exc)},
            ) from exc
        return {"results": results}

    return application


app = create_app()
