"""Text -> sign plan endpoint.

The endpoint decides *which* recorded signs to show for typed/spoken Arabic.
It never fabricates motion: a sign item only appears if that sign exists in the
dictionary, and the frontend can only replay templates that were actually
recorded. Unknown words are either fingerspelled with an explicitly illustrative
handshape set or dropped (``strict`` mode), and coverage is always reported.

The optional LLM planner (backend/app/llm.py) is constrained to the existing
vocabulary, so switching it on can never invent a sign.
"""

from __future__ import annotations

import time

from fastapi import APIRouter

from jisr_ai.text import Vocabulary, constrain_to_vocabulary, normalize, plan

from ..db import connection
from ..llm import configured as llm_configured
from ..llm import plan_with_llm
from ..schemas import ComposeRequest, ComposeResponse

router = APIRouter(prefix="/api", tags=["compose"])


def _load_vocabulary() -> tuple[Vocabulary, dict[int, dict]]:
    """Dictionary rows plus a per-sign motion summary (never invents motion)."""
    with connection() as conn:
        rows = conn.execute(
            """
            SELECT s.id, s.gloss, s.arabic, s.region, s.validated,
                   COUNT(t.id) AS templates,
                   MAX(t.frames) AS frames,
                   MAX(t.duration_ms) AS duration_ms
            FROM signs s
            LEFT JOIN templates t ON t.sign_id = s.id
            GROUP BY s.id
            ORDER BY s.gloss COLLATE NOCASE
            """
        ).fetchall()
    signs = [{key: row[key] for key in row.keys()} for row in rows]
    motion = {
        int(sign["id"]): {
            "has_motion": int(sign["templates"]) > 0,
            "frames": int(sign["frames"] or 0),
            "duration_ms": sign["duration_ms"],
        }
        for sign in signs
    }
    return Vocabulary.from_signs(signs), motion


def _decorate(items: list[dict], motion: dict[int, dict]) -> list[dict]:
    out: list[dict] = []
    for item in items:
        if item["kind"] == "sign":
            info = motion.get(int(item["sign_id"]), {})
            out.append(
                {
                    "kind": "sign",
                    "sign_id": int(item["sign_id"]),
                    "gloss": item["gloss"],
                    "arabic": item.get("arabic"),
                    "word": None,
                    "has_motion": bool(info.get("has_motion")),
                    "frames": int(info.get("frames") or 0),
                    "duration_ms": info.get("duration_ms"),
                }
            )
        else:
            out.append(
                {
                    "kind": "letters",
                    "sign_id": None,
                    "gloss": None,
                    "arabic": item.get("arabic"),
                    "word": item.get("word"),
                    "has_motion": True,
                    "frames": 0,
                    "duration_ms": None,
                }
            )
    return out


@router.post("/compose", response_model=ComposeResponse)
def compose_endpoint(payload: ComposeRequest) -> dict:
    started = time.perf_counter()
    vocabulary, motion = _load_vocabulary()
    text = payload.text.strip()

    base = plan(text, vocabulary, mode=payload.mode)
    source = "rules"
    warnings = list(base["warnings"])

    if payload.use_ai and text and llm_configured():
        glosses, meta = plan_with_llm(text, vocabulary.keys())
        if glosses:
            items = constrain_to_vocabulary(glosses, vocabulary)
            total = max(1, base["tokens"])
            matched = len(items)
            dropped = [g for g in glosses if vocabulary.lookup(normalize(g)) is None]
            if dropped:
                warnings.append(
                    "المخطِّط الذكي تجاهل كلمات خارج المفردات: " + "، ".join(dropped[:5])
                )
            base = {
                **base,
                "items": items,
                "matched_tokens": matched,
                "coverage": round(min(1.0, matched / total), 4),
                "warnings": warnings,
                "source": meta.get("source", "llm"),
            }
            source = str(meta.get("source", "llm"))
        else:
            warnings.append(
                "تعذّر استخدام المخطِّط الذكي الآن؛ استُخدم المخطِّط القواعدي المحلي."
            )
            source = "rules"
    elif payload.use_ai and not llm_configured():
        warnings.append("المخطِّط الذكي غير مُهيَّأ (لا مفاتيح)؛ استُخدم المخطِّط المحلي.")

    items = _decorate(base["items"], motion)
    if not any(item["kind"] == "sign" and item["has_motion"] for item in items):
        warnings.append(
            "لا توجد حركة مسجّلة لأي كلمة في هذه الجملة. سجّل الإشارات من القاموس أولاً."
        )

    elapsed = round((time.perf_counter() - started) * 1000, 2)
    return {
        "text": text,
        "mode": payload.mode,
        "items": items,
        "tokens": int(base["tokens"]),
        "matched_tokens": int(base["matched_tokens"]),
        "unknown_tokens": list(base["unknown_tokens"]),
        "coverage": float(base["coverage"]),
        "warnings": warnings,
        "source": source,
        "latency_ms": elapsed,
    }
