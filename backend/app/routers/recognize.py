"""Recognition endpoint."""

from __future__ import annotations

import time

from fastapi import APIRouter

from jisr_ai.features import FEATURE_DIM
from jisr_ai.recognizer import recognize

from ..schemas import RecognizeRequest, RecognizeResponse
from ..store import load_templates

router = APIRouter(prefix="/api", tags=["recognition"])


@router.post("/recognize", response_model=RecognizeResponse)
def recognize_endpoint(payload: RecognizeRequest) -> dict:
    started = time.perf_counter()
    templates = load_templates()
    result = recognize(
        payload.features,
        templates,
        top_k=payload.top_k,
        max_distance=payload.max_distance,
    )
    elapsed = round((time.perf_counter() - started) * 1000, 2)
    return {
        "matches": result["matches"],
        "unknown": result["unknown"],
        "reason": result.get("reason", "match"),
        "latency_ms": elapsed,
        "n_templates": len(templates),
        "feature_dim": FEATURE_DIM,
    }
