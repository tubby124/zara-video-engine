# Open gaps (ranked)

What still holds the video system back. Fix in order; tick and date when done. Re-rank when Hasan disagrees.

## Big

1. [~] **Publishing is the bottleneck.** Muse shipped end to end on 2026-10-17 (YouTube + Skool page + announcement). Still open: the 9:16 to TikTok/Shorts. 3 cuts of forgotten leads, none live. Connect the AISA YouTube channel, post the Skool
   resource, one approved command to publish 16:9 + 9:16. (Editing polish matters less than shipping.)
2. [~] **No audience data in the loop.** Step 1 done 2026-10-17: day-7 results check in SKILL.md + table in LEARNINGS. Next: re-auth the AISA YouTube token with `yt-analytics.readonly` so retention and CTR come without a screenshot. After 2 to 3 videos are live, pull views / retention / CTR per video and turn what wins
   into rules, alongside Hasan's taste.
3. [ ] **One command from footage to review package** ("edit it"): transcribe → cut → plan → build → checks → both formats. Today
   the steps are run by hand.

3b. [~] **Story team patches rambling raw instead of asking for a refilm** (Hasan, 2026-10-27, Higgsfield v2). Fable passed the
   story because a viewer *could follow* it, but 5 key beats (hook, what it is, the fail, the money, your turn) had no spoken
   line and ~25 cards carried the story; Hasan watched the rough cut and called it confusing. Add a "spoken story" gate after
   prepare: share of recipe beats carried by his own words, filler/restart rate, stitched fragments per beat. Over the line ->
   the maker writes a talking script (face + voice over the existing screen) instead of pickups + cards. Also: the rough cut
   must include the webcam and the extra clips' own sound (it showed screen only and had two silent dance stretches).
   **Story-first, three points (Hasan, 2026-10-28):** (a) before filming, `/edit-it plan` = the existing film-sheet flow
   (hook, must-say lines: what it is, the result, the cost, the mistake, your turn; PROMPTER + DEMO.html), so freestyle demos
   still get the lessons said; (b) right after `prepare`, the spoken-story gate decides: cut as is / up to 3 pickups / talking
   script; (c) for a freestyle raw, auto-write the talking script from the demo's screen moments (done by hand for Higgsfield
   on 2026-10-27: `video-projects/higgsfield-api/refilm/SCRIPT.md`). One numbered list on screen per video.
   **Codex review 2026-10-28 (`studio/research/story-system-review-2026-10.md`), status:** P0 done in prompts/SKILL.md
   (contract + coverage first, tutorial vs experiment, structural redo, full-coverage verdicts, one playable checkpoint).
   P1 code done 2026-10-29 (`5722d6a`): approval bound to the preview file hash; contract/video_type/coverage in schema +
   lint; pickups warn above 3; runner rejects verdicts whose blockers/coverage disagree. Pilot 1 (Higgsfield refilm)
   passed pass 1 + pass 2 on preview v4; Hasan's first read (10-29): story "way better", but the setup stretch
   (0:36-1:44) feels like rambling and the best moment (the "ask me questions" prompt) lands at ~1:54. Next lever:
   result + best line inside the first 20 s, setup tighter. Pilot 2 (fresh Quick Win, no code changes) still open.

## Smaller

4. [x] **AISA logo master.** Done 2026-10-17: the 2026-07-05 PNGs had a baked checkerboard, so the mark was redrawn as SVG.
   `presets/aisa/brand/` has the mark (white, transparent), app icon and lockup, SVG + PNG. See DESIGN.md "Logo".
5. [x] **Music library.** Done 2026-10-17: deep-house set in presets/aisa/PRESET.md (623 / 775 / 196). Was: Every AISA video uses "House Vibes" (rejected for realtor). Pick 3 to 4 approved AISA tracks to rotate.
6. [ ] **Captions on the 16:9 build** (locked 2026-10-17): add a clean 1-line lower-third caption track to `build_v3.py`.
7. [x] **Hybrid edit support** in the build. Done 2026-10-17: `tools/hybrid-assemble/` orders segments; `screen-tutorial-hf/build_v3.py` and `build_short.py` take `--plan hybrid-plan.json` (face segments full-frame with their own audio, crossfades, 16:9 captions). Smoke-tested on fake face footage (lint + snapshots); first real refilm is the true test.
8. [ ] **Demo account + fake data loader** for Muse (and future demos), so no privacy pass is needed.
9. [ ] **Thumbnails** are hand-made in ChatGPT. Step 1 done 2026-10-17: every video gets a thumbnail pack (real face frames + YouTube and TikTok prompts, `tools/thumbnail-pack/`) for the AISA Thumbnails ChatGPT project via Slack. Later, if needed: build a deterministic thumbnail template (real face frame + type + icon) with 2 to 3 variants.
10. [ ] **Webcam 1080p+** in Cap (Hasan's setting).
11. [ ] **Font:** HyperFrames substitutes Avenir. Bundle a licensed font file if an exact font matters.
12. [ ] **Real estate preset untested.** Run the Kalra re-cut acceptance test.

13. [ ] **Disk space for renders.** 2026-10-19: 7 GB free blocked a polished 17-min render (needs ~25 GB); rough cut went ffmpeg-only. The Mac sits at 2 to 8 GB free; a 3-min 1080p render needs ~3 GB of frames and the HyperFrames
    extract cache (`$TMPDIR/hyperframes-extract-cache-501`) grows ~1.5 GB per render. The v2 render failed with ENOSPC. Clear the
    cache after each final render (build step), and free space on the Mac.
14. [ ] **Hybrid assembler for loose demos.** It only anchors demo steps said in the sheet's order. If loose demos become the
    direction, make it propose a keep/cut map from the transcript (topic segments + timestamps) instead of anchors.

15. [ ] **Muse retro (2026-10-17):** 7 sessions for one video (now: one session per video, SKILL.md); refilm causes (720p, sidebar,
    out-of-order demo, side pitch) now a pre-record checklist on DEMO.html; invented thumbnail logo now a gate before `set-meta`.
    Still open: LEARNINGS.md is ~140 lines; trim to a top-10 once 3 videos have results.

16. [~] **Long, chaptered videos** (ChatGPT complete guide). Built 2026-10-17: `tools/chapters/chapters.py` splits one raw
    by spoken "Chapter N" slates (last take wins) and stitches finished chapters into the long guide + YouTube chapter times.
    Tested on synthetic data only; the first real shoot is the test. Still manual per chapter: the B pipeline (GAP 3).

18. [ ] **ElevenLabs out of credits** (2026-10-19: 212 left). Top up or make mlx-whisper the default transcriber.
17. [ ] **Homebrew ffmpeg 9 has no libass/drawtext.** Rough cut uses `ffmpeg@6` for captions. Fix: reinstall ffmpeg with libass or pin ffmpeg@6 in tools.
19. [ ] **Visual layer pacing check** (built 2026-10-19 without it): fail the cut when face > 50% of talking time, a face-only run > 10 s, a static panel > 8 s, < 4 visual changes a minute. Also: auto-draft `visual.json` from the transcript (numbers, lists, tool names).

20. [~] **Visual style menu** (built 2026-10-21, Nat Choprasert's idea): `style-menu/menu.html`, 3 brands (AISA, EDA, real estate), 84 blocks + 21 effects to build,
    8 combos, "pick the best for me", copy-order. Reference-Reel tool `tools/reference-reel/`. Still open: first real video
    built from a STYLE ORDER; promote trials after Hasan's verdict; build the X effects (BACKLOG-EFFECTS.md, person cut-out first);
    link the menu from EDA mission control (one front door).

21. [~] **X-effect building blocks** (2026-10-21): SFX mixer `tools/sfx/`, chat card (`cards.py` type `chat`) and person cut-out
    `tools/cutout/` built and smoke-tested on test clips. Still open: first real video using them; run the cut-out once
    (model download pending Hasan's OK), then build X21 Text behind head as the first cut-out effect; wire `card_events` into compose.py.

22. [x] **Zara upload receipts show `receipt_mismatch`** (fixed + deployed 2026-10-22: the bridge now waits out YouTube's readback lag on fresh uploads; PR #88; backup `youtube_studio_v2.py.pre-receipt-settle-20261022T044520Z` on zarabot) (2026-10-21, video 3 and EDA jobs) even when the YouTube upload worked. Hasan had to make it public by hand; the Short (job ytj_9385672c) is unconfirmed. Root cause found: the bridge's last check ran seconds after setting the thumbnail/captions, before YouTube settled, so a good upload looked like a mismatch (the Short fixed itself 5 min later). Fix in https://github.com/tubby124/ai-survival-academy/pull/88 (waits up to ~2 min, read-only, and logs which check failed). Tick this box once it's merged and deployed on zarabot.
23. [ ] **TikTok through Zara is blocked**: the Zara app isn't TikTok-audited and the AISA business has no TikTok connection (the hasan.sharif.surv account sits under "Zara TikTok Review"). Manual upload until fixed. This is TikTok's app review, not code: submit the Zara app for TikTok audit (Content Posting API) and connect the AISA account under the AISA business once approved.
24. [x] **Skool edit-post tool** (done 2026-10-21): AISA `ops/aisa-youtube/edit_post.py`, POST /posts/<id>/update {title, content}; backup, dry run, readback, auto-restore. First live edit (numbering on the video 3 post) verified.
25. [x] **Promote `mock.py` to `studio/tools/app-mock/`** (done 2026-10-21: template + README; build_v3/build_short take plan `"mock"`; scene texts and segment IDs still per video) (voice memo, prompt card, chat with typed question + sample answer, "your turn"). Built inside video-projects/chatgpt-know-you; reuse for every no-screen video.
26. [x] **Hold-loudness check in build_v3** (done 2026-10-21: every build warns; caught the real 2:19 sigh at -34 dBFS, clean holds <= -52): warn when a `whole` (uncut) segment has a sound louder than room tone (sigh, "ah").

## Parked by Hasan (2026-10-17): do after the Muse refilm ships

- [ ] **Email list.** Skool is the funnel for now. Later: a "free realtor AI kit" signup on the AISA website → Brevo (lists, double opt-in for CASL) or Resend; one question "Are you a realtor?" so it becomes the first sales list.
- [ ] **TikTok.** Hasan creates the AISA TikTok account, then Codex connects the TikTok API key to Zara Social Studio's publisher (mostly half built) and posts one test video he approves. Brief for Codex: connect TikTok as an AISA destination in Social Studio without touching CSA, True Color, EDA or real-estate settings; private/test post first; read it back live.
- [ ] **Comment keyword → DM by Muse.** Test first that Muse can see TikTok comments and send DMs; else reply by hand.
- [ ] **Realtor offer.** Ask 2 Thursday calls "who wants this set up for them, and for how much?" (CMA Navigator, video kit, ChatGPT/Claude setups).

## Done

- [x] 2026-10-17: audio mastering in the build, zoom warnings, highlight snapshot list, short highlight drop, caption phrase rule.
