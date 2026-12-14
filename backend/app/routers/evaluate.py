"""Evaluation endpoints — every number is computed from real enrolled data."""

from __future__ import annotations

from fastapi import APIRouter

from jisr_ai.evaluate import calibrate_threshold, leave_one_out

from ..schemas import CalibrateRequest, EvaluateRequest
from ..store import load_templates

router = APIRouter(prefix="/api/evaluate", tags=["evaluation"])


@router.post("/leave-one-out")
def leave_one_out_endpoint(payload: EvaluateRequest) -> dict:
    return leave_one_out(load_templates(), max_distance=payload.max_distance)


@router.post("/calibrate")
def calibrate_endpoint(payload: CalibrateRequest) -> dict:
    grid = []
    value = payload.min_value
    while value <= payload.max_value + 1e-9:
        grid.append(round(value, 3))
        value += payload.step
    return calibrate_threshold(load_templates(), grid=grid)
