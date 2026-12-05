# Video engine: architecture map and recovery runbook

Written 2026-12-05 against commit `41ebcc3` (Track 2 of the Fable hardening pass).
Setup of the Green Bean runner itself lives in [GREENBEAN-RUNNER.md](GREENBEAN-RUNNER.md); this doc is the map and the "it's stuck, what now" guide.

Jump to: [2-minute runbook](#2-minute-runbook-stuck-job-or-quiet-runner) · [Architecture](#architecture-in-one-picture) · [Directories](#key-directories) · [Dead-code audit](#dead-code-audit-2026-12-05)

---

## Architecture in one picture

```
Zara API (zarastudio.hasansharif.ca)
   │  POST /runner/claim            (204 = nothing to do)
   ▼
Green Bean LaunchAgent  ca.hasansharif.zara-video-runner
   │  runner/launchd/run-daemon.sh  → sources ~/.config/zara/runner.env
   ▼
runner/daemon.mjs   (bin: zara-runner-daemon)
   │  RAM/swap guard → round-robin over ZARA_RUNNER_BUSINESS_IDS → poll every 15 s
   ▼
runner/cli.mjs  runOnce()   (bin: zara-runner, one job per call)
   │  job dir  <os.tmpdir()>/zara-runner/<job_id>
   │  heartbeat every 30 s → POST /runner/jobs/<id>/heartbeat
   │  download claim.media (sha256 checked) + pip_video_url clips
   │  validate storyboard + style profile against contracts/
   ▼
engine/bin/render-scene.mjs  renderStoryboard()      (same call `engine make` uses)
   ├─ cover.html → headless Chrome screenshot → ffmpeg → cover.jpg
   ├─ voice per scene: ElevenLabs │ Kokoro (engine/pipeline/voice.py) │ ffmpeg silence fallback
   ├─ avatar A-roll: engine/bin/avatar.mjs
   │     ├─ HeyGen pre-rendered master clip (claim.media scene_n=0, role="avatar")
   │     └─ fal.ai LatentSync lip-sync: engine/bin/lipsync-fal.mjs
   ├─ captions: word-pop PNGs, one Chrome CDP session (Page.captureScreenshot)
   ├─ optional cinematic SFX + music: engine/bin/cinematic-audio.mjs
   │     └─ engine/templates/cinematic-short/audio_elevenlabs.py
   ├─ ffmpeg: one MP4 segment per scene → join (xfade or concat) → mix + duck audio
   ├─ check frame 0 is not black
   └─ contact-sheet.jpg (2×2) + render-manifest.json
   ▼
runner/cli.mjs
   │  presigned PUT: video (mp4), cover (jpeg), contact sheet (jpeg)
   ▼
POST /runner/jobs/<id>/complete      (or /fail with a code + scrubbed message)
```

### The two entry points

| Command | What it does |
| --- | --- |
| `engine doctor [--out <file>]` | Probes ffmpeg, Chrome, Python, Kokoro, OpenCV and writes a capabilities file. |
| `engine catalog` | Prints the 21 styles from `contracts/theme-catalog.json`. |
| `engine make --storyboard <file.json> --out <dir> [--style <file.json>]` | Renders one video locally. No Zara API involved. |
| `zara-runner --server <url> --token <t> [--business <id>] [--key-mode local\|zara]` | Claims and renders exactly one job, then exits. |
| `zara-runner-daemon` | The long-running poller that Green Bean runs under launchd. |

### Job lifecycle (from `contracts/job-state.schema.json`)

`queued → claimed → voicing → rendering → uploading → done | failed | cancelled`

- Heartbeat interval: **30 s**. Lease: **300 s (5 min)**. Max attempts: **2**.
- If the runner dies or stops heartbeating, the server lease expires and the job goes back in the queue once. After the second failure it is marked failed.
- Heartbeat progress values the runner sends: claimed 5, voicing 20, rendering 45, uploading 80.

### Render steps inside `renderStoryboard`

1. Cover: `cover.html` → Chrome `--headless=new` screenshot → ffmpeg → `cover.jpg` (≤ 2 MiB, 4:5 safe zone).
2. Voice per scene (ElevenLabs, Kokoro with a 60 s timeout, or silence fallback); optional silence trim.
3. Avatar A-roll, if the storyboard asks for it.
4. Captions and optional ElevenLabs cinematic SFX/music (180 s timeout).
5. Caption PNGs rendered through one Chrome CDP session (`--remote-debugging-port=0`).
6. One MP4 segment per scene: avatar, video clip, Ken Burns B-roll, or faceless card.
7. Join to `video-raw.mp4`, mix music/SFX with ducking.
8. Verify frame 0 is not black, build `contact-sheet.jpg`, write `render-manifest.json`.

Work files go in `<outDir>/_work`. For runner jobs `<outDir>` is inside the job temp dir.

---

## Key directories

| Path | What lives there | Owner note |
| --- | --- | --- |
| `engine/bin/` | The live renderer: `engine.mjs`, `render-scene.mjs`, `avatar.mjs`, `lipsync-fal.mjs`, `cinematic-audio.mjs`, `capabilities.mjs`, `contract-check.mjs`. | This is the code paid jobs run. |
| `engine/library/` | Themes (14), fonts, SFX, UI kits, models. 68 MB, 2,254 files. The live renderer reads only `themes/<theme>/fonts/` from here. | See [REPO_BLOAT_INVENTORY_20261205.md](REPO_BLOAT_INVENTORY_20261205.md). |
| `engine/pipeline/` | Upstream ContentSkills toolbox (Python + Node). Only `voice.py` is on the live path. | Partly broken, see audit below. |
| `engine/templates/cinematic-short/` | Cinematic audio (`audio_elevenlabs.py`) and its tests. | `npm run test:cinematic` |
| `engine/skills/` | Agent skill for cinematic shorts plus its lint script. | Protected. |
| `runner/` | `cli.mjs` (one job), `daemon.mjs` (poller + RAM guard), `scrub.mjs` (secret lookup + log redaction), `launchd/`, `Dockerfile` (staged, not deployed). | |
| `contracts/` | JSON schemas for storyboard, style profile, runner API (v1.1), job state, harness; `theme-catalog.json`; `validate.mjs`; examples. | `npm run validate:contracts` |
| `presets/` | 7 brand presets + `lint-style.mjs`, `sync-catalog.mjs`, `teach-style.mjs`. | `npm run lint:styles`, `npm run test:presets` |
| `director/` | Shot-pack → storyboard converter, content harnesses, the video-director skill. | |
| `extras/herk/` | Third-party studio notes and licences (8 files, 0.09 MB). | Keep: licence material. |

### Presets and themes

Presets sit on top of themes. Today's mapping:

| Preset | Theme |
| --- | --- |
| `clean-modern`, `realtor-trust`, `aisa-tech`, `autoglass-bold` | `modern` |
| `minimal-light` | `minimal` |
| `comic-pop` | `comic` |
| `eda-cosmos` | `futuristic` |

The catalog also exposes all 14 themes directly as `theme:*` styles, so every theme folder is reachable from a job even though only 4 back a preset.

### Python touchpoints

| File | When it runs | Needs |
| --- | --- | --- |
| `engine/pipeline/voice.py` | Live, when the voice backend is Kokoro. | `kokoro_onnx`, `onnxruntime`, `soundfile`, `phonemizer`, `numpy`; model files in `CONTENTSKILLS_VOICE_MODELS` or `engine/.tools/voice-models`. |
| `engine/templates/cinematic-short/audio_elevenlabs.py` | Live, when cinematic SFX/music is on. | ElevenLabs key. |
| `engine/pipeline/*.py` (the other 16) and `engine/library/_shared/*.py` | Only from the upstream toolbox commands in `engine/package.json`. Not called by the runner. | OpenCV, moderngl, faster-whisper depending on the command. |

`engine doctor` reports which of these are usable. On this Mac today it reports `faceless: true`, `voice_kokoro: false`, `voice_draft_fallback: true`, `footage_effects: false`.

### Settings the runner reads

| Variable | Default | Meaning |
| --- | --- | --- |
| `ZARA_RUNNER_SERVER` | `https://zarastudio.hasansharif.ca` | Zara API base URL. |
| `ZARA_RUNNER_TOKEN` | none | Runner bearer token. |
| `ZARA_RUNNER_BUSINESS_IDS` | none | Comma-separated business IDs, polled round-robin. |
| `ZARA_RUNNER_KEY_MODE` | `local` | `local` = keys from this machine. `zara` = server proxy token. |
| `ZARA_RUNNER_INTERVAL_MS` | `15000` | Poll interval. |
| `ZARA_RUNNER_MIN_FREE_PCT` | `20` | RAM guard: pause claims below this free %. |
| `ZARA_RUNNER_MAX_SWAP_MB` | `4608` | RAM guard: pause claims above this swap use. |
| `ZARA_RUNNER_SKIP_VOICE_SYNC` | unset | `1` skips the 6-hourly ElevenLabs voice sync. |
| `ZARA_RUNNER_ID`, `ZARA_ENGINE_COMMIT` | `runner_<hash of hostname>` / git HEAD | Labels sent with heartbeats and `/complete`. |
| `ELEVENLABS_API_KEY`, `FAL_KEY` | none | Voice and lip-sync keys (local key mode). |
| `CHROME_PATH` | auto-detected | Headless Chrome binary. |

Secret lookup order (`runner/scrub.mjs`): environment variable first, then macOS Keychain (`security find-generic-password -s <service> -w`, 3 s timeout). Keychain service names: `zara-runner-token`, `elevenlabs-api`, `fal-api`.

**On Green Bean the real secret store is `~/.config/zara/runner.env` (chmod 600), not Keychain.** A headless LaunchAgent cannot unlock a locked Keychain, so the launch script sources that file. Keychain is only the fallback on a Mac someone is logged in to.

---

## 2-minute runbook: stuck job or quiet runner

Everything below runs **on Green Bean** (`ssh greenbean`, user `macbook`). Read-only steps first. Nothing here prints a secret value.

### Step 1: is the daemon alive? (15 s)

```sh
launchctl list | grep zara-video-runner
```

Three columns: PID, last exit code, label.

| You see | Meaning | Go to |
| --- | --- | --- |
| A number, `0`, the label | Running. | Step 2 |
| `-`, a non-zero number, the label | Crashed and waiting to restart (throttle is 10 s). | Step 2, read stderr |
| Nothing | Not loaded. | Step 6, "load" |

More detail if needed: `launchctl print gui/$(id -u)/ca.hasansharif.zara-video-runner | head -40`

### Step 2: what is it saying? (30 s)

```sh
tail -n 40 ~/Library/Logs/zara-video-runner/stdout.log
tail -n 40 ~/Library/Logs/zara-video-runner/stderr.log
```

| Log line | What it means | What to do |
| --- | --- | --- |
| `[zara-daemon] Polling <server> (round-robin N businesses: …)` | Healthy start. | Nothing. |
| `Completed job <id> (…s, … bytes, commit …)` | A job shipped. | Nothing. |
| `[zara-daemon] Pausing claim (RAM guard): free memory N% below floor 20%` | The Mac is short on memory. The runner is waiting on purpose. Logged once per pause. | Step 3 |
| `[zara-daemon] Pausing claim (RAM guard): swap used N MiB exceeds cap 4608 MiB` | Same, but swap is the trigger. | Step 3 |
| `[zara-daemon] RAM headroom restored (…); resuming claims.` | The pause ended on its own. | Nothing. |
| `Failed job <id>: <CODE> - <message>` | The job failed and the server was told. | See failure codes below. |
| `[zara-daemon] Error (#N, business <id>): …` | Claim or network error. It backs off, doubling up to 60 s. | If N keeps climbing: check token and internet (Step 5). |
| `[zara-daemon] Voice sync skipped: …` | The 6-hourly voice list sync failed. Rendering is not affected. | Ignore unless voices are missing in Zara. |
| Log has not moved for many minutes while a job is `rendering` | Likely a hung ffmpeg or Chrome. | Step 4 |

Failure codes worth knowing:

| Code | Usual cause |
| --- | --- |
| `KEY_MISSING` | A key is not in `runner.env` (Step 5). |
| `INVALID_STORYBOARD`, `INVALID_STYLE` | The job payload does not match `contracts/`. Fix on the Zara side. |
| `MEDIA_DOWNLOAD_FAILED`, `MEDIA_INTEGRITY`, `MEDIA_TOO_LARGE`, `MEDIA_INVALID`, `PIP_DOWNLOAD_FAILED` | An uploaded clip is missing, corrupt, or over the cap (2 GB media, 1 GB PiP clip). |
| `AVATAR_MEDIA_MISSING` | Avatar scene with no master clip attached. |
| `KEY_MODE_MISMATCH`, `INVALID_KEY_MODE`, `VOICE_OVERRIDE_FORBIDDEN` | Runner flags disagree with what the job allows. |
| `RENDER_FAILED` | Everything else. The message has the ffmpeg/Chrome error. Run Step 5's doctor. |

### Step 3: RAM guard pause (20 s)

```sh
memory_pressure -Q          # "System-wide memory free percentage: N%"
sysctl vm.swapusage         # "used = N M"
```

The runner resumes by itself when free memory is back above 20% **and** swap use is under 4,608 MiB. Swap usually only drops after the heavy app quits or the Mac restarts.

- Find what is eating memory: `top -l 1 -o mem -n 8`
- Close that app. Do not kill things you do not recognise.
- If it will not clear: restart the runner (Step 6). If still paused: reboot Green Bean. The LaunchAgent starts on login.
- Do not "fix" this by raising the caps in `runner.env` unless the Mac truly has room. The guard exists because renders crashed the machine.

### Step 4: stuck or "claimed forever" job (40 s)

How a job gets stuck:

- The render steps call ffmpeg and Chrome **synchronously with no timeout** (`runOrThrow` in `engine/bin/render-scene.mjs`). While one runs, Node cannot send heartbeats.
- A normal long step is fine: the next heartbeat goes out when it ends.
- A **hung** ffmpeg or Chrome blocks the daemon forever. launchd does not restart it because the process is still alive.
- Server side, the 5-minute lease expires and the job is re-queued (2 attempts max). So Zara may show the job as queued or failed while Green Bean is still frozen on it.

Check:

```sh
pgrep -fl ffmpeg
pgrep -fl "headless"                      # headless Chrome started by the engine
ps -o pid,etime,command -p "$(pgrep -f runner/daemon.mjs)"
ls -la "$(node -p "require('os').tmpdir()")/zara-runner/" 2>/dev/null
```

Reading it:

- An `ffmpeg` or headless Chrome with an elapsed time far longer than the video (many minutes for a 30–60 s short) = hung.
- A folder under `zara-runner/` whose job is not currently rendering = stale leftover.

Fix:

1. Restart the runner (Step 6). The frozen daemon cannot run its own clean-up, so it gets force-killed.
2. A force-kill leaves things behind. After the restart, check again for orphans and look before you kill:
   ```sh
   pgrep -fl ffmpeg; pgrep -fl "headless"
   kill <pid>            # only PIDs you confirmed belong to the old job
   ```
3. Remove stale job folders. Only do this when no job is rendering (log shows no claim since the restart):
   ```sh
   ls -la "$(node -p "require('os').tmpdir()")/zara-runner/"
   rm -rf "$(node -p "require('os').tmpdir()")/zara-runner/<job_id>"
   ```
4. The job itself needs nothing from you. The lease re-queues it, or after two failures it shows as failed in Zara and can be re-submitted there.

### Step 5: secrets, doctor, tests (30 s)

Secrets, presence only:

```sh
ls -l ~/.config/zara/runner.env                     # expect -rw------- (600)
grep -c '^ZARA_RUNNER_TOKEN=' ~/.config/zara/runner.env
grep -c '^ELEVENLABS_API_KEY=' ~/.config/zara/runner.env
grep -c '^ZARA_RUNNER_BUSINESS_IDS=' ~/.config/zara/runner.env
```

Each `grep -c` should print `1`. Never `cat` this file into a chat or a log.

Keychain fallback (interactive Macs only; note there is no `-w`, so the value is not printed):

```sh
security find-generic-password -s zara-runner-token >/dev/null 2>&1 && echo present || echo missing
security find-generic-password -s elevenlabs-api   >/dev/null 2>&1 && echo present || echo missing
security find-generic-password -s fal-api          >/dev/null 2>&1 && echo present || echo missing
```

Engine health:

```sh
cd ~/projects/zara-video-engine
npm run doctor -- --out /tmp/capabilities.json
```

- `faceless: true` is the minimum for rendering. If it is `false`, ffmpeg or Chrome is missing from the PATH the LaunchAgent uses (`/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin`).
- Use the `--out` form. Plain `npm run doctor` drops a `capabilities.json` in the repo folder, and that file is not git-ignored.

Full local check (about a minute, no paid API calls):

```sh
npm test
```

### Step 6: safe restart

Restart in place (kills and relaunches):

```sh
launchctl kickstart -k gui/$(id -u)/ca.hasansharif.zara-video-runner
```

If that errors, or the agent was not loaded:

```sh
launchctl unload ~/Library/LaunchAgents/ca.hasansharif.zara-video-runner.plist
launchctl load -w ~/Library/LaunchAgents/ca.hasansharif.zara-video-runner.plist
```

Then confirm:

```sh
launchctl list | grep zara-video-runner
tail -n 5 ~/Library/Logs/zara-video-runner/stdout.log     # expect "[zara-daemon] Polling …"
```

Safe to do at any time: a job in flight is lost locally but the server lease re-queues it. Not safe: deleting the plist, editing `runner.env` while guessing, or `rm -rf` on the whole temp folder while a job is rendering.

After a code update on Green Bean (`git pull`), restart the same way so the daemon picks up the new commit. The startup line prints `commit=<sha>`; check it matches.

---

## Dead-code audit (2026-12-05)

Scope: `engine/` and `runner/`, minus the files owned by Track 1 and Track 3 and the protected folders. Every candidate was searched for across `package.json`, `engine/`, `runner/`, `director/`, `presets/`, `docs/`, `contracts/` and `extras/`, including dynamic imports, `bin` entries and CLI calls. Symbols defined inside theme, UI-kit and vendor folders were not audited (references into them were still searched).

Honest headline: **the live path is clean.** Very little is dead at the symbol level. The real dead weight is structural (below) and in fonts (see the bloat inventory).

### Removed (proven unused)

| File | What | Proof |
| --- | --- | --- |
| `engine/library/_shared/lighting.py` | Private helper `_gobo_rects` | Zero references anywhere in the repo. |
| `engine/library/_shared/shader_transitions.py` | Constants `BACKDROP_FRAG`, `MESH_VERT_HEAD`, `MESH_FRAG` | Each assigned once and never read. Their building blocks stay. |
| `engine/pipeline/setup.mjs` | Unused `cpSync` import | Not used in the file. |
| `engine/pipeline/sketch.mjs` | Unused `describe` import | Not used in the file. |

Side effect: the upstream toolbox hashes the two Python files into its cache stamps, so its local caches rebuild once. The live runner path does not use those caches.

### Verified, kept on purpose

| Item | Why it stays |
| --- | --- |
| `import numpy as np` in `engine/pipeline/voice.py` | Unused, but the file is on the paid-job path and cannot be tested end to end without Kokoro models. Zero benefit, non-zero risk. |
| `renderBusy` (`pipeline/lock.mjs`), `saveShot` and `removeMark` (`pipeline/review-store.mjs`), `readSettingsSafe` and `settingsStamp` (`pipeline/settings.mjs`) | Their only caller is the upstream dashboard, which was never copied into this repo. Fate depends on the decision below. |
| Exports only used inside their own file (`uploadToFalStorage`, `darkCards`, `parsePieceId`, `swapsFor`, `approvalStatus`, `settingsProblems`, `readSettings`, `DEFAULTS_FILE`, `userFile`, `onCurrentTimeline`, `trimRounds`) | Used locally. Dropping the `export` keyword saves nothing. |
| `runner/Dockerfile` | Staged cloud image, clearly labelled "not deployed". Its health check passes `--json` to `engine doctor`, which ignores it (harmless). |
| `engine/style/profile.example.json` | Documented example. |
| Every script in `engine/pipeline/` | Each is referenced by `engine/package.json` or another pipeline file. |

### Open decision: the upstream toolbox is half broken

`engine/package.json` carries 25 upstream ContentSkills commands. **9 cannot run** because they need `engine/dashboard/serve.mjs`, which is not in this repo: `dashboard`, `link`, `combine`, `sketch`, `patch`, `qa`, `stills`, `make`, `frames`. The other 16 load fine. None of the 25 are used by the Zara runner.

Two clean options, both outside Track 2's ownership (Tracks 1 and 3 own files inside the toolbox):

1. **Retire it.** Delete the unused toolbox commands and their files in a dedicated pass. Smaller repo, less to confuse future readers. Recommended, since paid jobs never touch it.
2. **Vendor the dashboard.** Copy `dashboard/` from upstream so all 25 commands work. Only worth it if someone will use the upstream workflow.

### Flag for Track 1: no timeout on render sub-processes

`runOrThrow` in `engine/bin/render-scene.mjs` runs ffmpeg and Chrome with `spawnSync` and no `timeout`. A hung child freezes the daemon, stops heartbeats, and leaves temp folders and orphan processes behind (see Step 4). Suggested fix: pass a generous `timeout` (and `killSignal: 'SIGKILL'`) so a hang turns into a normal `RENDER_FAILED`. Not changed here because that file belongs to Track 1.

### Flag for Track 3: one runner test failed once in ten runs

During verification, `runner completes claim -> heartbeat -> uploads -> complete against mock server` failed once (`failed` instead of `completed`) and then passed nine times in a row with no code change. Cause not confirmed. Most likely suspect: the tests use a fixed job id (`vjob_test_001`), and every checkout on the same Mac shares one job folder, `<os.tmpdir()>/zara-runner/<job_id>`. Two test runs at the same moment (for example two tracks in parallel) can delete each other's folder. Worth a unique job id or temp root per test run. Not changed here because `runner/test/` belongs to Track 3.
