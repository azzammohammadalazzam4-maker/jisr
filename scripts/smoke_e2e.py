"""End-to-end smoke test against a running JISR server.

    python scripts/smoke_e2e.py

It creates a temporary sign with SYNTHETIC motion, recognises it, runs the real
evaluation endpoint, and deletes the sign afterwards. Synthetic data is used here
only to prove the plumbing; it is never presented as a recognition result.
"""

from __future__ import annotations

import json
import math
import sys
import time
import urllib.error
import urllib.request

BASE = "http://127.0.0.1:8000"
DIM = 105


def call(path: str, method: str = "GET", body: dict | None = None):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    request = urllib.request.Request(
        BASE + path,
        data=data,
        method=method,
        headers={"Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            raw = response.read()
            return response.status, json.loads(raw) if raw else None
    except urllib.error.HTTPError as error:
        return error.code, error.read().decode("utf-8", "replace")


def synthetic(seed: int, frames: int = 24, jitter: float = 0.0) -> list[list[float]]:
    out = []
    for i in range(frames):
        t = i / max(1, frames - 1)
        row = [0.0] * DIM
        for k in range(18):
            row[k] = 0.35 * math.sin(2 * math.pi * (1 + seed) * t + k * 0.1)
        for k in range(18, 102):
            row[k] = 0.20 * math.cos(2 * math.pi * (1 + seed) * t + k * 0.05)
        row[102:105] = [1.0, 1.0, 1.0]
        if jitter:
            row = [v + math.sin(i * 1.7 + j) * jitter for j, v in enumerate(row)]
        out.append(row)
    return out


def main() -> int:
    ok = True
    status, health = call("/api/health")
    print(f"health            : {status} {health}")
    ok &= status == 200

    gloss = f"SMOKE-{int(time.time())}"
    status, sign = call("/api/signs", "POST", {"gloss": gloss, "arabic": gloss})
    print(f"create sign       : {status}")
    ok &= status == 201
    if status != 201:
        return 1

    sign_id = sign["id"]
    for i in range(2):
        status, _ = call(
            f"/api/signs/{sign_id}/templates",
            "POST",
            {"features": synthetic(3, jitter=0.004 if i else 0.0), "duration_ms": 900, "source": "test"},
        )
        ok &= status == 201
    print(f"add 2 templates   : {'ok' if ok else 'failed'}")

    status, recognized = call(
        "/api/recognize", "POST", {"features": synthetic(3, jitter=0.006), "top_k": 3}
    )
    best = (recognized or {}).get("matches", [{}])[0] if isinstance(recognized, dict) else {}
    print(f"recognize         : {status} best={best.get('gloss')} distance={best.get('distance')}")
    ok &= status == 200 and best.get("gloss") == gloss

    status, report = call("/api/evaluate/leave-one-out", "POST", {"max_distance": 0.5})
    accuracy = (report or {}).get("accuracy") if isinstance(report, dict) else None
    print(f"evaluate          : {status} accuracy={accuracy} evaluated={(report or {}).get('evaluated')}")
    ok &= status == 200 and (report or {}).get("ok") is True

    status, _ = call(f"/api/signs/{sign_id}", "DELETE")
    print(f"cleanup           : {status}")
    ok &= status == 204

    print("\nRESULT:", "PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
