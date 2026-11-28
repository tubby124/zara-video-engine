# Zara Video Engine — Frozen W0 Contracts

Frozen on **2026-11-28**. Both parallel sessions (`zara-video-engine` and `ai-survival-academy` worktree) code strictly to these schemas. If any contract must change, stop and document it in `CONTRACT-CHANGE.md`.

## Files
- `platform-cover-capabilities.json` — Exhaustive cover capability matrix across all 9 platforms (`instagram`, `facebook`, `youtube`, `linkedin`, `pinterest`, `tiktok`, `x`, `threads`, `bluesky`).
  - `custom_image` (`instagram`, `facebook`, `youtube`, `linkedin`, `pinterest`): requires a separate `<= 2 MiB` JPEG cover (`cover_upload_id` → `thumbnailMediaId`), blocking approval/scheduling if missing.
  - `timestamp_ms` (`tiktok`): requires `cover_timestamp_ms` pointing at a clean hero/title frame.
  - `frame0_clean` (`x`, `threads`, `bluesky`): requires `frame0_clean: true` (no black fade-in on Frame 0).
- `storyboard.schema.json` — Storyboard contract with mandatory `cover` block, `target_platforms`, and `caption_rules` banning `"shared for fun"`, `"AI-written lines"`, and `"Claude Opus 5.5"`.
- `style-profile.schema.json` — Visual theme, colors, fonts, captions, grade, safe zones, and `cover_style`.
- `job-state.schema.json` — State machine (`queued → claimed → voicing → rendering → uploading → done | failed | cancelled`), 30s heartbeat, 5m lease, max 2 attempts, idempotency key `storyboard_id:version`.
- `runner-api.schema.json` — Runner API (`claim`, `heartbeat`, `complete`, `fail`). `complete` requires `asset_upload_id`, `cover_upload_id`, `cover_timestamp_ms`, `frame0_clean: true`, and `contact_sheet_upload_id`.

## D1 Migration Lock (Zara Studio Session 2)
- Today's live Inbox deploy used `0050_inbox_done.sql`.
- Zara Video Engine Session 2 owns **`0051_video_engine.sql`** (`video_storyboards`, `video_scenes`, `video_jobs`, `video_styles`).

## Validate
```sh
node contracts/validate.mjs
```
