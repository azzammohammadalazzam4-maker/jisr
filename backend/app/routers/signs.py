"""Sign dictionary and enrolment endpoints."""

from __future__ import annotations

import json
import sqlite3

from fastapi import APIRouter, HTTPException, Query

from ..db import connection, row_to_dict
from ..schemas import SignCreate, SignOut, TemplateCreate, TemplateOut

router = APIRouter(prefix="/api", tags=["signs"])


@router.get("/signs", response_model=list[SignOut])
def list_signs() -> list[dict]:
    with connection() as conn:
        rows = conn.execute(
            """
            SELECT s.*, (SELECT COUNT(*) FROM templates t WHERE t.sign_id = s.id) AS templates
            FROM signs s ORDER BY s.gloss COLLATE NOCASE
            """
        ).fetchall()
    return [{**row_to_dict(r), "validated": bool(r["validated"])} for r in rows]


@router.post("/signs", response_model=SignOut, status_code=201)
def create_sign(payload: SignCreate) -> dict:
    arabic = (payload.arabic or payload.gloss).strip()
    with connection() as conn:
        try:
            cur = conn.execute(
                "INSERT INTO signs (gloss, arabic, region, notes, validated) VALUES (?, ?, ?, ?, 0)",
                (payload.gloss, arabic, payload.region.upper(), payload.notes),
            )
        except sqlite3.IntegrityError:
            raise HTTPException(status_code=409, detail="gloss already exists")
        row = conn.execute("SELECT * FROM signs WHERE id = ?", (cur.lastrowid,)).fetchone()
    return {**row_to_dict(row), "validated": False, "templates": 0}


@router.delete("/signs/{sign_id}", status_code=204, response_model=None)
def delete_sign(sign_id: int):
    with connection() as conn:
        deleted = conn.execute("DELETE FROM signs WHERE id = ?", (sign_id,)).rowcount
    if not deleted:
        raise HTTPException(status_code=404, detail="sign not found")


@router.get("/signs/{sign_id}/templates", response_model=list[TemplateOut])
def list_sign_templates(
    sign_id: int,
    include_features: bool = Query(default=False),
) -> list[dict]:
    with connection() as conn:
        exists = conn.execute("SELECT 1 FROM signs WHERE id = ?", (sign_id,)).fetchone()
        if not exists:
            raise HTTPException(status_code=404, detail="sign not found")
        rows = conn.execute(
            """
            SELECT t.*, s.gloss, s.arabic FROM templates t
            JOIN signs s ON s.id = t.sign_id
            WHERE t.sign_id = ? ORDER BY t.id
            """,
            (sign_id,),
        ).fetchall()
    out = []
    for row in rows:
        item = row_to_dict(row)
        item["features"] = json.loads(row["features"]) if include_features else None
        out.append(item)
    return out


@router.post("/signs/{sign_id}/templates", response_model=TemplateOut, status_code=201)
def add_template(sign_id: int, payload: TemplateCreate) -> dict:
    frames = len(payload.features)
    blob = json.dumps([[round(v, 6) for v in frame] for frame in payload.features])
    with connection() as conn:
        sign = conn.execute("SELECT * FROM signs WHERE id = ?", (sign_id,)).fetchone()
        if not sign:
            raise HTTPException(status_code=404, detail="sign not found")
        cur = conn.execute(
            """
            INSERT INTO templates (sign_id, features, frames, duration_ms, signer, source)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (sign_id, blob, frames, payload.duration_ms, payload.signer, payload.source),
        )
        row = conn.execute("SELECT * FROM templates WHERE id = ?", (cur.lastrowid,)).fetchone()
    item = row_to_dict(row)
    item.update({"gloss": sign["gloss"], "arabic": sign["arabic"]})
    item["features"] = payload.features
    return item


@router.delete("/templates/{template_id}", status_code=204, response_model=None)
def delete_template(template_id: int):
    with connection() as conn:
        deleted = conn.execute("DELETE FROM templates WHERE id = ?", (template_id,)).rowcount
    if not deleted:
        raise HTTPException(status_code=404, detail="template not found")


@router.get("/templates", response_model=list[TemplateOut])
def list_all_templates(include_features: bool = Query(default=True)) -> list[dict]:
    from ..store import load_template_rows

    rows = load_template_rows(include_features=include_features)
    return rows
