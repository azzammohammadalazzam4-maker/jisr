"""Pytest bootstrap: puts the AI package and backend on sys.path and points
the database at a throw-away directory so tests never touch real user data."""

from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
for extra in (ROOT / "ai", ROOT / "backend"):
    if str(extra) not in sys.path:
        sys.path.insert(0, str(extra))

_TMP = Path(tempfile.mkdtemp(prefix="jisr-tests-"))
os.environ.setdefault("JISR_DATA_DIR", str(_TMP))
os.environ.setdefault("JISR_DB", str(_TMP / "test.db"))


@pytest.fixture(scope="session")
def client():
    from fastapi.testclient import TestClient

    from app.main import app

    with TestClient(app) as c:
        yield c


@pytest.fixture
def fresh_client(tmp_path, monkeypatch):
    """A client backed by an isolated empty database."""
    monkeypatch.setenv("JISR_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("JISR_DB", str(tmp_path / "fresh.db"))

    from fastapi.testclient import TestClient

    from app.main import app

    with TestClient(app) as c:
        yield c
