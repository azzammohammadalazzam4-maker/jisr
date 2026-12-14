"""System, health, share and model-card endpoints."""

from __future__ import annotations

import os
import socket

from fastapi import APIRouter, Request

from jisr_ai.features import FEATURE_DIM

from .. import __version__
from ..db import db_path
from ..llm import status as llm_status
from ..schemas import AIStatusOut, HealthOut, ModelCardOut, StatsOut
from ..store import counts

router = APIRouter(prefix="/api", tags=["system"])


@router.get("/health", response_model=HealthOut)
def health() -> dict:
    c = counts()
    return {
        "status": "ok",
        "version": __version__,
        "feature_dim": FEATURE_DIM,
        "templates": c["templates"],
        "signs": c["signs"],
        "mode": "local-first",
    }


@router.get("/system/stats", response_model=StatsOut)
def stats() -> dict:
    c = counts()
    path = db_path()
    size = path.stat().st_size if path.exists() else 0
    return {
        "signs": c["signs"],
        "signs_with_templates": c["signs_with_templates"],
        "templates": c["templates"],
        "database": str(path),
        "database_bytes": size,
        "feature_dim": FEATURE_DIM,
    }


@router.get("/system/model-card", response_model=ModelCardOut)
def model_card() -> dict:
    return {
        "name": "JISR Template Matcher",
        "version": __version__,
        "method": (
            "Per-frame body-normalised hand/pose landmarks (105 dims) are matched "
            "with banded Dynamic Time Warping against templates recorded by the user."
        ),
        "inputs": {
            "frames": "6..600",
            "features_per_frame": FEATURE_DIM,
            "landmark_source": "MediaPipe Hands + Pose (browser, on-device)",
        },
        "limits": [
            "Signer-dependent: templates from one person may not transfer to another.",
            "Few-shot only: each sign needs several recorded examples.",
            "Small vocabulary: unknown signs are reported as unknown, never guessed.",
            "Not a pretrained Jordanian/Arabic sign-language model.",
            "Confidence is a distance-derived score, not a calibrated probability.",
        ],
        "trained_on_public_data": False,
        "notes": [
            "No video leaves the device for enrolment or recognition by default.",
            "Community validation is required before any sign is marked validated.",
            "See docs/MODEL_CARD.md and docs/LIMITATIONS.md.",
        ],
    }


def _lan_ip() -> str | None:
    """Best-effort private IPv4 address of this machine (no traffic is sent)."""
    try:
        probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            probe.connect(("10.255.255.255", 1))
            return probe.getsockname()[0]
        finally:
            probe.close()
    except OSError:
        return None


@router.get("/system/share")
def share(request: Request) -> dict:
    """Address to open the app from another device on the same network.

    A phone can only reach this server when it listens on the local network
    (JISR_HOST=0.0.0.0). Otherwise the returned URL is the local one.
    """
    lan_enabled = os.environ.get("JISR_HOST", "127.0.0.1") in {"0.0.0.0", "::", "*"}
    port = request.url.port or 8000
    local_url = f"http://{request.url.hostname}:{port}"
    ip = _lan_ip()
    lan_url = f"http://{ip}:{port}" if (ip and lan_enabled) else None
    return {
        "url": lan_url or local_url,
        "local_url": local_url,
        "lan_url": lan_url,
        "lan_enabled": lan_enabled,
    }


@router.get("/system/ai", response_model=AIStatusOut)
def ai_status() -> dict:
    """Whether the optional LLM planner is configured (no keys are ever returned)."""
    return llm_status()
