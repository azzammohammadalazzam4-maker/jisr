"""API tests for text -> sign composition (real SQLite, real planner)."""

from __future__ import annotations

import numpy as np


def frames(seed: int = 1, n: int = 16) -> list[list[float]]:
    t = np.linspace(0, 1, n)[:, None]
    seq = np.zeros((n, 105), dtype=np.float32)
    seq[:, 18:102] = 0.1 * np.sin(2 * np.pi * seed * t)
    seq[:, 102:105] = [1, 1, 1]
    return [[round(float(v), 5) for v in row] for row in seq]


def test_compose_reports_unknown_words(fresh_client):
    r = fresh_client.post("/api/compose", json={"text": "نص غريب تماما", "mode": "strict"})
    assert r.status_code == 200
    body = r.json()
    assert body["mode"] == "strict"
    assert body["items"] == []
    assert body["coverage"] == 0.0
    assert body["warnings"]
    assert body["source"] == "rules"
    assert body["latency_ms"] >= 0.0


def test_compose_matches_seeded_vocabulary_without_motion(fresh_client):
    r = fresh_client.post("/api/compose", json={"text": "مرحبا ماء", "mode": "strict"})
    body = r.json()
    kinds = [item["kind"] for item in body["items"]]
    assert kinds == ["sign", "sign"]
    assert body["items"][0]["gloss"] == "مرحبا"
    assert all(item["has_motion"] is False for item in body["items"])
    assert any("لا توجد حركة مسجّلة" in w for w in body["warnings"])


def test_compose_reports_motion_after_enrolment(fresh_client):
    sign = fresh_client.post("/api/signs", json={"gloss": "اختبار"}).json()
    fresh_client.post(
        f"/api/signs/{sign['id']}/templates",
        json={"features": frames(), "duration_ms": 900},
    )
    body = fresh_client.post("/api/compose", json={"text": "اختبار"}).json()
    item = body["items"][0]
    assert item["has_motion"] is True
    assert item["frames"] == 16
    assert item["duration_ms"] == 900


def test_compose_fingerspells_unknown_by_default(fresh_client):
    body = fresh_client.post("/api/compose", json={"text": "مرحبا تفاحة"}).json()
    words = [item["word"] for item in body["items"] if item["kind"] == "letters"]
    assert words == ["تفاحة"]
    assert any("تهجئة" in w for w in body["warnings"])


def test_compose_ai_requested_but_not_configured_stays_local(fresh_client, monkeypatch):
    monkeypatch.delenv("JISR_LLM_BASE_URL", raising=False)
    monkeypatch.delenv("JISR_LLM_MODEL", raising=False)
    body = fresh_client.post(
        "/api/compose", json={"text": "مرحبا", "mode": "strict", "use_ai": True}
    ).json()
    assert body["source"] == "rules"
    assert any("غير مُهيَّأ" in w for w in body["warnings"])


def test_ai_status_never_returns_the_key(fresh_client, monkeypatch):
    monkeypatch.setenv("JISR_LLM_BASE_URL", "http://127.0.0.1:11434/v1")
    monkeypatch.setenv("JISR_LLM_MODEL", "llama3.1")
    monkeypatch.setenv("JISR_LLM_API_KEY", "super-secret-key")
    body = fresh_client.get("/api/system/ai").json()
    assert body["configured"] is True
    assert body["key_present"] is True
    assert body["base_url"] == "http://127.0.0.1:11434/v1"
    assert "super-secret-key" not in str(body)


def test_compose_rejects_too_long_text(fresh_client):
    r = fresh_client.post("/api/compose", json={"text": "ا" * 501})
    assert r.status_code == 422


def test_compose_empty_text_is_not_an_error(fresh_client):
    r = fresh_client.post("/api/compose", json={"text": ""})
    assert r.status_code == 200
    assert r.json()["items"] == []
