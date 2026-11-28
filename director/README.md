# Video Director

A private, reusable plugin for developing videos shot by shot: story and timed shot list, individually reviewed stills, motion prompts, and a Drive/Vault/editor handoff when the host supports it.

## Start here

- `skills/video-director/SKILL.md` is the workflow entry point; `skills/video-director/references/` contains the current reference pack.
- `plugin.json` and `.codex-plugin/plugin.json` are the two plugin manifests. Keep their versions consistent.
- `docs/CURRENT-STATE.md` records the starting release, links and verification boundaries.
- `docs/RELEASING.md` describes the manual Plugin Creator release process.

Read docs/CURRENT-STATE.md for the release represented by this checkout. The repository and plugin release are separate: a Git push does not change the installed plugin, and a Plugin Creator update does not automatically update this repository.

The reference pack includes personal sample images and historical production material. Keep this repository private; review and remove or replace personal material before any broader distribution. Never commit user headshots, generated client assets, credentials, tokens, or private client data. No actual video generation service or storage integration is embedded: the skill uses capabilities available in its host.
