"""Typed request / response schemas (OpenAPI-visible)."""

from __future__ import annotations

import math
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator

FEATURE_DIM = 105


def _check_sequence(value: list[list[float]]) -> list[list[float]]:
    if not value:
        raise ValueError("features must contain at least one frame")
    if len(value) > 600:
        raise ValueError("too many frames (max 600)")
    for i, frame in enumerate(value):
        if len(frame) != FEATURE_DIM:
            raise ValueError(f"frame {i} has {len(frame)} values, expected {FEATURE_DIM}")
        if any(not math.isfinite(v) for v in frame):
            raise ValueError(f"frame {i} contains NaN/Infinity")
    return value


class SignCreate(BaseModel):
    gloss: str = Field(min_length=1, max_length=80)
    arabic: str | None = Field(default=None, max_length=200)
    region: str = Field(default="JO", max_length=8)
    notes: str | None = Field(default=None, max_length=500)

    @field_validator("gloss")
    @classmethod
    def strip_gloss(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("gloss cannot be blank")
        return v


class SignOut(BaseModel):
    id: int
    gloss: str
    arabic: str
    region: str
    notes: str | None
    validated: bool
    created_at: str
    templates: int = 0


class TemplateCreate(BaseModel):
    features: list[list[float]]
    duration_ms: int | None = Field(default=None, ge=0, le=60_000)
    signer: str | None = Field(default=None, max_length=60)
    source: Literal["web", "import", "test"] = "web"

    @field_validator("features")
    @classmethod
    def validate_features(cls, value: list[list[float]]) -> list[list[float]]:
        return _check_sequence(value)


class TemplateOut(BaseModel):
    id: int
    sign_id: int
    gloss: str
    arabic: str
    frames: int
    duration_ms: int | None
    signer: str | None
    source: str
    created_at: str
    features: list[list[float]] | None = None


class RecognizeRequest(BaseModel):
    features: list[list[float]]
    top_k: int = Field(default=3, ge=1, le=10)
    max_distance: float = Field(default=0.30, gt=0, le=5)

    @field_validator("features")
    @classmethod
    def validate_features(cls, value: list[list[float]]) -> list[list[float]]:
        return _check_sequence(value)


class MatchOut(BaseModel):
    sign_id: int
    gloss: str
    arabic: str
    distance: float
    confidence: float
    template_id: int | None = None


class RecognizeResponse(BaseModel):
    matches: list[MatchOut]
    unknown: bool
    reason: str
    latency_ms: float
    n_templates: int
    feature_dim: int = FEATURE_DIM


class EvaluateRequest(BaseModel):
    max_distance: float = Field(default=0.30, gt=0, le=5)


class CalibrateRequest(BaseModel):
    step: float = Field(default=0.05, gt=0, le=1)
    min_value: float = Field(default=0.10, gt=0, le=5)
    max_value: float = Field(default=0.60, gt=0, le=5)


class HealthOut(BaseModel):
    status: str
    version: str
    feature_dim: int
    templates: int
    signs: int
    mode: str


class StatsOut(BaseModel):
    signs: int
    signs_with_templates: int
    templates: int
    database: str
    database_bytes: int
    feature_dim: int


class ModelCardOut(BaseModel):
    name: str
    version: str
    method: str
    inputs: dict[str, Any]
    limits: list[str]
    trained_on_public_data: bool
    notes: list[str]


class ComposeRequest(BaseModel):
    text: str = Field(min_length=0, max_length=500)
    mode: Literal["fingerspell", "strict"] = "fingerspell"
    use_ai: bool = False


class ComposeItemOut(BaseModel):
    kind: Literal["sign", "letters"]
    sign_id: int | None = None
    gloss: str | None = None
    arabic: str | None = None
    word: str | None = None
    has_motion: bool = False
    frames: int = 0
    duration_ms: int | None = None


class ComposeResponse(BaseModel):
    text: str
    mode: str
    items: list[ComposeItemOut]
    tokens: int
    matched_tokens: int
    unknown_tokens: list[str]
    coverage: float
    warnings: list[str]
    source: str
    latency_ms: float


class AIStatusOut(BaseModel):
    configured: bool
    base_url: str | None
    model: str | None
    key_present: bool
    note: str
