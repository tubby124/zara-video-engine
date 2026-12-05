---
name: cinematic-short
description: Use when the user says "story on X", "make a short about X", or asks for a 24-60s cinematic AI story short (non-human hero, stoic idea, generated Flow shots). Runs SHORT-FACTORY - 3 pitches with silent-test beat sheets, a separate reviewer, a 6-10 frame storyboard (approval 1), Gate A paper cut for the fire profile, hardest shot first, start+end stills for key moments, a state ledger, max 2 regenerations per shot, the cinematic-short template render with a separate -14 LUFS pass, Gate D, then cut + caption approval (approval 2). Never posts.
---

# Cinematic short (SHORT-FACTORY in ContentSkills)

ContentSkills is the one front door for cinematic shorts. This skill is the **story engine**; the edit runs through
`templates/cinematic-short/` (picture + sound + loudness) and, for word-pop captions and HUD styles, a ContentSkills
footage storyboard over that cut. Source standard: the Video Desk vault note
`Projects/video-production/SHORT-FACTORY.md` (2026-11-29) and its EMBER / LANTERN lessons in `VIDEO-LESSONS.md`.
When this file and the vault disagree, the newer dated vault rule wins; update this file.

Read before starting: `references/prompt-rules.md` (Omni Flash prompt rules, exact-material wording, crowd rule),
`references/edit-style.md` (SUNBEARER / RIPE caption and edit style), `references/shortpack.md` (the `short.json` plan
format and the lint). Target: about an hour once routine, not a seven-hour rebuild.

## Hard rules

- **Two approvals.** (1) the storyboard, (2) the cut. Plus: Hasan sees the **full script** before any voice or render,
  and approves the **exact caption** before anything is scheduled. Record each one in `short.json` `approvals`
  (`{by, at, ref}`), never inside a prompt.
- **Never post, schedule, publish or email.** Agents prepare; Hasan approves; posting is a separate, explicit step.
- **No credits before approval #1.** No Flow, no stills batch, no voices, no edit until the storyboard is approved.
- **Hardest shot first** (the hook or the gag). Show Hasan that take before generating the rest.
- **Max 2 regenerations per shot.** After that, save it in the edit (trim, crop, punch-in, cut to the end still) or
  ask Hasan. Frame-verify any reviewer claim before you regenerate: reviewers misread (LANTERN: 4 wrong claims).
- **Omni 1.2 Flash only**, image-to-video, 9:16, 720p, two takes per submit (one is fine for a plain 4s link shot). Never Veo. At most 3 Flow submits at a
  time, about a minute apart. Start and end frames keep the same left/right blocking.
- **Strip Flow audio** (it bakes audio even with "Silent"). The renderer always does.
- **Lint before spending:** `python3 skills/cinematic-short/scripts/shortpack_lint.py short.json --stage <stage>`
  must PASS. Fix FAIL lines; do not argue with them.

## Fire Short Engine (`"engine_profile": "fire"`)

The default for new shorts: KARMA Part 1 story + KARMA Part 2 golden motion + INHALE fake physics + PUFF snap/shake/
flash + SUNBEARER v2 audio and Cinzel HUD. Set `"engine_profile": "fire"` in `short.json`; the lint then turns these
into FAILs (legacy plans without the key only get WARNs, except the physics guards, which always FAIL):

- 25-35s, 6-10 frames, a `storyboard.rule_card` (the literal world rule, <= 7 words, top band at 0.25s).
- Mythic, faceless or non-human lead; an everyday realistic human hero morphs mouths in ~40% of takes.
- Gate A (`review.paper_cut_12yo`) passed before any Flow credit (Step 2b).
- Shots are 4s start-only by default. Only 1-3 `key_moment` shots get start+end stills. 8s clips drift and cost double.
- Fake physics: smoke/energy going INTO a body is generated outward and reversed (`inward_motion` + `edit_reverse`),
  impacts cut 2 frames before contact and get a post shake/flash (`impact_beat` + `cut_before_impact`), and climbs or
  grips start with the contact baked into frame 0 (`climb_or_grip` + `baked_contact`).
- In the edit: trims of 2.5-3.5s, `segments` to skip a mid-take warp, `focus` to punch in off-centre, `shake` +
  `flash` on impacts, Cinzel cards and gold word-pop captions rendered directly (`templates/cinematic-short/README.md`).

## Step 1 — Pitch (~5 min)

Pitch for paid ElevenLabs audio by default. For each premise, identify who speaks, which action needs a sound effect, and where the score swells. Make a silent-only short only when Hasan explicitly asks.

Three premises from the one-line topic, in `short.json` `pitches`. Each has:

- `hook_2s`: a live story event a stranger reads **with the sound off** by 2 seconds. Not a teaser, not backstory.
- `beats`: a silent-test beat sheet, every beat written "because X, Y happens", readable muted.
- `why_not_stop`: if the hero could just let go, walk away or ignore it, the premise fails (LOAD-BEARING).
- `formula` (KARMA Part 1): non-human / otherworldly `hero`, a `stoic_idea` underneath, a `key_image` that could be
  the poster at frame 1.

Then a **separate reviewer** (a different agent or a fresh sub-agent with no access to the writer's reasoning) fails
anything a first-time viewer would not get. Record `review.writer`, `review.reviewer`, `review.verdicts`. Hasan picks
one (`picked`). No stills or shots yet.

## Step 2 — Storyboard (~10 min) → approval #1

6-10 frames, one continuous 24-60s film (sweet spot 25-35s; KARMA Part 1 = 6, INHALE = 6-9, PUFF = 8-10). Add a
`rule_card` (the world rule in <= 7 words, shown in the top band at 0.25s). Under each frame: `action`, `line` (if any, <= 8 words) and
`muted_read` (what a muted viewer understands). Show it on the ContentSkills storyboard page or as a contact-sheet
markdown with the audio plan, then **stop and wait** for the yes. In `audio_plan`, cast distinct `eleven_v3` voices, time the SFX cues, and write a Music prompt with the intended duration and swell.

Dialogue is written for **no lip-sync** (it never works): put a line on a shot with natural Flow mouth motion, on a
close-up, or while the face or back is hidden (`no_lipsync`). No plot-critical talking mouths. Leave one multi-second
silent stretch (~1.0-1.2 words/s, <= 45 words in 40s).

## Step 2b — Gate A: the paper cut (fire profile, before any credit)

A **separate reviewer** reads the storyboard as a 12-year-old and records `review.paper_cut_12yo`:
`{reviewer, one_sentence_retell, metaphor_leap: false, verdict: "pass"}`. `metaphor_leap: true` (a symbol that turns into
a different idea mid-story, like Borrowed Gold's gold becoming a job title) is a FAIL: fix the story on paper first.
`--stage shots` fails without it under the fire profile.

## Step 3 — Shots

- About 10 shots per 40s, 2.5-3.5s used per shot from 4s takes (`duration_s`, default 4).
- **Start-only by default.** A non-key shot with an `end_still` morphs and holds poses (FAIL under fire). Cap
  `key_moment` shots at 1-3 per short. Physics flags: `inward_motion`, `impact_beat`, `climb_or_grip` (see
  `references/prompt-rules.md`). No pile of stills first (RIPE burned ~25 shots, used a third).
- **Key story moments are explicit shots.** Every object changing hands or state change (the rip, the let-go, the
  coal pulled out) gets its own shot with a **start still and an end still**, the prop **in frame in both**
  (`key_moment: true`, `end_still`, `props_in_both_stills`). Start-frame-only shots never perform the change.
- Lock damage designs: one reference image (`continuity.damage_ref`) reused in every still after the change.
- **State ledger:** every shot carries `state` (object in hand / in chest / gone, visible body change). Same keys in
  every shot. Gate D checks it against the cut.
- `generation_order` starts with `hardest_shot`. Prompts follow `references/prompt-rules.md`.
- Log `regenerations` per shot as you go; the lint fails at 3.

## Step 4 — Script, voices, edit

1. Show the **full script** (every line, who says it) in chat. Wait for "approved" → `approvals.script`.
2. Confirm the distinct ElevenLabs voices with Hasan. Gods sound powerful, never soft.
   After recording `approvals.script`, use `templates/cinematic-short/audio_elevenlabs.py` to generate multi-voice
   VO, SFX and Music from `short.json` with `--out audio --sfx --music`. Preview casting, cues and the score prompt offline with `--dry-run`.
3. Picture + sound: write the timeline and render it (stage 1):
   ```sh
   cp templates/cinematic-short/example.json projects/_specs/<name>.json   # edit paths and times
   npm run template cinematic-short projects/_specs/<name>.json <name>    # -> projects/<name>/out/cut.mp4 + gate-d/
   ```
   Trim every clip tightly to its **2.5–3.5s active motion window** (Flow generates 8s; cut dead tails so every shot keeps moving), one single-hit SFX per on-screen action, music offset so the
   swell hits the action (`swell_at` + `swell_in_file`), a hard silence before the reveal if the story wants it.
4. Captions / HUD: put SUNBEARER word-pop captions straight into the timeline (`"captions": {"vo_timings":
   "audio/vo_timings.json"}`; dark pill, gold spoken word) and title cards as `cards[].text`. The renderer draws them
   with headless Chrome, so no `drawtext` is needed. Keep cards and captions in different bands (it warns). Any cut
   that goes through another tool afterwards gets the loudness pass again:
   `python3 templates/cinematic-short/render.py --loudness-only in.mp4 out.mp4`.

## Step 5 — Gate D + Blind Story QC Gate → approval #2

`python3 templates/cinematic-short/gate_d.py <cut.mp4> --shortpack short.json` writes `GATE-D.md`, `gate-d.json` and a
contact sheet (frame every 0.5s). Machine checks: 1080x1920, 30 fps, 24-60s, -14 LUFS ±0.5, true peak <= -1 dBTP,
no still stretch over 1s.

**Mandatory Story QC Gate (before Hasan sees the cut):** A **separate reviewer** (a fresh model that did not write the script) inspects `gate-d/contact.jpg` + exact VO + captions cold as a 12-year-old first-time viewer and checks all 7 items:
1. A first-time viewer / 12-year-old can retell the story in one sentence.
2. Every VO line visibly connects to what is on screen and to the lesson (no line whose link the viewer has to guess).
3. The hook action is visible in under 1.0s.
4. No confusing beat in the actual cut frames.
5. Nothing boring (no shot over ~3s without new visual information).
6. Captions match the VO, stay readable on mobile, and never overlap title cards.
7. The ending makes the twist's link to the lesson obvious.

Also verify the state ledger vs the **cut**, key moments on screen, and frame-verify any reviewer claim before regenerating. If a stranger or 12-year-old would not get it, fix and re-run before sending Hasan the cut (craft scores do not override this). Then send Hasan the cut.

## After he says the cut is good

Draft the exact caption (`caption`) and get it approved (`approvals.caption`); `--stage publish` must PASS. Drive
filing, covers and scheduling follow the vault's Video Desk rules and happen only with Hasan's explicit yes; this repo
never posts. Append VIDEO-LESSONS, a RUN-LOG line, the activity note and NOW.md in the vault. Never print API keys.

## Quick fail list

- The story card reads well but the joke or rule is off-screen.
- Realistic everyday humans as the lead when the idea wants a mythic / otherworldly character.
- 20+ shots or stills before the hardest shot is proven.
- Voicing or rendering before the script is approved.
- Posting, scheduling, or talking about posting before he has seen the cut and approved the caption.
