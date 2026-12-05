# Zara Video Runner Contracts & Failure-Mode Runbook

This document describes the runner API lifecycle, media/PiP download security invariants, RAM-guard thresholds, Keychain/secret scrubbing rules, Python QA/signature crash contracts, and troubleshooting steps for `zara-video-engine`.

## 1. Runner API Lifecycle (`runner/cli.mjs`)

1. **Claim (`POST /runner/claim`)**: Sends `{ businessId?, key_mode, runner_id }`. `204` means idle; `200` returns `{ job_id, storyboard, style_profile, video_upload_url, cover_upload_url, contact_sheet_upload_url, key_mode, proxy_token?, media? }`.
2. **Contract Validation**: Validates `storyboard` (`validateStoryboardContract`) and `style_profile` (`validateStyleProfileContract`) before downloading media or spending TTS/render compute.
3. **Media & PiP Hydration**:
   - `downloadClaimMedia` fetches `claim.media[]`, verifies `sha256` integrity (`MEDIA_INTEGRITY`), and wires local paths via `applyDownloadedMediaToStoryboard`.
   - `downloadPipVideos` deduplicates and downloads `storyboard.pip_video_url`, `storyboard.character.pip_video_url`, and per-scene `scene.pip_video_url`, wiring `scene.pip_video` without clobbering existing local clips.
   - `assertAvatarMediaReady` fails fast with `AVATAR_MEDIA_MISSING` before voicing/rendering if an avatar job lacks its required A-roll source.
4. **Heartbeat (`POST /runner/jobs/:id/heartbeat`)**: Periodic 30s best-effort progress updates (`claimed`, `voicing`, `rendering`, `uploading`).
5. **Uploads (`PUT <upload_url>`)**: Uploads MP4 video, cover JPEG, and contact-sheet JPEG via `putFile`.
6. **Complete / Fail (`POST /runner/jobs/:id/complete` | `/fail`)**: Reports outputs or scrubbed error code/message (`<= 1000` chars). `finally` always clears the heartbeat timer, restores env vars, and removes `jobDir`.
7. **Voice Sync (`POST /runner/voices/sync`)**: In `local` mode, `runDaemonLoop` periodically syncs safe ElevenLabs voice metadata (`voice_id`, `name`, `category`, `preview_url`, `labels`) without leaking keys.

## 2. Media & PiP Download Security Invariants

Implemented in `runner/cli.mjs` (`validateRemoteUrl`, `fetchWithSafeRedirects`, `downloadClaimMedia`, `downloadPipVideos`, `putFile`):

- **SSRF Protection**: Rejects non-`http:`/`https:` schemes, URLs with embedded `username`/`password`, `localhost`/`*.localhost`/`*.local`/`metadata.google.internal`, IPv4 loopback (`127.0.0.0/8`), unspecified (`0.0.0.0/8`), RFC1918 (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), link-local/cloud metadata (`169.254.0.0/16`), CGNAT (`100.64.0.0/10`), and IPv6 loopback/link-local/ULA/IPv4-mapped (`::1`, `fe80::/10`, `fc00::/7`, `::ffff:...`).
  - Default is `allowPrivateHosts = false`. `runOnce` only permits the configured `serverUrl` origin when `serverUrl` itself is a local/loopback address (for local mock testing).
- **Manual Redirect Validation**: All media/PiP fetches use `redirect: 'manual'` and re-validate every `Location` hop (max 5 hops) through `validateRemoteUrl`.
- **Origin-Scoped Bearer Auth**: `Authorization: Bearer <token>` is attached ONLY when BOTH `urlObj.origin === serverOrigin` AND `/\/runner\/jobs\//.test(urlObj.pathname)` hold. Cross-origin redirects strip `Authorization`.
- **Path-Traversal Defense & Extension Allowlist**:
  - `scene.n` must be a non-negative safe integer (`> 0` for per-scene `pip_video_url`).
  - `asset_id` and `role` are sanitized to `[A-Za-z0-9_-]`.
  - `guessMediaExt` restricts URL-derived extensions to `.mp4`, `.mov`, `.webm`, `.mkv`, `.m4v`, `.png`, `.jpg`, `.jpeg`, `.webp`, `.wav`, `.mp3`, `.m4a`.
  - `assertInsideDir` verifies `resolve(localPath)` is strictly inside `resolve(mediaDir)`.
- **Timeouts, Size Caps & Partial Cleanup**:
  - Fetches enforce `AbortSignal.timeout(timeoutMs)` (default `60_000` ms for media, `30_000` ms for JSON control calls).
  - `Content-Length` is checked before buffering, and cumulative bytes are enforced against `maxTotalBytes` (2 GiB for claim media, 1 GiB for PiP).
  - If any download fails mid-batch, all files written during that batch are unlinked from `mediaDir`.

## 3. Daemon Polling & RAM-Guard (`runner/daemon.mjs`)

- **Thresholds**: `checkMemoryHeadroom` enforces `ZARA_RUNNER_MIN_FREE_PCT` (default `20%`) and `ZARA_RUNNER_MAX_SWAP_MB` (default `4608` MiB / 4.5 GiB).
- **Fail-Closed Probes**: If `memory_pressure`, `sysctl vm.swapusage` (macOS), or `/proc/meminfo` (Linux) throws, exits non-zero, returns unparseable output, or reports `MemTotal: 0`, `checkMemoryHeadroom` returns `{ ok: false, ... }` without `NaN` or crashes so the daemon pauses claims instead of OOMing.
- **Polling & Backoff**: `runDaemonLoop` polls `ZARA_RUNNER_BUSINESS_IDS` round-robin, drains consecutive `completed` jobs immediately, backs off exponentially up to `maxBackoffMs` (default `60_000` ms) on transient errors with `scrubSecrets`-redacted logs, and honors `AbortSignal` cleanly.

## 4. Keychain & Secret Scrubbing (`runner/scrub.mjs`)

- **Keychain Service Validation**: `isValidKeychainService` requires `/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/` before invoking macOS `security find-generic-password`, blocking flag injection (`-...`), spaces, and path separators.
- **Secret Redaction (`scrubSecrets`)**:
  - Replaces explicit `extraSecrets` (and their `encodeURIComponent` forms) longest-first.
  - Redacts URL userinfo (`scheme://user:pass@...`), sensitive query parameters (`token`, `access_token`, `api_key`, `x-amz-signature`, `x-goog-signature`, etc.), prefixed keys (`sk_`/`sk-`, `zk_`, `xi-`, `tok_`, `el_`, `fal_`), JWTs (`eyJ...`), `Bearer`/`Basic`/`Key <id>:<secret>` tokens, and auth headers.

## 5. Python QA & Signature Contracts (`qa.py`, `signature.py`, `signature_kit.py`)

- **`engine/pipeline/qa.py`**:
  - `probe()` handles missing/failing `ffprobe`, corrupt JSON, and `0/0` or missing `r_frame_rate` without raising.
  - All JSON/text file reads and writes use `with open(...)` context managers; corrupt `storyboard.json`, `sound-report.json`, or `heard.json` (including missing `'words'`) fail cleanly or return `None`.
  - `check_sync`, `check_heard`, `check_readability`, `caption_background`, `_still`, and `sheet` guard against `fps <= 0`, `w <= 0`/`h <= 0`, empty frames, and `ffmpeg` failures.
- **`engine/library/_shared/signature.py` & `signature_kit.py`**:
  - `rgb()` and `_secs()` tolerate `None`, malformed hex/tuples, non-numeric strings, `NaN`, `Inf`, and negative values.
  - `_glyphs()` and `_kglyphs()` handle empty strings, `ffmpeg` failures, and truncated stdout buffers.
  - `place()`, `put()`, `_crop()`, `_still()`, and `_media()` guard zero-sized/out-of-bounds arrays, `NaN` coordinates, missing files, and `..` path traversal.

## 6. Troubleshooting

| Symptom / Code | Likely Cause | Action |
| :--- | :--- | :--- |
| `MEDIA_URL_BLOCKED` / `PIP_URL_BLOCKED` | Media URL points to loopback/private/metadata IP, uses non-HTTP(S) scheme, embeds credentials, or redirects > 5 hops. | Fix URL on the server/storyboard; in local mock tests pass `allowPrivateHosts: true`. |
| `MEDIA_INTEGRITY` | Downloaded bytes do not match `claim.media[].sha256`. | Re-upload/re-sign asset on server and retry job. |
| `MEDIA_TOO_LARGE` | `Content-Length` or downloaded bytes exceed `maxTotalBytes`. | Reduce asset size or raise cap if intentional. |
| `KEY_MISSING` | Missing Keychain entry (`elevenlabs-api`, `fal-api`, `zara-runner-token`) or missing `proxy_token` in `zara` mode. | Verify Keychain (`security find-generic-password -s <name> -w`) or env vars. |
| `Pausing claim (RAM guard)` | Free RAM < 20%, swap > 4.5 GiB, or memory probe failed. | Check `memory_pressure -Q` / `sysctl vm.swapusage` (macOS) or `/proc/meminfo` (Linux). |
