"""Pydantic request & response contracts for `/internal/v1/*`."""

from __future__ import annotations

from typing import Any, Dict, List, Optional
from pydantic import BaseModel, ConfigDict, Field


class _AiSchema(BaseModel):
    model_config = ConfigDict(protected_namespaces=())


class InteractionInput(_AiSchema):
    kc_key: str
    is_correct: int = Field(..., ge=0, le=1)
    sequence_index: Optional[int] = None
    occurred_at: Optional[str] = None


class CompatibilityValidateRequest(_AiSchema):
    model_version_id: str
    profile_version_id: Optional[str] = None
    kc_keys: List[str] = Field(default_factory=list, max_length=2500)


class StateInitRequest(_AiSchema):
    model_version_id: str
    student_ref: str


class StateUpdateRequest(_AiSchema):
    model_version_id: str
    state_payload: Optional[Dict[str, Any]] = None
    interactions: List[InteractionInput] = Field(default_factory=list, max_length=2500)


class StateReplayRequest(_AiSchema):
    model_version_id: str
    interactions_ordered: List[InteractionInput] = Field(default_factory=list, max_length=2500)


class BatchPredictItem(_AiSchema):
    student_ref: str
    state_payload: Optional[Dict[str, Any]] = None
    target_kc_keys: List[str] = Field(default_factory=list, max_length=2500)


class BatchPredictRequest(_AiSchema):
    model_version_id: str
    items: List[BatchPredictItem] = Field(default_factory=list, max_length=500)
