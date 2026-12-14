"""Shared template loading helpers."""

from __future__ import annotations

import json
from typing import Any

from jisr_ai.recognizer import Template

from .db import connection


def load_template_rows(include_features: bool = True) -> list[dict[str, Any]]:
    with connection() as conn:
        rows = conn.execute(
            """
            SELECT t.id, t.sign_id, t.features, t.frames, t.duration_ms, t.signer,
                   t.source, t.created_at, s.gloss, s.arabic
            FROM templates t JOIN signs s ON s.id = t.sign_id
            ORDER BY t.id
            """
        ).fetchall()
    out: list[dict[str, Any]] = []
    for row in rows:
        item = {key: row[key] for key in row.keys()}
        item["features"] = json.loads(row["features"]) if include_features else None
        out.append(item)
    return out


def load_templates() -> list[Template]:
    rows = [r for r in load_template_rows() if r["features"]]
    return [
        Template(
            id=r["id"],
            sign_id=r["sign_id"],
            gloss=r["gloss"],
            arabic=r["arabic"],
            features=r["features"],
            signer=r.get("signer"),
            duration_ms=r.get("duration_ms"),
        )
        for r in rows
    ]


def counts() -> dict[str, int]:
    with connection() as conn:
        signs = conn.execute("SELECT COUNT(*) AS n FROM signs").fetchone()["n"]
        templates = conn.execute("SELECT COUNT(*) AS n FROM templates").fetchone()["n"]
        with_templates = conn.execute(
            "SELECT COUNT(DISTINCT sign_id) AS n FROM templates"
        ).fetchone()["n"]
    return {"signs": signs, "templates": templates, "signs_with_templates": with_templates}
