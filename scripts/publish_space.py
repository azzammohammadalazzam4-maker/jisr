"""Publish جِسر to a free Hugging Face Docker Space (https, WebSockets).

Usage:
    HF_TOKEN=hf_... python scripts/publish_space.py [space-name]

The Space runs one container: the FastAPI API and the built web app, on port
7860. Set HF_SPACE to reuse a name; it defaults to "jisr" under your account.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

SKIP = [
    "README.md",
    ".env",
    ".git/**",
    "node_modules/**",
    "apps/web/node_modules/**",
    "apps/web/dist/**",
    "apps/web/public/models/**",
    "apps/web/public/mediapipe/**",
    "backend/data/**",
    "**/__pycache__/**",
    "**/*.pyc",
    "**/*.db",
    "**/*.task",
]


def main() -> None:
    token = os.environ.get("HF_TOKEN", "").strip()
    if not token:
        sys.exit("ضع التوكن في المتغير HF_TOKEN أولاً.")

    try:
        from huggingface_hub import HfApi
    except ImportError:
        sys.exit("ثبّت الحزمة أولاً: pip install huggingface_hub")

    name = (sys.argv[1] if len(sys.argv) > 1 else os.environ.get("HF_SPACE", "jisr")).strip()
    api = HfApi(token=token)
    user = api.whoami()["name"]
    repo_id = f"{user}/{name}"

    api.create_repo(repo_id=repo_id, repo_type="space", space_sdk="docker", exist_ok=True)
    api.upload_file(
        path_or_fileobj=str(ROOT / "deploy" / "hf" / "README.md"),
        path_in_repo="README.md",
        repo_id=repo_id,
        repo_type="space",
    )
    api.upload_folder(
        folder_path=str(ROOT),
        repo_id=repo_id,
        repo_type="space",
        ignore_patterns=SKIP,
        commit_message="نشر جِسر: الخادم والواجهة في https",
    )
    print(f"تم: https://huggingface.co/spaces/{repo_id}")


if __name__ == "__main__":
    main()
