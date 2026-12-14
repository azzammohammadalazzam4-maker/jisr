# جِسر API + built web app in one image (Render free, or a Hugging Face Docker Space).
FROM node:20-slim AS web
WORKDIR /src
RUN apt-get update && apt-get install -y --no-install-recommends python3 && rm -rf /var/lib/apt/lists/*
COPY apps/web/package*.json apps/web/
RUN cd apps/web && npm ci || npm install
COPY apps/web apps/web
COPY scripts scripts
# The .task files are git-ignored, so a fresh checkout downloads them here.
RUN python3 scripts/fetch_models.py
RUN cd apps/web && npm run build

FROM python:3.12-slim
WORKDIR /app
COPY backend/requirements.txt backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt
COPY backend backend
COPY ai ai
COPY --from=web /src/apps/web/dist apps/web/dist
ENV JISR_HOST=0.0.0.0
# 7860 is the port a Hugging Face Space routes to; hosts that set PORT win.
ENV PORT=7860
EXPOSE 7860
CMD ["sh", "-c", "python -m uvicorn app.main:app --app-dir backend --host 0.0.0.0 --port ${PORT:-7860}"]
