"""SQLite storage. Local-first: the default database is a file on this machine."""

from __future__ import annotations

import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator


def data_dir() -> Path:
    raw = os.environ.get("JISR_DATA_DIR")
    return Path(raw) if raw else Path(__file__).resolve().parents[1] / "data"


def db_path() -> Path:
    raw = os.environ.get("JISR_DB")
    return Path(raw) if raw else data_dir() / "jisr.db"


SCHEMA = """
CREATE TABLE IF NOT EXISTS signs (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    gloss       TEXT NOT NULL UNIQUE,
    arabic      TEXT NOT NULL,
    region      TEXT NOT NULL DEFAULT 'JO',
    notes       TEXT,
    validated   INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS templates (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    sign_id     INTEGER NOT NULL REFERENCES signs(id) ON DELETE CASCADE,
    features    TEXT NOT NULL,
    frames      INTEGER NOT NULL,
    duration_ms INTEGER,
    signer      TEXT,
    source      TEXT NOT NULL DEFAULT 'web',
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_templates_sign ON templates(sign_id);

CREATE TABLE IF NOT EXISTS compose_cache (
    key         TEXT PRIMARY KEY,
    payload     TEXT NOT NULL,
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
"""

# Placeholder vocabulary. These are *labels* only: no motion is claimed until a
# signer records it. Every seeded row is unvalidated (validated = 0).
SEED_SIGNS: list[tuple[str, str]] = [
    ("مرحبا", "تحية عند اللقاء"),
    ("شكرا", "شكر وتقدير"),
    ("نعم", "موافقة"),
    ("لا", "رفض"),
    ("من فضلك", "طلب مهذب"),
    ("كيف حالك", "سؤال عن الحال"),
    ("أنا", "ضمير المتكلم"),
    ("اسمي", "تقديم الاسم"),
    ("ماء", "طلب أو ذكر الماء"),
    ("طعام", "طلب أو ذكر الطعام"),
    ("مساعدة", "طلب مساعدة"),
    ("طبيب", "طلب طبيب"),
    ("مستشفى", "مكان طبي"),
    ("توقف", "طلب التوقف"),
    ("انتظر", "طلب الانتظار"),
    ("أين", "سؤال عن المكان"),
    ("متى", "سؤال عن الوقت"),
    ("اليوم", "الزمن الحاضر"),
    ("غدا", "اليوم التالي"),
    ("جيد", "إيجابي"),
    ("سيء", "سلبي"),
    ("سعيد", "حالة إيجابية"),
    ("حزين", "حالة سلبية"),
    ("كبير", "حجم"),
    ("صغير", "حجم"),
    ("بيت", "مكان السكن"),
    ("عمل", "مكان أو فعل العمل"),
    ("مدرسة", "مكان التعليم"),
    ("عائلة", "الأقارب"),
    ("أحبك", "تعبير عاطفي"),
]


@contextmanager
def connection() -> Iterator[sqlite3.Connection]:
    path = db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init_db() -> None:
    with connection() as conn:
        conn.executescript(SCHEMA)
        existing = conn.execute("SELECT COUNT(*) AS n FROM signs").fetchone()["n"]
        if existing == 0:
            conn.executemany(
                "INSERT INTO signs (gloss, arabic, region, notes, validated) VALUES (?, ?, 'JO', ?, 0)",
                [(gloss, gloss, note) for gloss, note in SEED_SIGNS],
            )


def row_to_dict(row: sqlite3.Row) -> dict:
    return {key: row[key] for key in row.keys()}
