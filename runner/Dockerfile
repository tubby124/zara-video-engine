# Zara Video Engine: Cloud Runner Container Image (STAGED ONLY, NOT DEPLOYED)
# Active production runner is Green Bean ($0 local launchd). This Dockerfile is
# staged for future Railway or Cloudflare Containers offload with key_mode=zara
# (provider keys stay inside Zara Worker and are never placed in this container).
# License: AGPL-3.0-only (build only from a pushed public zara-video-engine commit).

FROM node:22-bookworm-slim

ARG WITH_EFFECTS=0
ARG ZARA_ENGINE_COMMIT=unknown

ENV DEBIAN_FRONTEND=noninteractive \
    CHROME_PATH=/usr/bin/chromium \
    ZARA_RUNNER_KEY_MODE=zara \
    ZARA_ENGINE_COMMIT=${ZARA_ENGINE_COMMIT} \
    ZARA_RUNNER_MIN_FREE_PCT=20 \
    ZARA_RUNNER_MAX_SWAP_MB=4608 \
    VIRTUAL_ENV=/opt/venv \
    PATH="/opt/venv/bin:${PATH}"

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
      ca-certificates \
      chromium \
      curl \
      ffmpeg \
      fonts-dejavu-core \
      fonts-liberation \
      fonts-noto-color-emoji \
      python3 \
      python3-venv \
      tini \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json LICENSE NOTICE THIRD_PARTY_NOTICES.md ./
COPY contracts ./contracts
COPY presets ./presets
COPY director ./director
COPY engine ./engine
COPY runner ./runner

RUN python3 -m venv /opt/venv \
    && /opt/venv/bin/pip install --no-cache-dir --upgrade pip \
    && if [ -f engine/pipeline/requirements-voice.txt ]; then \
         /opt/venv/bin/pip install --no-cache-dir -r engine/pipeline/requirements-voice.txt; \
       fi \
    && if [ "$WITH_EFFECTS" = "1" ] && [ -f engine/pipeline/requirements-effects.txt ]; then \
         /opt/venv/bin/pip install --no-cache-dir -r engine/pipeline/requirements-effects.txt; \
       fi

RUN useradd --create-home --shell /bin/bash runner \
    && chown -R runner:runner /app

USER runner

HEALTHCHECK --interval=60s --timeout=10s --start-period=20s --retries=3 \
  CMD node engine/bin/engine.mjs doctor --json >/dev/null 2>&1 || exit 1

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "runner/daemon.mjs", "--server", "https://zarastudio.hasansharif.ca", "--key-mode", "zara"]
