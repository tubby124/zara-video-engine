# Zara Video Engine: Contracts (v1.1)

Frozen W0 baseline on **2026-11-28**, extended additively to **v1.1** on **2026-12-04**. Both `zara-video-engine` and `ai-survival-academy` code strictly to these schemas. All v1.0 storyboards remain valid under v1.1.

## Files
- `platform-cover-capabilities.json`: Exhaustive cover capability matrix across all 9 platforms (`instagram`, `facebook`, `youtube`, `linkedin`, `pinterest`, `tiktok`, `x`, `threads`, `bluesky`).
  - `custom_image` (`instagram`, `facebook`, `youtube`, `linkedin`, `pinterest`): requires a separate `<= 2 MiB` JPEG cover (`cover_upload_id` -> `thumbnailMediaId`), blocking approval/scheduling if missing.
  - `timestamp_ms` (`tiktok`): requires `cover_timestamp_ms` pointing at a clean hero/title frame.
  - `frame0_clean` (`x`, `threads`, `bluesky`): requires `frame0_clean: true` (no black fade-in on Frame 0).
- `storyboard.schema.json` (v1.1): Storyboard contract with mandatory `cover` block, `target_platforms`, `caption_rules` banning `"shared for fun"`, `"AI-written lines"`, and `"Claude Opus 5.5"`, plus additive v1.1 fields:
  - `mode`: `faceless | footage | story | avatar`
  - `voice`: optional `voice_name`, `model_id` (`eleven_v3 | eleven_multilingual_v2 | eleven_flash_v2_5`), and `settings` (`stability`, `similarity_boost`, `style`, `speed`)
  - `media_approved_hash`: optional G1b still-image approval hash (`sha256:...`) required before paid motion/avatar generation
  - `audio`: optional `{ sfx[], music }` for ElevenLabs cinematic sound effects and `music_v1` scores
  - `character`: optional `{ name, provider, ref_asset_ids, heygen_avatar_id, likeness_confirmed }` for avatar mode
  - `scenes[].media`: optional `{ kind, layout (full|pip|split_top|split_bottom), asset_id, secondary_asset_id, footage_in_ms, footage_out_ms, gen }`
- `style-profile.schema.json`: Visual theme, colors, fonts, captions, grade, safe zones, and `cover_style`.
- `job-state.schema.json`: State machine (`queued -> claimed -> voicing -> rendering -> uploading -> done | failed | cancelled`), 30s heartbeat, 5m lease, max 2 attempts, idempotency key `storyboard_id:version`.
- `runner-api.schema.json` (v1.1): Runner API (`claim`, `heartbeat`, `complete`, `fail`, plus `voice_sync_request`). `claim` optionally includes `key_mode` (`local|zara`), `proxy_token`, and `media[]` signed downloads. `complete` requires `asset_upload_id`, `cover_upload_id`, `cover_timestamp_ms`, `frame0_clean: true`, `contact_sheet_upload_id`, `duration_s`, `bytes`, and optionally reports `engine_commit`, `runner_id`, `voice_backend`, `voice_model_used`.

## D1 Migration Lock (Zara Studio Session 2)
- Today's live Inbox deploy used `0050_inbox_done.sql`.
- Zara Video Engine Session 2 owns **`0051_video_engine.sql`** (`video_storyboards`, `video_scenes`, `video_jobs`, `video_styles`).

## Validate
```sh
node contracts/validate.mjs
```
