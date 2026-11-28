# Style bible

The baseline look and pacing for every video Hasan makes. Built 2026-10-17 from:
Nate Herk's channel (366 long videos, 189 Shorts, frame-measured), his Herk Edit Kit playbook
(`../docs/EDITING-PLAYBOOK.md`), AISA's own edits, and the two Codex house tours.
Research: `~/projects/ai-survival-academy-current/content/videos/_RESEARCH/`.

**Order of authority:** `LEARNINGS.md` (Hasan's notes) > preset (`presets/<name>/PRESET.md`) > this file > the engine playbook.
Copy Nate's craft, never his words, branding, face or footage.
Creator research also covers Sabrina Ramonov (`_RESEARCH/sabrina-ramonov/`). Her numbers are self-reported, so nothing here rests on them alone.
AISA style profile and hook bank: see `presets/aisa/PRESET.md`.

## Pick the format first

| Format | When | Size | Length |
|---|---|---|---|
| **A. Explainer** | Concepts, news, comparisons, "I tested X" | 1920x1080 | 8 to 20 min |
| **B. Screen tutorial** | Build-alongs, setup walkthroughs (Cap recordings) | 1920x1080 | 3 to 35 min |
| **C. Short / Reel** | Standalone, or cut from A/B | 1080x1920 | 35 to 59 s |
| **D. House tour** | Open houses, listings (real-estate preset) | 1080x1920 | 45 to 59 s |

## Story (A, B, C)

- **Write 2 to 3 hook options on the film sheet** before filming; pick the one you can say from memory. Borrow a proven hook's *pattern*, never its words (Sabrina's "copy hooks exactly" advice is rejected: her viral hooks break our voice rules).
- **Second 0 is the hook.** No logo, no title card, no "hey guys". Open on the result (the finished thing running), a filtered claim ("I tried 30, keep these 4"), or an experiment ("the results weren't what I expected"). Face on screen by 0:05.
- **Proof in one line** by 0:10 (real business, real member, real numbers). **Promise + who it's for** by 0:25. **One open loop** ("one part didn't work, I'll show you"). Content starts by ~1:00.
- One chapter per step/item, announced out loud ("Step two is..."). Define each term in one line the first time. One analogy per hard idea, from the business they already run.
- Show one real mistake and the fix. It builds trust.
- **CTA at the moment of need:** the free Skool resource when the prompt/file appears on screen, again in the last 30 s. Like-ask only at the end, same sign-off every video.
- **End:** "where to start" (pick one thing this week) → fixed sign-off → 5 to 10 s end card. Cut rate drops in the last minute.
- Never invent numbers or results to decorate a claim. A raw recording caps the edit: script the hook before filming (film sheet).

## Pacing

- Cut **between phrases at real silence, never inside one.** Keep natural beats (0.2 to 0.4 s after a comma or "First,"). Never speed up the voice.
- Remove dead air: A and C pauses under ~0.2 s; B pauses over 0.6 s.
- Edited speech target **190 to 220 words per minute** (Nate runs ~245; too fast for our audience).
- **A:** 10 to 12 visual changes/min in the first 60 s, 8 to 10 in the body, 4 to 5 in the last minute. Median shot 4 to 6 s. Never hold one visual over 25 s. Jump-cut inside A-roll every 5 to 12 s, alternating wide 1.0x and tight 1.3x (eyes at ~38% height).
- **B:** screen stays continuous; ~1 cut/min is fine. Full-frame face only for intro (0 to 20 s), section turns and close.
- **C:** shots 1.1 to 1.4 s average, none over ~2.8 s, first cut at 0.6 to 1.0 s. Speech starts within 0.1 s; file ends right after the last word.

## Layouts

- **A, face_full:** source frame, wide or tight crop. Hard cuts between A-roll and anything else.
- **A, mograph_full:** dark background with a soft brand-colour glow; glass cards (translucent fill, 1.5 px brand border, 16 to 24 px radius, soft glow). Elements animate in place 200 to 350 ms, ease-out. No whip pans, no glitch.
- **A, article:** page full-bleed, dimmed except the target sentence, highlight sweep 400 ms on the spoken word.
- **B, screen_tutorial:** blurred dark wallpaper; cam as a rounded rectangle on the left (about 315x600 at x 15, y 240, radius 36); app window 1560x875 at (345, 100), radius 20, soft shadow. Zoom so UI fills the panel; small UI floating in empty space is the #1 "AI edit" tell.
- **B alt, screen_circle_cam:** full-bleed screen, circle cam ~490 px bottom-right with a 7 px brand ring.
- **C:** split (B-roll top y 0 to 880, speaker below) 30 to 42%, full B-roll 50 to 55%, punch-in 5 to 15%. Speaker on screen ~45%, never gone over ~3.5 s. First frame is a split with the topic's tool on top.
- Never cover the mouth or chin, especially in the first 2.5 s.

## On-screen text

- **A and B long-form: no running captions.** One emphasis phrase every 30 to 60 s (max 32 characters, one accent word), or a keyword pill. Bottom chips for tool names / commands: in on the word, 250 ms slide-up, hold 2.5 to 4 s.
- A "what you'll get" roadmap card between 0:30 and 1:30. Lower third for any guest or third-party clip.
- **C captions:** 1 to 3 words, ALL CAPS, heavy sans 62 to 90 px, every chunk in the same dark box with a thin light edge, colour on 25 to 45% of chunks (red = wrong way/loss, brand accent = concept, green = action/payoff). Hard-swap, appear 2 frames before the word. Never white on light: measure the pixels.
- Keep text out of the platform UI: top 130 px, right edge, bottom caption bar. For 9:16 covers, all text in y 240 to 1680 (survives the 3:4 grid crop).

## B-roll order (video beats images)

1. Real footage of the thing named (our own demos, our long-form, the product's demo).
2. Real screen recording zoomed to the part being discussed, visible cursor.
3. Animated UI mock (typing, rows ticking, counter climbing). Label mocks as examples.
4. AI video, concrete metaphors only. Use the first continuous 2.5 s. Paid: ask first.
5. Under-1 s highlight crops of a real page on tool names, prices, badges.

Every shot moves. An AI still used as B-roll is a build error. Use each B-roll scene once.

## Sound

- **A and C:** music bed under the whole video, ~11 to 16 dB under the voice, ducked further under dense explanation. Pick by mood: darker/confident for claims and news, lo-fi for methods. Soft SFX only on visible actions (air whoosh on a real move, damped tap when a logo lands, dry click on small UI, paper for documents). No lasers, plops, chirps, or whoosh-on-every-cut. Vary the files on repeated items.
- **B:** dry voice. No music, no SFX.
- **Loudness, measured on the final stereo file:** long-form -16 to -14 LUFS (AISA standard -14, matches our compose.py), Shorts and Reels -14 LUFS, house tours -16 LUFS, true peak at or below -1.5 dBTP. Never fade the last word.

## Packaging (every long-form video)

- **3 titles** for A/B testing. Formulas that win now: first-person experiment ("I Gave [tool] My [real task] for a Week"), head-to-head on real tasks, filtered list ("I Tried 30. Keep These 4."), borrowed authority only when it's real news. Each title: a named tool or specific job, one number, a payoff. Put the tool's name first: people search it (Nate's "Dots vs. Muse" test ran about 4x his median). Avoid money/fear hype ("$", "dangerous", "99%", "10x", "secret", income claims) and "Free" as the hook: in Nate's last 120 videos, "$", "%" and "Free" titles ran 0.64 to 0.72x his median.
- **Thumbnail brief:** 1280x720, dark warm background, Hasan's face big on the right ~45% (genuine smile), one glowing tool icon or UI left, 1 to 3 huge words (or a /command), one accent colour.
- **Description:** free resource link first, then community link, live-build invite, tools used, 2 to 3 sentence summary, chapters from the step headers. Tracked links (`?utm_source=youtube&utm_content=<slug>`).
- **Short** from every long-form: the result as a claim in 0 to 3 s, "all I did was..." 3 to 10 s, three steps, proof, close on a comment keyword or "full build linked above".
- **X / socials:** article version of the video, link in a reply, quote-post with a short hook.

## Checks before Hasan sees anything

Lip sync at every cut (frame-matched to the raw), frame strips around every cut, caption contrast, every word whole at every join (re-transcribe the render), first 2.5 s frame by frame, loudness and true peak on the delivered file, nothing over the mouth, no black frames. A video-model "watch test" only proposes problems; verify on real frames. Hasan's review is the final gate.
