"""Honest, small-scale evaluation of the template baseline.

Everything here is computed from data the user actually recorded. There are no
fabricated numbers: if two templates exist, you get a leave-one-out result over
those two templates and nothing more.
"""

from __future__ import annotations

import time
from typing import Any, Sequence

import numpy as np

from .recognizer import DEFAULT_MAX_DISTANCE, Template, _confidence, recognize


def leave_one_out(
    templates: Sequence[Template],
    max_distance: float = DEFAULT_MAX_DISTANCE,
) -> dict[str, Any]:
    """Signer-dependent leave-one-out accuracy over enrolled templates.

    Each template is used once as a query while the remaining templates are the
    gallery. Because the same person recorded everything, this measures
    *repeatability*, not generalisation to new signers. Be explicit about that
    whenever you quote the number.
    """
    started = time.perf_counter()
    if len(templates) < 2:
        return {
            "ok": False,
            "reason": "need_at_least_2_templates",
            "n_templates": len(templates),
        }

    per_sign: dict[str, dict[str, float]] = {}
    correct = 0
    evaluated = 0
    confidences: list[float] = []
    confusion: dict[str, dict[str, int]] = {}

    for tpl in templates:
        result = recognize(
            tpl.features,
            templates,
            top_k=1,
            max_distance=max_distance,
            exclude_template_id=tpl.id,
        )
        matches = result["matches"]
        evaluated += 1
        truth = tpl.gloss
        bucket = per_sign.setdefault(truth, {"evaluated": 0, "correct": 0})
        bucket["evaluated"] += 1
        confusion.setdefault(truth, {})

        if matches:
            predicted = matches[0]["gloss"]
            confusion[truth][predicted] = confusion[truth].get(predicted, 0) + 1
            confidences.append(float(matches[0]["confidence"]))
            if predicted == truth:
                correct += 1
                bucket["correct"] += 1

    for gloss, bucket in per_sign.items():
        bucket["accuracy"] = round(bucket["correct"] / bucket["evaluated"], 4)

    elapsed_ms = round((time.perf_counter() - started) * 1000, 2)
    return {
        "ok": True,
        "protocol": "signer_dependent_leave_one_out",
        "n_templates": len(templates),
        "n_signs": len(per_sign),
        "accuracy": round(correct / evaluated, 4) if evaluated else 0.0,
        "correct": correct,
        "evaluated": evaluated,
        "mean_confidence": round(float(np.mean(confidences)), 4) if confidences else 0.0,
        "per_sign": per_sign,
        "confusion": confusion,
        "max_distance": max_distance,
        "elapsed_ms": elapsed_ms,
        "caveats": [
            "Same signer in query and gallery: this is repeatability, not generalisation.",
            "Accuracy is capped by how many templates exist per sign.",
            "Confidence is a distance-derived score, not a calibrated probability.",
        ],
    }


def calibrate_threshold(
    templates: Sequence[Template],
    grid: Sequence[float] = (0.10, 0.15, 0.20, 0.25, 0.30, 0.35, 0.40),
) -> dict[str, Any]:
    """Pick the max_distance that maximises leave-one-out accuracy."""
    rows = []
    for value in grid:
        report = leave_one_out(templates, max_distance=float(value))
        if report.get("ok"):
            rows.append(
                {
                    "max_distance": float(value),
                    "accuracy": report["accuracy"],
                    "mean_confidence": report["mean_confidence"],
                }
            )
    if not rows:
        return {"ok": False, "reason": "not_enough_templates"}
    best = max(rows, key=lambda r: (r["accuracy"], -abs(r["max_distance"] - DEFAULT_MAX_DISTANCE)))
    return {"ok": True, "best": best, "grid": rows}


def confidence_of(distance: float, max_distance: float = DEFAULT_MAX_DISTANCE) -> float:
    return _confidence(distance, max_distance)
