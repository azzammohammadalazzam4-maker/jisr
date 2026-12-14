"""Template matching over enrolled signs."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Iterable, Sequence

import numpy as np

from .dtw import DEFAULT_RESAMPLE, dtw_distance, resample
from .features import FEATURE_DIM, validate_sequence

# Empirical starting point, NOT a calibrated probability. Distances depend on
# signing speed, camera and enrolment quality; recalibrate per user
# (see docs/EVALUATION.md).
DEFAULT_MAX_DISTANCE = 0.30


@dataclass
class Template:
    id: int
    sign_id: int
    gloss: str
    arabic: str
    features: np.ndarray  # (frames, 105)
    signer: str | None = None
    duration_ms: int | None = None

    def __post_init__(self) -> None:
        self.features = validate_sequence(self.features)


@dataclass
class Match:
    sign_id: int
    gloss: str
    arabic: str
    distance: float
    confidence: float
    template_id: int | None = None


def build_templates(rows: Iterable[dict[str, Any]]) -> list[Template]:
    """Convert database rows (with a decoded ``features`` array) to templates."""
    out: list[Template] = []
    for row in rows:
        out.append(
            Template(
                id=int(row["id"]),
                sign_id=int(row["sign_id"]),
                gloss=str(row["gloss"]),
                arabic=str(row["arabic"]),
                features=np.asarray(row["features"], dtype=np.float32),
                signer=row.get("signer"),
                duration_ms=row.get("duration_ms"),
            )
        )
    return out


def _confidence(distance: float, max_distance: float) -> float:
    if not np.isfinite(distance) or max_distance <= 0:
        return 0.0
    return float(np.clip(1.0 - distance / max_distance, 0.0, 1.0))


def recognize(
    query: Sequence[Sequence[float]] | np.ndarray,
    templates: Sequence[Template],
    top_k: int = 3,
    max_distance: float = DEFAULT_MAX_DISTANCE,
    resample_to: int = DEFAULT_RESAMPLE,
    exclude_template_id: int | None = None,
) -> dict[str, Any]:
    """Return ranked matches and whether the result should be treated as unknown.

    ``unknown`` is True when there are no templates, or when the best distance
    is above ``max_distance``. We never invent a translation for an unknown
    gesture: the caller must show alternatives / ask the user to repeat.
    """
    q = validate_sequence(query)
    if not templates:
        return {"matches": [], "unknown": True, "reason": "no_templates"}

    q_rs = resample(q, resample_to)
    best_per_sign: dict[int, Match] = {}

    for tpl in templates:
        if exclude_template_id is not None and tpl.id == exclude_template_id:
            continue
        d = dtw_distance(q_rs, resample(tpl.features, resample_to))
        conf = _confidence(d, max_distance)
        current = best_per_sign.get(tpl.sign_id)
        if current is None or d < current.distance:
            best_per_sign[tpl.sign_id] = Match(
                sign_id=tpl.sign_id,
                gloss=tpl.gloss,
                arabic=tpl.arabic,
                distance=round(d, 5),
                confidence=round(conf, 4),
                template_id=tpl.id,
            )

    if not best_per_sign:
        return {"matches": [], "unknown": True, "reason": "no_templates"}

    ranked = sorted(best_per_sign.values(), key=lambda m: m.distance)[: max(1, top_k)]
    best = ranked[0]
    return {
        "matches": [m.__dict__ for m in ranked],
        "unknown": best.distance > max_distance,
        "reason": "threshold" if best.distance > max_distance else "match",
    }


def feature_dim() -> int:
    return FEATURE_DIM


def describe(templates: Sequence[Template]) -> dict[str, Any]:
    signs = sorted({t.gloss for t in templates})
    durations = [t.duration_ms for t in templates if t.duration_ms]
    return {
        "templates": len(templates),
        "signs": len(signs),
        "glosses": signs,
        "mean_duration_ms": int(sum(durations) / len(durations)) if durations else None,
    }
