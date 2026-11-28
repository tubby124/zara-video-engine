# SHOTPACK handoff contract (Pipeline v2)

Adopted Nov 25, 2026 (America/Regina). Source of truth: [pipeline-v2.md](pipeline-v2.md) and [VIDEO-PROCESS-STANDARD.md](VIDEO-PROCESS-STANDARD.md) (rules 12–19).

`SHOTPACK` is the **only production output** from the Video Director plugin to Video Desk. Video Director designs the story, stills, prompts, guards, and retake ladder, runs [shotpack_lint.py](../scripts/shotpack_lint.py) before handoff, and delivers one versioned folder per part. Video Desk re-runs the lint on receipt, bounces any `FAIL` back to the plugin with exact failing lines, and never rewrites story, VO, or prompts.

---

## 1. Folder layout

Deliver one versioned folder per part on Drive:

```text
SHOTPACK_<SERIES>_P<n>_v<k>/
  shotpack.json          # Canonical machine-readable manifest (shotpack.yaml accepted if PyYAML is installed)
  start-frames/          # Standalone 9:16 PNGs (1080x1920 preferred; >=941x1672), one per shot
    01.png
    02.png
    ...
  end-states/            # Required end-state PNGs for mouth-close and teeth-count shots
    04-end.png
    05-end.png
  animatic.mp4           # 25s rough animatic of start frames with temp VO and the text cards (for G1 approval)
  README.md              # Short human-readable summary: logline, rule card, credit cap, pilot order, continuity notes
```

- **Canonical format:** `shotpack.json` (zero external dependencies; stdlib Python parses it everywhere). `shotpack.yaml` is also accepted by `shotpack_lint.py` when PyYAML is available in the host environment.
- **No approvals inside prompts:** Approval records and `HOLD` states live **only** in the `approvals` object of `shotpack.json` (and in `README.md` if needed for humans). **Never** place approval text, `HOLD`, `draft only`, `needs Hasan`, `Hasan's go`, or `do not render` inside any `prompt`, `retakes.R1`, `retakes.R2`, or prompt-file header. Putting approval/HOLD text in prompt headers blocked a KARMA Part 3 run.

---

## 2. Two Hasan approvals (Gates G1 and G5)

| Gate | Approval object key | What Hasan approves |
|---|---|---|
| **G1 (Stop 1)** | `approvals.story_animatic_cap` | Story + `animatic.mp4` (with temp VO and text cards) + `credit.cap` together in one stop |
| **G5 (Stop 2)** | `approvals.final_cut` | Finished cut (master + play + muted pass + score card) |

Pilots (1–2 highest-risk shots) and retakes within the 4-generations-per-still cap proceed without stopping Hasan, provided pilots score ≥8/10. Escalate between Stop 1 and Stop 2 only if a shot hits 4 generations and the edit cannot save it, spend would exceed `credit.cap` by >20%, or story/VO/text must change.

---

## 3. Full `shotpack.json` schema

```json
{
  "series": "KARMA",
  "part": 4,
  "version": 1,
  "standard": "golden-2026-11-25 / pipeline-v2",
  "approvals": {
    "story_animatic_cap": {
      "by": "Hasan",
      "at": "2026-11-26 10:00 America/Regina",
      "ref": "t90u"
    },
    "final_cut": null
  },
  "credit": {
    "rate_720p": 3,
    "rate_360p": 1,
    "outputs_per_gen": 2,
    "estimate": 180,
    "cap": 250,
    "pilots": ["KARMA_P4_S04", "KARMA_P4_S05"]
  },
  "story": {
    "logline": "One-sentence premise of the part.",
    "rule_card": {
      "text": "Every word he speaks costs someone else.",
      "in": 0.25,
      "out": 2.5
    },
    "new_ideas": 1,
    "first_time_viewer_test": "After 3s, muted, a stranger can say: ...",
    "vo": [
      { "id": "K1", "speaker": "KARMA", "text": "...", "in": 0.6 }
    ],
    "words_total": 26,
    "runtime": 25.0
  },
  "text_track": [
    {
      "id": "T0",
      "text": "Every word he speaks costs someone else.",
      "in": 0.25,
      "out": 2.5,
      "shot": "KARMA_P4_S01",
      "band": "top"
    }
  ],
  "sound": {
    "music_mixkit_id": 614,
    "signature_sfx": [2182, 677],
    "ambience": [1253],
    "voice_engine": "Kokoro am_onyx (one engine for all voices)"
  },
  "continuity": {
    "characters": [
      {
        "name": "KARMA",
        "lock": "stone colossus, rear of head only, gold-cracked stone skin",
        "never": ["face", "profile", "head-turn"]
      }
    ],
    "props": [
      {
        "name": "tooth",
        "count": 1,
        "shape": "short pale chipped incisor",
        "never": ["lengthen", "fang", "split", "new teeth"]
      }
    ]
  },
  "shots": [
    {
      "id": "KARMA_P4_S01",
      "slot": [0.0, 4.5],
      "source_len": 5,
      "start_frame": { "file": "start-frames/01.png", "sha256": "<64-hex>" },
      "end_state": null,
      "risk": ["back-of-head", "relief", "text-band"],
      "camera_move": "slow crane up",
      "body_action": "raises his cupped right hand in one strong lift toward the tower",
      "prompt": "... Silent, no speech, no audio.",
      "guards": [
        "Rear of the head only; he never turns.",
        "Relief figures stay carved into the stone; never rises out.",
        "Top 10-20% sky kept clear for text band."
      ],
      "pass": [
        "crane up reads at phone width",
        "head never turns",
        "exactly five digits on right hand"
      ],
      "retakes": {
        "R1": "... Silent, no speech, no audio.",
        "R2": "... Silent, no speech, no audio."
      },
      "edit_fallback": "trim to 0.3-4.8s; punch-in 1.00->1.10 if motion is soft",
      "draft_360p": false
    }
  ]
}
```

### Field reference

#### Top-level
| Field | Type | Rules |
|---|---|---|
| `series` | string | Series identifier (e.g. `KARMA`). |
| `part` | integer | Episode/part number. |
| `version` | integer | Pack revision (`1`, `2`, ...). Increment on bounce/revision; never overwrite prior versions. |
| `standard` | string | Standard identifier, e.g. `golden-2026-11-25 / pipeline-v2`. |

#### `approvals`
| Field | Type | Rules |
|---|---|---|
| `story_animatic_cap` | object \| null | `{by, at, ref}`. Required before production handoff (`shotpack_lint.py` fails without it unless `--allow-unapproved` is passed for a G1 draft). |
| `final_cut` | object \| null | `{by, at, ref}`. `null` until Gate 5 lock. |

#### `credit`
| Field | Type | Rules |
|---|---|---|
| `rate_720p` | number | Credits per second per output at 720p. Default `3`. |
| `rate_360p` | number | Credits per second per output at 360p. Default `1` (verify actual price on Flow's settings line at first use). |
| `outputs_per_gen` | integer | Optional; defaults to `2` (Flow generates 2 outputs per submit). |
| `estimate` | number | Must equal `Σ(source_len × rate × outputs)` across all shots (using `rate_360p` if `draft_360p: true`, else `rate_720p`). |
| `cap` | number | Maximum credit budget for the part. Default `250` per 25s part. `estimate` must be `<= cap`. |
| `pilots` | string[] | Optional list of 1–2 highest-risk shot IDs Video Desk runs first (mouth/teeth shots first). |

#### `story`
| Field | Type | Rules |
|---|---|---|
| `logline` | string | Plain-language premise of the part. |
| `rule_card` | object \| null | `{text, in, out}`. `text` must be **≤8 words**, `in` must be **≤2.5s** (`0.25–2.5s` recommended), `out > in`. Required unless `rule_vo` is provided. |
| `rule_vo` | object \| null | `{text, in}`. Allowed alternative to `rule_card`: spoken rule line starting at **`in <= 3.0s`**. |
| `new_ideas` | integer | Max **1** new idea or world mechanism per part. |
| `first_time_viewer_test` | string | Required muted rule test: `"After 3s, muted, a stranger can say: ____."` |
| `vo` | array | Ordered list of `{id, speaker, text, in}`. Max **2** distinct speakers. One voice engine; lead voice speaks commands (cut from a full sentence when risky, with designed-hit alternate). |
| `words_total` | integer | Total VO words. Target **25–30 words** for a 25s part (`FAIL` outside 25–30 when `runtime` is `25±1s`; `WARN` outside scaled range otherwise). |
| `runtime` | number | Target finished runtime in seconds (e.g. `25.0`). |

#### `text_track`
Ordered list of edit-only on-screen text beats: `{id, text, in, out, shot, band}`. Default band is `top` (Cinzel, ivory/gold, 0.35s fades, x 8–83%, y 10–20%, clear of faces, mouths, key prop, bottom 20%, and right-edge UI). Never bake text cards into Flow motion prompts.

#### `sound`
Mixkit-licensed audio plan for the part: `{music_mixkit_id, signature_sfx[], ambience[], voice_engine}`. Every part gets its own music cue and signature sound; Video Desk strips Flow audio (`-an`).

#### `continuity`
- `characters[]`: `{name, lock, never[]}` — locked face, hair, wardrobe, and forbidden changes carried into every shot.
- `props[]`: `{name, count, shape, never[]}` — exact counts and rigid-part anti-morph locks.

#### `shots[]`
For a 25s part (`runtime` `25±1s`), there must be **exactly 6 shots**.

| Field | Type | Rules |
|---|---|---|
| `id` | string | Unique shot ID (e.g. `KARMA_P4_S01`). |
| `slot` | `[number, number]` | `[in, out]` timeline seconds. Target slot length **4–5s** (`2.5–4.0s` allowed with a `WARN` for trims; `<2.5s` or `>5.0s` is `FAIL`). |
| `source_len` | integer | Must be `4`, `5`, or `8`, and `>= (slot[1] - slot[0])` (ideally `slot + >=0.5s` trim handle). |
| `start_frame` | object | `{file, sha256}`. Relative path under `start-frames/` and 64-hex SHA-256 checksum. |
| `end_state` | object \| null | `{file, sha256?}`. **Required** (non-empty `file` under `end-states/`) for every `mouth-close` and `teeth-count` shot. |
| `risk` | string[] | Controlled tags from [risk-tags.md](risk-tags.md). Unknown tags fail lint. |
| `camera_move` | string | One named camera move (`push in`, `pull back`, `orbit`, `arc`, `crane`, `tilt`, `pan`, `rack focus`, `dolly`, `truck`, `pedestal`, `punch-in`, `zoom`). |
| `body_action` | string | One clear body action readable at phone width. |
| `prompt` | string | Paste-ready Flow motion prompt in the golden template. Must contain a recognized camera move, zero banned soft verbs, at most one moment (no `>=2` sequencing chains), all required risk-tag guard phrases, zero approval/HOLD text, and end with `Silent, no speech, no audio.` |
| `guards` | string[] | Short list (≤5 targeted guards) matching the shot's `risk` tags. |
| `pass` | string[] | Concrete visual acceptance criteria for Video Desk QC. |
| `retakes` | object | `{R1, R2}`. **Required** for every motion-risk shot (`mouth-open`, `mouth-speak`, `mouth-close`, `teeth-count`, `multi-face`, `back-of-head`, `relief`, `end-push`). Both `R1` and `R2` are paste-ready Flow prompts checked by the exact same prompt and guard rules as `prompt`. |
| `edit_fallback` | string | Concrete post-production save (trim window, cut to `end_state` still, de-ghost, punch-in, frozen plate, or edit-only digits). |
| `draft_360p` | boolean | Default `false`. Allowed for a **new** risk pattern before 720p. Counts toward the 4-generations-per-still cap; Video Desk must verify the 360p price and availability on Flow's settings line on first use. |

See [examples/shotpack-example.json](examples/shotpack-example.json) for a complete passing 25s example.

---

## 4. Video Desk return contract — `RETURN_<SERIES>_P<n>.md`

After running pilots, batch, retakes, QC, and assembly, Video Desk deposits `RETURN_<SERIES>_P<n>.md` in the **same Drive folder** as the `SHOTPACK`. The plugin reads this file (plus `VIDEO-LESSONS`) before designing the next part.

Required sections in `RETURN_<SERIES>_P<n>.md`:

1. **Header & receipt:** Series, part, `SHOTPACK` folder/version opened, lint verdict (`PASS`), date/timezone (`America/Regina`), Drive links to master, play, muted pass, VO stem, and contact sheets.
2. **Per-shot take ledger (table):**
   - Shot ID, risk tags, `360p` draft used (`yes/no` + verified price on first use), generations used (`<= 4` per still), ladder step that won (`T`, `R1`, `R2`, `edit`), selected take filename, clean window & used trim window, 1:1 mouth/teeth crop notes where tagged.
3. **Credit ledger:** Flow balance before and after, quoted estimate vs actual credits spent vs `credit.cap`, any variance explained.
4. **Edit fixes & audio:** End-state still cuts, de-ghost passes, punch-ins, text-card band verification, Mixkit IDs used, voice engine + Whisper stem/mix check, loudness (`LUFS` / `dBTP`).
5. **QC score card (vs KARMA Part 2 v5 FINAL):**
   - Energy/motion (`/10`), Voice (`/10`), Story clarity (`/10`), Visual consistency (`/10`), Overall mean (`>= 8/10`).
   - **First-time-viewer muted rule test:** copy the pack's `first_time_viewer_test` sentence and record `PASS` or `FAIL` (if `FAIL`, Story clarity is capped at `<= 7`).
6. **Failure notes for the plugin library:** Exact failure mode, shot/take, which guard held or failed, and any new guard wording or composition lesson to fold into `VIDEO-LESSONS` and [risk-tags.md](risk-tags.md) before the next `SHOTPACK`.
