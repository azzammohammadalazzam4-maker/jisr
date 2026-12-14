"""Tests for template recognition and the honest evaluation report."""

from __future__ import annotations

import numpy as np

from jisr_ai.evaluate import leave_one_out
from jisr_ai.recognizer import Template, build_templates, recognize

from .test_dtw import synth


def make_templates() -> list[Template]:
    return [
        Template(id=1, sign_id=1, gloss="مرحبا", arabic="مرحبا", features=synth(1)),
        Template(id=2, sign_id=1, gloss="مرحبا", arabic="مرحبا", features=synth(1, jitter=0.01)),
        Template(id=3, sign_id=2, gloss="شكرا", arabic="شكرا", features=synth(6)),
        Template(id=4, sign_id=2, gloss="شكرا", arabic="شكرا", features=synth(6, jitter=0.01)),
    ]


def test_recognize_returns_best_sign_first():
    templates = make_templates()
    result = recognize(synth(1, jitter=0.005), templates, top_k=2)
    assert result["unknown"] is False
    assert result["matches"][0]["gloss"] == "مرحبا"
    assert result["matches"][0]["distance"] < result["matches"][1]["distance"]


def test_unknown_when_no_templates():
    result = recognize(synth(1), [], top_k=3)
    assert result["unknown"] is True
    assert result["reason"] == "no_templates"


def test_unknown_when_threshold_is_tight():
    result = recognize(synth(9), make_templates(), top_k=3, max_distance=0.0001)
    assert result["unknown"] is True
    assert result["reason"] == "threshold"


def test_leave_one_out_reports_real_numbers():
    report = leave_one_out(make_templates(), max_distance=0.5)
    assert report["ok"] is True
    assert report["protocol"] == "signer_dependent_leave_one_out"
    assert report["evaluated"] == 4
    assert 0.0 <= report["accuracy"] <= 1.0
    assert report["accuracy"] >= 0.5
    assert len(report["caveats"]) >= 3


def test_leave_one_out_needs_two_templates():
    one = [Template(id=1, sign_id=1, gloss="أ", arabic="أ", features=synth(1))]
    report = leave_one_out(one)
    assert report["ok"] is False


def test_build_templates_from_rows():
    rows = [
        {
            "id": 7,
            "sign_id": 3,
            "gloss": "ماء",
            "arabic": "ماء",
            "features": np.zeros((12, 105)).tolist(),
            "signer": "s1",
            "duration_ms": 900,
        }
    ]
    templates = build_templates(rows)
    assert templates[0].id == 7
    assert templates[0].features.shape == (12, 105)
