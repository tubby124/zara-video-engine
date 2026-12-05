# Flow prompt rules for cinematic shorts (Omni 1.2 Flash)

Folded in from the Video Director plugin (golden-standard motion template, Pipeline v2 SHOTPACK lint, risk tags) and the
Video Desk lessons up to LANTERN (2026-11-29). `scripts/shortpack_lint.py` enforces the items marked **[lint]**.

## Engine

- **Omni 1.2 Flash** only, image-to-video, 9:16, 720p, two takes per submit; one take is fine for a plain 4s link
  shot (4s x1 = 12 credits), never for the hardest shot or a key moment **[lint]**. Veo leaves Flow on
  2026-12-05; never default to it **[lint]**.
- Omni is strong at environment motion (rain, smoke, light, camera moves) with a held pose; weak at sprint, jump,
  step-through and hand contact. Write one dominant motion per shot; start mid-action or end before contact; let the
  world and the camera carry the energy; split complex actions across cuts.
- Takes drift after ~3-4s. Generate 4s (`duration_s`), trim to 2.5-3.5s in the edit. 8s clips float and cost 2x
  **[lint warns]**.

## Prompt shape (golden standard)

```
[Camera move] as [clear body action]. [World response]. [Identity and wardrobe]. [Exact counts].
[Anti-morph on named rigid parts]. [Framing / clock times]. [Back of head: never turns.] Silent, no speech, no audio.
```

- **One real camera move**: push in, pull back, orbit, crane, tilt, pan, rack focus, dolly, truck **[lint]**.
- **One clear body action** that reads at phone width. Banned as the move: "slightly", "a fraction", "gently",
  "a few millimetres", "hold the camera", "steady", "last few inches" **[lint]**.
- **One moment per shot**: no "then … then …" chains **[lint]**.
- **<= 5 named guards** **[lint]**: exact counts ("exactly one amber core"), anti-morph on rigid parts, identity and
  wardrobe locks, "rear of the head only; never turns" for back-of-head starts, clock times for a close or reseat
  ("lips fully close and stay closed by 2.5s").
- Prompt motion only; do not re-describe the still.
- End every prompt with `Silent, no speech, no audio.` **[lint]**
- **No approval text in prompts**: "approved", "hold", "draft only", "needs Hasan", "do not render" **[lint]**.
  Approvals live in `short.json` `approvals`. Write prompts in present tense ("holds it high", not "hold it high").

## Exact-material wording (LANTERN)

Name the exact shape and material of every prop in **every still prompt and every motion prompt**, word for word, or
it drifts between shots: "flat paper ribbon" (not "streamer", which became a tube). Put the phrase in
`continuity.props[].material`; every shot that lists the prop must contain it **[lint]**.

Lock damage too: one tear / crack / burn reference image (`continuity.damage_ref`), reused in every still after the
change. Each still that invents its own damage drifts.

## Crowds (LANTERN)

Background figures grow faint face-smudges. Any crowd shot (`crowd: true`) says
"no markings on the other <lanterns / figures>" **[lint]**.

## Faces and mouths

- Lip-sync never works. Lines go on shots with natural mouth motion, on close-ups, or with the face hidden.
- Faceless or mouthless heroes: Flow adds mouths on "alarm" / "shock" expressions. Crop to the body on emotional beats
  instead of regenerating (EMBER). The lint warns on alarm words for `faceless: true` shots.
- Mouth / teeth beats (from Pipeline v2 risk tags): "lips part no wider than the start frame", "lower teeth stay
  hidden", "mouth stays dark", "no new teeth"; closes need "lips pressed fully together … by <t>s … never reopen";
  give these shots an end-state still.
- Smoke INTO a body: write the prompt as an exhale, make the start still the end state, mark the clip `reverse: true`
  in the timeline (INHALE). Keep reversed shots <= 2.5s and free of gravity cues.
- Everyday realistic human leads (man, woman, farmer, worker…) morph mouths and faces in ~40% of takes. Use a mythic,
  faceless or non-human lead, or qualify the human (stone, clockwork, shadow…) **[lint: WARN, FAIL under fire]**.

## Key moments and blocking

- Key story moments (an object changing hands, a state change) get their own shot with **start and end stills**, the
  prop in frame in both **[lint]**. Start-frame-only shots never perform the change (LANTERN v1, EMBER coal).
- Everything else is **start-only**. Two-frame interpolation on a non-key shot holds poses and morphs; keep `end_still`
  for irreversible prop changes and cap `key_moment` at 1-3 per short **[lint: WARN, FAIL under fire]**.

## Fake physics (INHALE / PUFF / THE BASE) **[lint: always FAIL]**

| Shot flag | Required | Why |
|---|---|---|
| `inward_motion: true` (smoke, energy, debris into a body, mouth or hand) | `edit_reverse: true`, and the prompt describes the outward move (no "inhale", "suck in", "draw into") | Flow cannot pull things inward; generate the exhale from the end-state still and reverse it |
| `impact_beat: true` (collision, drop, strike) | `cut_before_impact: true` | Contact frames warp. Cut 2 frames before, then a timeline `shake` + `flash` and one single-hit SFX sell the hit |
| `climb_or_grip: true` (ladder, thin bar, handle) | `baked_contact: true` | Hands pass through bars. Bake the grip or planted boot into frame 0, or frame waist-up so crossings never show |
- Start and end frames keep the same left/right blocking (SUNBEARER S01 swapped characters).
- Spinning or rotating props out of start frames; "halo stays a vertical ring" style guards on rings.

## Pre-Flow risk screen

Words that tripped Flow policy or its audio step (THE BASE retro): edge, brink, plunge, lean out/over, dangle, void,
abyss, jump off; grief, explode, slam, chest heaving, scream, sob. The lint warns; rewrite before spending credits.
Two faces plus an open mouth at the lips got blocked (INHALE): use over-the-shoulder, one face, mouth not shown.

## Video Director shotpack conventions kept here

- One canonical machine file (`short.json`; the plugin's is `shotpack.json`), linted before handoff and again on
  receipt. FAIL lines go back to the writer with the exact lines; the desk does not silently rewrite story or prompts.
- Shot ids are stable (`<SERIES>_S01` or `LN01`); never renumber after approval.
- `pass` (visual acceptance criteria) and `edit_fallback` (the planned save in the edit) per risky shot are encouraged.
- Scene text is baked into the still or added in the edit, never asked of Flow.
