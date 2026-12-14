"""Optional, provider-agnostic LLM planner (OpenAI-compatible HTTP).

Why this exists
---------------
Turning a free Arabic sentence into a short sequence of *known* signs is a
planning problem. A small fast model does it well. But it must never invent a
sign: the model may only return glosses from a whitelist, and anything else is
discarded before it reaches the avatar.

Configuration (all optional, read from the environment at call time):

    JISR_LLM_BASE_URL   e.g. https://api.openai.com/v1  or http://127.0.0.1:11434/v1
    JISR_LLM_API_KEY    optional for local servers
    JISR_LLM_MODEL      e.g. gpt-4o-mini, gemini..., llama3.1

With no configuration JISR still works: the rule-based planner in
ai/jisr_ai/text.py is used and results are identical in shape.
"""

from __future__ import annotations

import hashlib
import json
import os
import time
import urllib.error
import urllib.request
from typing import Any

from .db import connection

SYSTEM_PROMPT = (
    "You convert an Arabic sentence into a short ordered sequence of signs from a fixed vocabulary. "
    "Rules: use ONLY glosses from the provided list; keep meaning, drop filler words; "
    "maximum 8 items; never explain. Return strict JSON: {\"glosses\": [\"...\"]}."
)


def config() -> dict[str, str | None]:
    base = os.environ.get("JISR_LLM_BASE_URL", "").strip().rstrip("/")
    model = os.environ.get("JISR_LLM_MODEL", "").strip()
    key = os.environ.get("JISR_LLM_API_KEY", "").strip() or None
    return {"base_url": base or None, "model": model or None, "api_key": key}


def configured() -> bool:
    cfg = config()
    return bool(cfg["base_url"] and cfg["model"])


def status() -> dict[str, Any]:
    cfg = config()
    return {
        "configured": configured(),
        "base_url": cfg["base_url"],
        "model": cfg["model"],
        "key_present": bool(cfg["api_key"]),
        "note": "بدون تهيئة، يستخدم جِسر المخطِّط القواعدي المحلي تلقائياً.",
    }


def _cache_key(text: str, vocabulary_keys: list[str], model: str) -> str:
    payload = json.dumps(
        {"t": text, "v": vocabulary_keys, "m": model},
        ensure_ascii=False,
        sort_keys=True,
    ).encode("utf-8")
    return hashlib.sha256(payload).hexdigest()


def _cache_get(key: str) -> list[str] | None:
    with connection() as conn:
        row = conn.execute("SELECT payload FROM compose_cache WHERE key = ?", (key,)).fetchone()
    if not row:
        return None
    try:
        return list(json.loads(row["payload"])["glosses"])
    except (KeyError, TypeError, ValueError):
        return None


def _cache_put(key: str, glosses: list[str]) -> None:
    with connection() as conn:
        conn.execute(
            "INSERT OR REPLACE INTO compose_cache (key, payload, created_at) VALUES (?, ?, datetime('now'))",
            (key, json.dumps({"glosses": glosses}, ensure_ascii=False)),
        )


def _post(url: str, api_key: str | None, body: dict[str, Any], timeout: float) -> dict[str, Any]:
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    request = urllib.request.Request(
        url, data=json.dumps(body).encode("utf-8"), headers=headers, method="POST"
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:  # noqa: S310
        return json.loads(response.read().decode("utf-8"))


def plan_with_llm(
    text: str,
    vocabulary_keys: list[str],
    timeout: float = 8.0,
) -> tuple[list[str] | None, dict[str, Any]]:
    """Return (glosses, meta). glosses is None when unavailable or invalid."""
    cfg = config()
    if not configured():
        return None, {"source": "rules", "reason": "not_configured"}

    model = cfg["model"] or ""
    key = _cache_key(text, vocabulary_keys, model)
    cached = _cache_get(key)
    if cached is not None:
        return cached, {"source": "cache", "model": model, "cached": True}

    body = {
        "model": model,
        "temperature": 0.0,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {
                "role": "user",
                "content": json.dumps(
                    {"vocabulary": vocabulary_keys, "sentence": text}, ensure_ascii=False
                ),
            },
        ],
        "response_format": {"type": "json_object"},
    }
    started = time.perf_counter()
    try:
        data = _post(f"{cfg['base_url']}/chat/completions", cfg["api_key"], body, timeout)
    except (urllib.error.URLError, TimeoutError, ValueError) as error:
        return None, {"source": "rules", "reason": f"llm_error:{type(error).__name__}"}

    elapsed = round((time.perf_counter() - started) * 1000, 1)
    try:
        content = data["choices"][0]["message"]["content"]
        parsed = json.loads(content)
        glosses = [str(g) for g in parsed.get("glosses", []) if isinstance(g, (str, int))]
    except (KeyError, IndexError, TypeError, ValueError):
        return None, {"source": "rules", "reason": "invalid_response", "latency_ms": elapsed}

    if not glosses:
        return None, {"source": "rules", "reason": "empty_response", "latency_ms": elapsed}

    glosses = glosses[:12]
    _cache_put(key, glosses)
    return glosses, {"source": "llm", "model": model, "latency_ms": elapsed, "cached": False}
