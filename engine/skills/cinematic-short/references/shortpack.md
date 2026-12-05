# `short.json` — the cinematic-short plan

One file per short, kept next to its stills (for example `projects/_specs/<name>.short.json`, or in the series Drive
`05 Docs/`). The writer fills it; the lint checks it; Video Desk works from it. A full passing example:
`skills/cinematic-short/examples/short.example.json` (LANTERN-shaped; illustrative, not the real LANTERN file).

```sh
python3 skills/cinematic-short/scripts/shortpack_lint.py short.json                 # plan stage
python3 skills/cinematic-short/scripts/shortpack_lint.py short.json --stage shots   # before any Flow submit
python3 skills/cinematic-short/scripts/shortpack_lint.py short.json --stage edit    # before voices / render
python3 skills/cinematic-short/scripts/shortpack_lint.py short.json --stage publish # before any caption leaves
python3 -m unittest skills/cinematic-short/scripts/test_shortpack_lint.py
```

| Key | What | Lint |
|---|---|---|
| `series`, `part`, `version`, `topic` | identity; bump `version` on a rewrite, never overwrite | — |
| `engine_profile` | `"fire"` (Fire Short Engine) or left out (legacy) | unknown values FAIL; `fire` turns the WARNs marked below into FAILs |
| `pitches[3]` | `{id, premise, hook_2s, beats[], why_not_stop, formula{hero, stoic_idea, key_image}}` | exactly 3; every beat has "because"; hook and why_not_stop required; an everyday human `hero` with no mythic qualifier WARNs (fire: FAIL) |
| `review` | `{writer, reviewer, verdicts{id: pass/fail}, notes, paper_cut_12yo?}` | reviewer ≠ writer |
| `review.paper_cut_12yo` | Gate A: `{reviewer, one_sentence_retell, metaphor_leap: false, verdict: "pass"}` | checked whenever present; required from `--stage shots` under fire; reviewer ≠ writer, `metaphor_leap` must be `false` |
| `picked` | the pitch id Hasan picked | must exist and have a reviewer pass |
| `storyboard` | `{runtime, frames[{id, action, line, muted_read, no_lipsync}], silent_stretch, rule_card?}` | 24-60s (WARN over 45s; sweet spot 25-35s); 6-10 frames; lines <= 8 words; words <= 1.2/s; `rule_card` <= 7 words, required under fire |
| `audio_plan` | `voices` maps speaker names to voice settings. `sfx` lists timed cues and `music` describes the score. | warns when spoken lines have no plan |
| `continuity` | `characters[{name, lock, never[]}]`, `props[{name, material, never[]}]`, `damage_ref` | props should have `material` |
| `shots[]` | see below | |
| `hardest_shot` | id of the hook / gag shot | must exist |
| `generation_order` | shot ids in submit order | starts with `hardest_shot` |
| `approvals` | `storyboard`, `script`, `cut`, `caption`: each `null` or `{by, at, ref}` | required by stage |
| `caption` | the exact approved caption text | required once the caption is approved |

Shot fields: `id`, `start_still`, `end_still` (required when `key_moment`), `key_moment`, `props[]`,
`props_in_both_stills[]`, `crowd`, `faceless`, `camera_move`, `body_action`, `prompt`, `retakes{R1, R2}` (optional,
checked like `prompt`), `guards[]` (<= 5), `pass[]`, `edit_fallback`, `state{…}` (the state ledger: same keys every
shot), `engine` (`Omni 1.2 Flash`), `aspect` (`9:16`), `takes` (1 or 2; the hardest shot and key moments need 2),
`regenerations` (0-2), `duration_s` (default 4; (0, 10], WARN at 8+).

Fire Short Engine shot rules: `end_still` on a shot that is not a `key_moment` WARNs (fire: FAIL); more than 3
`key_moment` shots WARNs (fire: FAIL). Physics flags always FAIL without their fix: `inward_motion` needs
`edit_reverse: true` and an outward-motion prompt, `impact_beat` needs `cut_before_impact: true`, `climb_or_grip` needs
`baked_contact: true` (`prompt-rules.md`, Fake physics).

Relation to the Video Director plugin's `shotpack.json` (Pipeline v2): same prompt lint, guards, approvals-outside-
prompts rule and one-canonical-file rule. Different shape on purpose: the plugin's pack is a fixed 25s / 6-shot part
with a credit block; a cinematic short is 24-60s, 6-10 shots, with pitches, reviewer, storyboard and state ledger in
the same file. A plugin pack can be converted by hand (shots carry over; add pitches, storyboard and ledger).

## Audio plan

Paid ElevenLabs multi-voice `eleven_v3` VO, SFX and Music are the default. Describe all three in the pitches and fill in the audio plan with the storyboard. Use a silent-only plan only on explicit request.

```json
{
  "audio_plan": {
    "voices": {
      "narrator_courier": {"voice_id": "<id>", "lines": ["F2", "F3"]},
      "court": {"voice_id": "<id>", "pitch": 0.9, "reverb": "hall"}
    },
    "sfx": [{"cue": "A single knock on a heavy wooden door", "t": 4.2}],
    "music": {"prompt": "Low strings build to a brass swell at 24 seconds", "length_ms": 42000,
              "swell_at": 21, "swell_in_file": 24, "duck_db": -8}
  }
}
```

On each voiced frame, set `speaker` (default `Narrator`) and `t` in timeline seconds.
Without `t` or `start`, the generator spaces frame starts evenly across `storyboard.runtime`, including silent frames.
A voice's `lines` list matches frame IDs first. Speaker names then match voice keys case-insensitively,
including individual names in an underscore-separated key. Unmatched speakers use the first voice with a `voice_id`.
Set `model_id` on the audio plan or override it per voice. Voice settings accept `stability`, `similarity`,
`style`, `pitch` (ratio), and `reverb` (`hall` or `cathedral`). Each SFX cue generates 2.5 seconds.

Music accepts `prompt` or `style`, with `prompt` taking precedence. The default length is 42000 ms.
Set both swell times in seconds to align the music cue to the action. The default ducking is -8 dB under VO.
Preview with `--dry-run`. After script approval, generate the full mix inputs with `--sfx --music`.
