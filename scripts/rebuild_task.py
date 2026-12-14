"""Rebuild a MediaPipe .task bundle as a clean ZIP.

Some networks/proxies alter binary downloads (a leading prefix, or offsets that
only some ZIP readers tolerate). MediaPipe's bundled zip reader is strict, so we
extract the model entries and rewrite an unambiguous STORED archive.

    python scripts/rebuild_task.py <in.task> [out.task]
"""

from __future__ import annotations

import io
import sys
import zipfile
from pathlib import Path

SIGNATURE = b"PK\x03\x04"


def rebuild(source: Path, target: Path | None = None) -> Path:
    target = target or source
    raw = source.read_bytes()
    start = raw.find(SIGNATURE)
    if start < 0:
        raise ValueError(f"{source.name}: no ZIP signature found")
    payload = raw[start:]

    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
        entries = [(info.filename, archive.read(info)) for info in archive.infolist()]

    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_STORED, allowZip64=False) as out:
        for name, data in entries:
            out.writestr(zipfile.ZipInfo(name, date_time=(2024, 1, 1, 0, 0, 0)), data)

    target.write_bytes(buffer.getvalue())
    with zipfile.ZipFile(target) as check:
        if check.testzip() is not None or not check.namelist():
            raise ValueError(f"{target.name}: rebuild failed validation")
    print(f"rebuilt {target.name}: {len(entries)} entries, {target.stat().st_size} bytes")
    return target


if __name__ == "__main__":
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    src = Path(sys.argv[1])
    dst = Path(sys.argv[2]) if len(sys.argv) > 2 else None
    rebuild(src, dst)
