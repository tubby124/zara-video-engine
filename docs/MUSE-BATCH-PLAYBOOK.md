# Muse Raw Plates to `hasan-native` Batch Video Engine

This playbook locks in the two-stage batch workflow for producing short vertical (`1080x1920`, `30fps`) real estate and educational Reels without burning generation tokens on full-video lip-sync or ugly `ffmpeg drawtext` overlays.

## 1. The 80/20 Token-Saver Split

- **20% Lip-Sync (Hook + CTA only):** Generate at most 3 seconds of lip-synced talking head at the opening hook and 3 seconds at the closing CTA. Always feed a **neutral, closed-mouth base clip** into lip-sync so jaw movement stays natural.
- **80% Silent Task B-Roll + Continuous VO:** Keep the middle 80% as silent, physical-task B-roll (walking stairs, holding a coffee cup, unlocking a door, flipping a light switch, inspecting a kitchen) paired with **one continuous ElevenLabs `eleven_v3` voiceover MP3**.
- **Result:** ~75% fewer video/lip-sync tokens per Reel, allowing 4x batch output per token allowance while eliminating uncanny mid-sentence face twitching.

## 2. Deadpan Realism Prompt Lock

Include this restraint block in every AI video clip prompt:

- **Face & Posture:** Grounded, calm expression; relaxed neutral eyebrows; subtle closed-lip nod; natural eye contact or slight off-axis look.
- **Hands Occupied:** One hand holding a coffee cup, house keys, railing, or light switch; other hand relaxed in coat pocket.
- **Hard Bans:**
  - Zero celebratory mini-dances, shoulder shimmies, or choreographed steps.
  - Zero comical/exaggerated reactions or wide toothy grins fed into lip-sync.
  - Zero random animals or unrequested props in the frame.
  - Zero burned-in captions, headers, or `ffmpeg drawtext` text in raw plates.

## 3. `hasan-native` Engine Rendering (`1080x1920`)

All typography, financial math cards, checklists, captions, and sound effects are rendered locally by the `hasan-native` theme (`engine/library/themes/hasan-native`):

- **Safe Zones (IG/FB):** Keep header cards in `y = 200..436` (`x = 48..1032`) and captions in `y = 1220..1450` (use `coal-tab` with `dy: -310` on live footage, and `hide: true` in `captionTrack` during full-screen `cutaway: true` beats).
- **One Focal Text Layer at a Time:** Never stack burned text on top of animated cards.
- **18-Video Retention Pacing:** Pattern-break hook at `0.0s`, visual change every `1.0-1.5s`, hard cuts on turns, and full-screen `cutaway: true` takeovers over any static hold `>= 2.0s`.
- **Realtor Overlay Pieces:**
  - `overlays/deal-ledger` (`mode: 'header' | 'cutaway'`) for itemized monthly math and net cashflow totals.
  - `overlays/versus-scoreboard` for side-by-side property comparisons with animated savings delta pills.
  - `overlays/suite-checklist` (`mode: 'header' | 'cutaway'`) for 3-point compliance checklists and red strike-out warnings.
  - `overlays/realtor-cta` for high-contrast DM keyword banners with brokerage compliance lines.
- **Audio & Loudness:** Strip raw AI clip audio; normalize voiceover to `-14.0 LUFS` (`<= -1.5 dBTP` true peak) with thinned automatic foley (`autoSounds: true`).
