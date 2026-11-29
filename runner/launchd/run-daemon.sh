#!/bin/sh
set -eu
ENV_FILE="${HOME}/.config/zara/runner.env"
if [ -f "$ENV_FILE" ]; then
  set -a
  . "$ENV_FILE"
  set +a
fi
exec /opt/homebrew/bin/node "${HOME}/projects/zara-video-engine/runner/daemon.mjs" \
  --server "${ZARA_RUNNER_SERVER:-https://zarastudio.hasansharif.ca}" \
  --interval-ms "${ZARA_RUNNER_INTERVAL_MS:-15000}"
