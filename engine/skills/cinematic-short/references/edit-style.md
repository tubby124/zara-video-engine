# Edit and caption style for cinematic shorts

Two proven looks. Pick one per series in the storyboard stop and keep it for every part.

## A. SUNBEARER (mythic / stoic; the default for cinematic shorts)

From SUNBEARER v1 (box edit, Hasan: "It totally works.") and v2 (ContentSkills + ElevenLabs, Hasan: "PERFECT"),
2026-11-28.

**Title and rule cards (top band)**
- Ivory serif title (Cinzel Bold, about 52 px at 1080 wide), black drop shadow, a thin brushed-gold hairline rule under
  it. Colours: ivory `#F4EBD9`-ish text, gold `rgb(201,162,92)` / `#C9A25C` rule.
- Centre `y` about 0.138 of the frame height (top 10-20% band), clear of faces, the key prop, the bottom 20% and the
  right-edge app UI (`library/_shared/safe-zone.json`).
- Fade in and out 0.30-0.35s. One card per beat, <= 8 words. Three cards across a 42s film was enough.
- In `templates/cinematic-short`, write them as `cards[].text` (+ optional `subtext`, `y`, `position`). The renderer
  draws this exact style with headless Chrome and the bundled Cinzel, so no ffmpeg `drawtext` is needed. A finished
  transparent PNG (`cards[].png`) still works.
- Fire profile: the world-rule card (`storyboard.rule_card`) opens at 0.25s in this top band.

**Captions (v2)**
- Word-pop captions synced from the VO word timings, rendered directly by the template: `"captions": {"vo_timings":
  "audio/vo_timings.json"}`. Each chunk (<= 4 words, <= 26 characters, never ending on "the"/"a"/"of") sits in a dark
  pill (`rgba(10,10,14,0.82)`, gold border at 0.38) at `y` 0.76; the spoken word turns gold `#FFD26A`, the rest stay
  ivory `#F4EBD9`. Keep title cards out of that band while captions run (the renderer warns).
- The ContentSkills footage-storyboard route (stage 2) still works for other caption looks. Cinzel ships with the
  `historical` and `horror` themes. Starting style block:
  ```json
  "style": {"captions": {"font": "Cinzel", "weight": 700, "size": 4.2, "case": "none", "color": "#F4EBD9",
            "highlight": {"mode": "color", "color": "#C9A25C"}, "background": {"mode": "none"},
            "future": "hide", "words": 4, "maxChars": 26, "shadow": true}},
  "captionPlacement": "fixed"
  ```
  TODO: confirm with Hasan which ContentSkills theme / caption piece was the SUNBEARER v2 "gold HUD" and pin it here.

**Edit**
- Trim every take to its action; 2.5-3.5s per shot from 4s takes; dead tails cut. A slow punch-in
  (`zoom: [1.0, 1.04]`) on held shots.
- Saves in the edit instead of a regeneration: `segments` keeps two pieces of one take and drops a mid-shot warp
  (INHALE P1 S07); `focus` with a punch-in (`zoom: [1.3, 1.45]`, `focus: [0.2, 0.4]`) frames the action and crops a
  background artifact (INHALE P1 S08).
- Impacts (PUFF v2): cut before contact, then `shake` (about 0.16s, 18 px) and a `flash` (white or gold, 2 frames)
  on the hit, with one single-hit SFX.
- A hard silence (music and SFX out) for about a second before the reveal line, then the line lands in the gap.
- Low booms on the turns, wind under the open and close, one single-hit SFX per on-screen action.
- Music level about -20 LUFS-relative under VO with ~8 dB ducking; separate cue segments with short fades.
- Four black frames at the end (`black_tail` ≈ 0.15s).
- Voices: distinct, powerful (ElevenLabs Callum at pitch 0.92 and George at 0.95 with cathedral reverb read as gods).
  Two-character exchanges of 4-6 short lines beat narration with one reply at the end.
- Glow pulse on the key beat (`glow`), e.g. the halo flare, the lantern joining the ring.

## B. RIPE (comic)

RIPE v4 (2026-11-29): day labels, SMACK! bursts by 2s, word-pop captions in a cream caption box (Comic Neue Bold,
ink `#1B1B1F`, red highlight `#C2361F`, box `#FFF6DC` at 0.94), the `comic` theme. Reference storyboard:
`projects/ripe-v3/storyboard.json` (git-ignored, on GreenBean).

## Loudness (both looks)

-14 LUFS integrated, true peak <= -1.5 dBTP after AAC. The template's mix comes out around -16.4 LUFS, so the
renderer always runs a **separate audio pass**: two-pass `loudnorm` (I -14, TP -2, LRA 11, linear), measure, gain to
target, `alimiter` limit 0.79, re-measure with `ebur128=peak=true`. Run it again (`render.py --loudness-only`) on any
cut that went through another tool afterwards. Check per-second stem levels too, not only the integrated number.
