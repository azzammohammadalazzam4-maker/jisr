"""End-to-end API tests (real HTTP layer, real SQLite, no mocks of the AI)."""

from __future__ import annotations

import numpy as np

from .test_dtw import synth


def as_list(seq: np.ndarray) -> list[list[float]]:
    return [[round(float(v), 5) for v in frame] for frame in seq]


def test_health(fresh_client):
    r = fresh_client.get("/api/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    assert body["feature_dim"] == 105
    assert body["mode"] == "local-first"


def test_seeded_dictionary_has_no_fake_motion(fresh_client):
    r = fresh_client.get("/api/signs")
    assert r.status_code == 200
    signs = r.json()
    assert len(signs) >= 20
    assert all(s["templates"] == 0 for s in signs)
    assert all(s["validated"] is False for s in signs)


def test_enrol_then_recognise(fresh_client):
    sign = fresh_client.post("/api/signs", json={"gloss": "اختبار", "arabic": "اختبار"}).json()
    payload = {"features": as_list(synth(1)), "duration_ms": 1200, "signer": "tester"}
    t = fresh_client.post(f"/api/signs/{sign['id']}/templates", json=payload)
    assert t.status_code == 201
    assert t.json()["frames"] == 24

    r = fresh_client.post(
        "/api/recognize", json={"features": as_list(synth(1, jitter=0.005)), "top_k": 1}
    )
    assert r.status_code == 200
    body = r.json()
    assert body["matches"], body
    assert body["matches"][0]["gloss"] == "اختبار"
    assert body["unknown"] is False
    assert body["latency_ms"] >= 0.0


def test_recognise_rejects_wrong_feature_dim(fresh_client):
    r = fresh_client.post("/api/recognize", json={"features": [[0.0] * 10]})
    assert r.status_code == 422


def test_duplicate_gloss_conflicts(fresh_client):
    fresh_client.post("/api/signs", json={"gloss": "تكرار"})
    r = fresh_client.post("/api/signs", json={"gloss": "تكرار"})
    assert r.status_code == 409


def test_evaluation_endpoint(fresh_client):
    a = fresh_client.post("/api/signs", json={"gloss": "واحد"}).json()
    b = fresh_client.post("/api/signs", json={"gloss": "اثنان"}).json()
    for sign, seed in ((a, 1), (b, 4)):
        for _ in range(2):
            fresh_client.post(
                f"/api/signs/{sign['id']}/templates",
                json={"features": as_list(synth(seed)), "source": "test"},
            )
    r = fresh_client.post("/api/evaluate/leave-one-out", json={"max_distance": 0.5})
    assert r.status_code == 200
    report = r.json()
    assert report["ok"] is True
    assert report["evaluated"] == 4
    assert report["n_signs"] == 2


def test_templates_include_features_on_request(fresh_client):
    sign = fresh_client.post("/api/signs", json={"gloss": "أفاتار"}).json()
    fresh_client.post(
        f"/api/signs/{sign['id']}/templates", json={"features": as_list(synth(2))}
    )
    r = fresh_client.get(f"/api/signs/{sign['id']}/templates?include_features=true")
    assert r.status_code == 200
    rows = r.json()
    assert len(rows) == 1
    assert len(rows[0]["features"]) == 24
    assert len(rows[0]["features"][0]) == 105


def test_delete_sign_cascades_templates(fresh_client):
    sign = fresh_client.post("/api/signs", json={"gloss": "حذف"}).json()
    fresh_client.post(f"/api/signs/{sign['id']}/templates", json={"features": as_list(synth(3))})
    assert fresh_client.delete(f"/api/signs/{sign['id']}").status_code == 204
    assert fresh_client.delete(f"/api/signs/{sign['id']}").status_code == 404
    assert fresh_client.get("/api/templates").json() == []


def test_model_card_is_honest(fresh_client):
    card = fresh_client.get("/api/system/model-card").json()
    assert card["trained_on_public_data"] is False
    assert any("not a pretrained" in limit.lower() for limit in card["limits"])
