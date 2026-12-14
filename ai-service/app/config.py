"""Configuration & internal token verification for LMS+ AI Service."""

from __future__ import annotations

import hmac
import os
from pathlib import Path
from fastapi import Header, HTTPException, status


def get_artifacts_dir() -> Path:
    raw = str(os.environ.get("LMSPLUS_AI_ARTIFACTS_DIR") or "").strip()
    if raw:
        return Path(raw)
    return Path(__file__).resolve().parents[1] / "artifacts"


def get_internal_token() -> str:
    return str(os.environ.get("LMSPLUS_AI_INTERNAL_TOKEN") or "").strip()


async def verify_internal_token(
    x_lms_internal_token: str | None = Header(default=None, alias="X-LMS-Internal-Token"),
) -> str:
    """Fail-closed internal token guard; client browsers never hold or send this token."""
    expected = get_internal_token()
    if not expected:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={"code": "AI_INTERNAL_TOKEN_NOT_CONFIGURED", "message": "Dịch vụ AI chưa cấu hình mã xác thực nội bộ."},
        )
    provided = str(x_lms_internal_token or "").strip()
    if not provided or not hmac.compare_digest(provided, expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_INTERNAL_TOKEN", "message": "Không được phép truy cập API nội bộ AI Service."},
        )
    return provided
