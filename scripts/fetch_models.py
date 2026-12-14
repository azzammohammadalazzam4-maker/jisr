"""Download the MediaPipe .task bundles JISR needs and validate them.

Some networks/proxies prepend junk bytes to binary responses, which makes
MediaPipe fail with "Unable to open zip archive". This script locates the ZIP
signature, strips any prefix, verifies the archive, and writes it to both
public/ and dist/ so the running app picks it up immediately.

    python scripts/fetch_models.py
"""

from __future__ import annotations

import io
import pathlib
import shutil
import sys
import urllib.request
import zipfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "apps" / "web" / "public" / "models"
DIST = ROOT / "apps" / "web" / "dist" / "models"

MODELS = {
    "hand_landmarker.task": (
        "https://storage.googleapis.com/mediapipe-models/hand_landmarker/"
        "hand_landmarker/float16/1/hand_landmarker.task"
    ),
    "pose_landmarker_lite.task": (
        "https://storage.googleapis.com/mediapipe-models/pose_landmarker/"
        "pose_landmarker_lite/float16/1/pose_landmarker_lite.task"
    ),
    "face_landmarker.task": (
        "https://storage.googleapis.com/mediapipe-models/face_landmarker/"
        "face_landmarker/float16/1/face_landmarker.task"
    ),
}

SIGNATURE = b"PK\x03\x04"


def fetch(url: str, timeout: float = 180.0) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": "jisr-fetch/1.0"})
    with urllib.request.urlopen(request, timeout=timeout) as response:  # noqa: S310
        return response.read()


def normalise(raw: bytes) -> bytes:
    start = raw.find(SIGNATURE)
    if start < 0:
        raise ValueError("response does not contain a ZIP signature")
    return raw[start:]


def rebuild(payload: bytes) -> bytes:
    """Rewrite the bundle as a clean STORED zip.

    MediaPipe's bundled zip reader is strict and rejects archives whose offsets
    were shifted by a network/proxy prefix, even when generic ZIP tools accept
    them. Rebuilding removes that ambiguity.
    """
    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
        entries = [(info.filename, archive.read(info)) for info in archive.infolist()]
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_STORED, allowZip64=False) as out:
        for name, data in entries:
            out.writestr(zipfile.ZipInfo(name, date_time=(2024, 1, 1, 0, 0, 0)), data)
    return buffer.getvalue()


def main() -> int:
    PUBLIC.mkdir(parents=True, exist_ok=True)
    DIST.mkdir(parents=True, exist_ok=True)
    for name, url in MODELS.items():
        target = PUBLIC / name
        print(f"-> {name}")
        if target.exists():
            try:
                data = rebuild(target.read_bytes())
                target.write_bytes(data)
                shutil.copy2(target, DIST / name)
                print(f"  normalised existing file ({len(data)} bytes)")
                continue
            except Exception:  # noqa: BLE001
                print("  existing file unusable, re-downloading")
        try:
            data = rebuild(normalise(fetch(url)))
            with zipfile.ZipFile(io.BytesIO(data)) as archive:
                bad = archive.testzip()
                if bad:
                    raise ValueError(f"corrupt entry: {bad}")
                entries = len(archive.namelist())
        except Exception as error:  # noqa: BLE001
            print(f"  FAILED: {error}")
            return 1
        target.write_bytes(data)
        shutil.copy2(target, DIST / name)
        print(f"  saved {len(data)} bytes, {entries} entries")
    print("done")
    return 0


if __name__ == "__main__":
    sys.exit(main())
