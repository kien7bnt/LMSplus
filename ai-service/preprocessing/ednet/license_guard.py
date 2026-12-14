"""License & governance guard for public research datasets (specifically Riiid EdNet CC BY-NC 4.0)."""

from __future__ import annotations

from typing import Any, Dict

EDNET_SOURCE_URL = "https://github.com/riiid/ednet"
EDNET_LICENSE_NAME = "CC-BY-NC-4.0"
EDNET_REQUIRED_LICENSE_SCOPE = "RESEARCH_NON_COMMERCIAL"


def assert_ednet_research_only(
    *,
    license_scope: str = EDNET_REQUIRED_LICENSE_SCOPE,
    allow_production: bool = False,
) -> Dict[str, Any]:
    """Enforce that EdNet-derived artifacts are marked RESEARCH_NON_COMMERCIAL and blocked from production."""
    normalized_scope = str(license_scope or "").strip().upper()
    if normalized_scope != EDNET_REQUIRED_LICENSE_SCOPE:
        raise PermissionError(
            f"EdNet ({EDNET_LICENSE_NAME}) requires license_scope='{EDNET_REQUIRED_LICENSE_SCOPE}', got '{normalized_scope}'."
        )
    if bool(allow_production):
        raise PermissionError(
            f"EdNet ({EDNET_LICENSE_NAME}) cannot be marked allow_production=True; commercial deployment is forbidden."
        )
    return {
        "source_url": EDNET_SOURCE_URL,
        "dataset_license": EDNET_LICENSE_NAME,
        "license_scope": EDNET_REQUIRED_LICENSE_SCOPE,
        "allow_production": False,
        "note": "Only permitted for offline research, benchmarking, and Shadow Evaluation.",
    }
