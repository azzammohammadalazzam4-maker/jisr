"""Print a real evaluation report from the local JISR database.

    python scripts/evaluate.py [max_distance]

Every number comes from templates stored on this machine. If you have fewer than
two templates the script says so instead of inventing a result.
"""

from __future__ import annotations

import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "ai"))
sys.path.insert(0, str(ROOT / "backend"))

try:
    sys.stdout.reconfigure(encoding="utf-8")
except AttributeError:
    pass

from app.db import db_path, init_db  # noqa: E402
from app.store import load_templates  # noqa: E402
from jisr_ai.evaluate import calibrate_threshold, leave_one_out  # noqa: E402


def main() -> int:
    threshold = float(sys.argv[1]) if len(sys.argv) > 1 else 0.30
    init_db()
    templates = load_templates()
    print(f"database      : {db_path()}")
    print(f"templates     : {len(templates)}")
    print(f"signs         : {len(set(t.gloss for t in templates))}")
    print(f"max_distance  : {threshold}")
    print("")

    report = leave_one_out(templates, max_distance=threshold)
    print(json.dumps(report, ensure_ascii=False, indent=2))

    if report.get("ok"):
        print("\nthreshold sweep:")
        sweep = calibrate_threshold(templates)
        for row in sweep.get("grid", []):
            print(f"  {row['max_distance']:.2f} -> {row['accuracy'] * 100:.1f}%")
        if sweep.get("ok"):
            print(f"  best: {sweep['best']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
