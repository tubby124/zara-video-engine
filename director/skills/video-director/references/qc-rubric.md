# Golden-standard QC rubric

Default for every video, every series. Adopted 2026-11-25 (America/Regina). Adapted from the Part 2 v4 rubric at `/workspace/karma/p2v3/qc/V4_RUBRIC.md`.

Score the finished cut against the golden reference, **KARMA Part 2 v5 FINAL** (`KARMA_P2_FINAL_spokenKneel` — Hasan: “perfectly perfect”). Part 1 remains the original story-clarity bar; this locked cut is the motion and voice reference.

Reference:
- Folder: https://drive.google.com/drive/folders/12dQfsWR3U9T4DWN_CU4nJb7trFgVop3j
- Master: https://drive.google.com/file/d/1tFnMTizlCB8oTsN8DH1f86N5f09SGEzx/view?usp=drivesdk
- Play: https://drive.google.com/file/d/1-lAy7EwgcJ5TptnxTS27HcRU_YwmhDLC/view?usp=drivesdk

Four categories, each /10. Overall is the mean of the four. **Delivery needs 8+ overall.** Do not ship below that. Do not average a weak motion or consistency score up to a ship. Fix or flag anything below 8 before Hasan sees it. Passing a prompt is not enough.

Motion and visual consistency are scored after the Flow takes exist (contact sheets of every 8th frame, 6×2, plus full-size crops inspected by eye). Voice is checked on the isolated stem and again on the full mix (Whisper both).

Rules: [[Projects/video-production/VIDEO-PROCESS-STANDARD]] → **Golden standard (default for every video)**. Prompt shape: [[Projects/video-production/templates/GOLDEN-MOTION-PROMPT-TEMPLATE]].

## 1. Energy / motion — /10

**10:** Every shot has one clear, visible body action *and* a real camera move (slow push or pull, orbit, crane/tilt, or rack). The action travels far enough to read at phone width. Not a locked still with a micro-twitch. No “slightly,” “a fraction,” or static settle as the only move.

**Fail now if:** any chosen take is essentially a still, or the motion fights the still's anatomy (new fingers, a turn that wasn't in the frame, a morph).

## 2. Voice — /10

**10:** Every spoken line uses one engine, at the lead’s quality. The lead’s own voice speaks all spoken lines, including one-word commands. No stock or filtered mismatch, and no second voice put through the lead’s FX chain. When a single word is risky, both a spoken lead-voice version and a designed-hit alternate were built. Full-mix Whisper recovers the spoken lines (report ASR stutters; do not remaster solely for them when the stem is clean).

**Fail now if:** a command or second character uses a different engine or a mismatched stock voice, or a one-word command was spoken in isolation / pitch-shifted from a different voice and sounds wrong next to the lead.

## 3. Story clarity — /10

**10:** A first-time viewer can tell the story muted and with sound, beat by beat, against the locked story and animatic.

## 4. Visual consistency — /10

**10:** Faces keep their identity. Wardrobe and locked sheet items hold. Named rigid parts and counts hold for the entire shot (fingers, teeth, mouths, props) — they never lengthen, split, or multiply. No new teeth or fingers. No head-turn on a back-of-head character. Start stills match the approved frames.

**Fail now if:** a morph, a count break, a late frontal or profile drift, or a late anatomy break appears inside the used slot, even if the opening sings.

## Scoring and ship rule

Overall = (motion + voice + story + consistency) / 4. Need **8+**.

If energy/motion or a named rigid part fails on the chosen takes, retake that shot before delivery. Pick the take that holds identity and anatomy through the **whole slot**, even if the other take is more spectacular. If both takes fail the slot, retake. Do not freeze or stretch a clean early window over a broken ending.

Inspect named rigid parts at full size, and also at phone width (~340 px).

## Score card (fill per cut)

| Category              | /10 | Notes |
|-----------------------|-----|-------|
| Energy / motion       |     |       |
| Voice                 |     |       |
| Story clarity         |     |       |
| Visual consistency    |     |       |
| **Overall (mean)**    |     | SHIP / HOLD |

Date, timezone (America/Regina), cut name, and the takes used go in the activity receipt.

## Story-rule check (added 2026-11-25, 1:50 PM America/Regina)
- Is the story's rule stated on screen or in the VO within the first 3s? If not, story scores 7 or lower.
- Muted pass: can a first-time viewer say the rule, and see each cost land, from text plus picture alone?
- Text cards: top title band, clear of faces, mouths, the key prop, the bottom 20% and the right-edge UI; readable at phone width; audio stream-copied.

## First-time-viewer rule test (pipeline v2, APPROVED Nov 25, 2026 — standard rule 19)
Write one sentence before the cut is built (it comes from the SHOTPACK): **"After 3s, muted, a stranger can say: ____."** Then test the cut:
1. Watch the first 3s muted at phone width (~340 px). Can the sentence be said from text + picture alone? If not → **story ≤7**, no matter how good the craft is.
2. Watch muted to the end: can each cost the rule causes be seen land (picture or text beat)?
3. Watch with sound once: does the VO add something rather than repeat the text?
Record the sentence and PASS/FAIL in the score card. KARMA P3 v2 scored 8.3 on craft and still "didn't make sense" — this test is what was missing.

## Mouth / teeth check (pipeline v2)
For every shot tagged `mouth-open`, `mouth-speak`, `mouth-close`, `teeth-count` or `multi-face`: inspect 1:1 mouth crops every 0.25s across the action window, at the clock time, and at slot end; count teeth and neighbours; confirm every other face stays sealed. Note which ladder step (T, R1, R2, edit) produced the used take.
