"""JISR API — local-first sign-language communication platform.

Run from the repository root:

    python -m uvicorn app.main:app --reload --app-dir backend

or simply:

    scripts\\run.ps1
"""

from __future__ import annotations

import os
import sys
from contextlib import asynccontextmanager
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
for extra in (ROOT / "ai", ROOT):
    if str(extra) not in sys.path:
        sys.path.insert(0, str(extra))


def _load_local_env() -> None:
    """Read an untracked repo-root .env for JISR_* options only.

    Keys are never bundled: this file is git-ignored and every value is optional.
    Real process environment variables always win (``setdefault``).
    """
    path = ROOT / ".env"
    if not path.is_file() or os.environ.get("JISR_SKIP_DOTENV"):
        return
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except OSError:
        return
    for raw in lines:
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        key = key.strip()
        if not key.startswith("JISR_"):
            continue
        os.environ.setdefault(key, value.strip().strip('"').strip("'"))


_load_local_env()

from fastapi import FastAPI  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402
from fastapi.responses import FileResponse, JSONResponse  # noqa: E402

from app import __version__  # noqa: E402
from app.db import init_db  # noqa: E402
from app.routers import compose as compose_router  # noqa: E402
from app.routers import evaluate as evaluate_router  # noqa: E402
from app.routers import recognize as recognize_router  # noqa: E402
from app.routers import rooms as rooms_router  # noqa: E402
from app.routers import signs as signs_router  # noqa: E402
from app.routers import system as system_router  # noqa: E402

WEB_DIST = ROOT / "apps" / "web" / "dist"


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="JISR API",
    version=__version__,
    description=(
        "Local-first sign-language communication platform. Recognition is a "
        "template-matching baseline over landmarks extracted on-device; it is "
        "not a pretrained sign-language model."
    ),
    lifespan=lifespan,
)

# Extra browser origins allowed to call this API, comma separated:
# JISR_WEB_ORIGINS=https://you.github.io,https://you.github.io/repo
_EXTRA_ORIGINS = [o.strip() for o in os.environ.get("JISR_WEB_ORIGINS", "").split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_EXTRA_ORIGINS,
    allow_origin_regex=r"http://(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?",
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(system_router.router)
app.include_router(signs_router.router)
app.include_router(recognize_router.router)
app.include_router(evaluate_router.router)
app.include_router(compose_router.router)
app.include_router(rooms_router.router)


if (WEB_DIST / "assets").is_dir():
    from fastapi.staticfiles import StaticFiles

    app.mount("/assets", StaticFiles(directory=WEB_DIST / "assets"), name="assets")


@app.get("/{full_path:path}", include_in_schema=False)
def serve_web(full_path: str):
    """Serve the built web app (SPA fallback) when it exists."""
    if full_path.startswith("api"):
        return JSONResponse({"detail": "Not Found"}, status_code=404)
    if not (WEB_DIST / "index.html").exists():
        return JSONResponse(
            {
                "detail": "web build not found",
                "hint": "cd apps/web && npm install && npm run build",
                "api_docs": "/docs",
            },
            status_code=503,
        )
    if full_path:
        candidate = (WEB_DIST / full_path).resolve()
        try:
            candidate.relative_to(WEB_DIST.resolve())
        except ValueError:
            return JSONResponse({"detail": "Not Found"}, status_code=404)
        if candidate.is_file():
            response = FileResponse(candidate)
            # Files under /assets carry a content hash, so they can be cached long.
            if full_path.startswith("assets/"):
                response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
            else:
                response.headers["Cache-Control"] = "no-cache"
            return response
    # The entry page must never be cached: a stale copy points at an asset that a
    # new build removed, and the browser then shows a blank page.
    response = FileResponse(WEB_DIST / "index.html")
    response.headers["Cache-Control"] = "no-store, must-revalidate"
    return response
