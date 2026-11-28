# Learnings: Hasan's rules

**Read this before every edit. It overrides the style bible and presets.**
Every note Hasan gives on a draft becomes a rule here, so he never gives the same note twice.

How to add one: fix the edit first, then add one line under the right heading:
`- <the rule, as an instruction>. (<date>, <video>, "<Hasan's words if short>")`
Put brand-only rules in that preset's PRESET.md instead. If a new rule contradicts an old one, the newer one wins: edit the old line, don't stack both.
Keep it short. Merge duplicates. Rules, not stories.

## Hasan's verdicts (highest priority)

- **His wife on camera: low-key only (supersedes "cut her from every shot").** Back of head, hands, silhouette, from behind, or her voice when it fits: fine. Her face: never. (2026-11-01, "we can sneakily put her in like lo key")
- **Text-wall v1 look is not approved: "fonts look cheap, so much text, doesn't look premium".** Before any text-wall posts: fewer words (title + 3 short lines max, or one line at a time), the premium serif (Didot) for titles, no heavy dark panel, more footage showing. Look/layout pass comes later; until then prefer the realtor-vlog look for drafts. (2026-11-01, yyc-locals-mean v3)
- **Reel batches run the `reel-batch` skill every time:** iCloud Photos → osxphotos export → ingest → free enrichment (Photos places/labels/faces, shot sheets, transcript filter) → Sonnet first-pass tags → main model curates only the candidates → plans for approval. Codex (Terra high) builds tool upgrades; Fable stays out. (2026-11-01, "make sure the system/skill knows this every time")
- **Realtor ads are a second product, next to the vlog.** The Dean's Court ad (30 s + 50 s, 4 openers, 3D map) is the model: every new build ad runs through `studio/tools/realtor-ad/` (README = recipe, RECORDING.md = what Hasan films). Both kits are compared in `studio/tools/REALTOR-VIDEOS.md` so they can be studied together. Fixes go back into the kit. (2026-10-30, "holy shit i love it ... we need to be able to print these style of videos going forward")
- **The realtor-vlog system is a product, not a one-off.** Hasan will make many more videos with it and sell it to AISA members later. Every video runs through `studio/tools/realtor-vlog/` (profile + config, checks, deliver). Every fix goes back into the kit or RULES.md, not just the one project. Keep his personal taste in `profiles/hasan.json`. Log each video's day-7 results so the kit can show proof. (2026-10-30, "i wanna utlize this system and be able to sell it to aisa members")
- **Publish through Zara Studio, never Blotato** (YouTube, Shorts, TikTok). Staging media in Zara is fine; every upload/public step needs his OK. Skool lessons are saved in the repo + dashboard, posted only when he says. (2026-10-21, ChatGPT know-you)
- **Endings: leave them with something to do.** Face leaves when he's done talking (no silent looking-down holds); the result fills the screen; then "Your turn" with the prompt to copy + a one-word comment ask ("Comment DONE"); then the Skool card. (2026-10-21, ChatGPT know-you v4)
- **v3 look is approved** ("TikTok ready, amazing"): Nate tutorial layout (portrait cam left, step header, framed screen, glass
  cards, count-up) for 16:9, and screen-top / face-bottom / boxed seam captions for 9:16. This is the AISA default. (2026-10-17, forgotten leads v3)
- **Always deliver both:** 16:9 for YouTube and 9:16 portrait for iPhone (Shorts, Reels, TikTok). If the main cut runs over 60 s,
  the portrait version is the 45 to 59 s story cut. (2026-10-17)
- **Hybrid filming (trial, 1 of 2 passed):** face beats (hook, problem, honest part, CTA) are read to the lens; the demo
  middle is filmed live in Cap, talking while clicking, so the reactions stay real. Muse shipped this way (2026-10-17). Use it
  again on the next demo video; it becomes the default if that one ships without a refilm. Full two-pass (whole script
  separate from the screen) was rejected: it reads as scripted and drifts off the screen.
- **Demo data, not real clients:** film demos in a demo account full of fake leads/notes. Nothing to blur, names can be zoomed.
  The OCR privacy pass is only for footage that can't be refilmed. (2026-10-17)
- **Captions on the 16:9 YouTube version too** (clean, lower third, 1 line), not just emphasis phrases. Audience is older and
  watches on phones. Supersedes "no running captions on long-form" in the style bible for AISA. (2026-10-17)
- **The opening stays tight** (hook in 3 s); "let it play" applies to the demo middle. (2026-10-17)
- **The 9:16 is a re-edit, never a crop:** hook first, under 60 s. (2026-10-17)
- **Always email Hasan anything he'll want to read later** (hasan.sharif.realtor@gmail.com, to himself only, standing OK):
  film sheets (HTML + .md attached) as soon as they're ready, and every plan, research summary or strategy recap at the
  end of the session. Plain words, ELI12, what he has to do next at the top. Also save it to GitHub and the Vault.
  (2026-10-17, "email me this shit always so i can always read the email stuff")
- **Consult until ~98% sure:** before building a new video, format or style change, ask Hasan short rounds of questions (goal, audience, the one idea, hook, what success looks like) until you're about 98% sure what he wants. Then build. Small, clear edits skip this. (2026-10-17)
- **Consult, don't yes-man:** give Hasan an honest take with a recommendation on every direction call, and push back when the
  evidence says so. Nothing becomes a default until it's been proven on a real video. (2026-10-17)
- **YouTube can run longer when it's useful; the 9:16 goes straight to the point.** On the long cut, keep good tangents and cut
  only dead air, repeats and retakes. Short = hook → the prompt/action → the result → done, no side stuff. (2026-10-17, Muse refilm,
  "youtube can stay longer and the tiktok one straight to point not all the stuff")
- **Cut moments where he sounds surprised by his own setup** (the "Allow Sparkles... oh, it's gonna write to my notes" bit), and
  never send viewers to another tool for a step the featured tool can do (cut "put it into ChatGPT/Claude"). (2026-10-17, Muse v2)
- **Brand every video the same way:** the AISA lockup slides in top right for the first 3 s (16:9), and the logo pops in on
  the end scene (both formats). Files in `presets/aisa/brand/`. Face/screen changes use `"transition": "push-blur"`. (2026-10-17, Muse v2)
- **Lead an edit with a direction memo, not just a render:** a keep/cut map of the raw (time, keep or cut, why), what worked, the
  direction, and riffs worth their own video (FILM-QUEUE candidates). (2026-10-17, Muse refilm)
- **Keep it natural.** Let the screen play and do its thing; hold on the frames that matter (results, lists, the key click) so
  they can be read; graphics only where they help show what he's doing. Don't over-cut. (2026-10-17)
- **Name the tool clearly.** Say what it is and who makes it in the first 10 seconds, and show its name on screen the first time
  (chip or lower third). v3 needs a refilm because it wasn't clear he was using Muse. (2026-10-17)

## Thumbnails

- **Story, not screenshot:** before (the mess) → teal arrow → after (the clean result) → one big readable result. Hook 1 to 3 words, one teal word. (2026-10-17, Muse finals, ChatGPT feedback in #youtube)
- **Real brand assets only.** The Muse finals had an invented ring logo and mascot. Tool logos come from `presets/aisa/thumbnails/third-party/`; no file = plain text name. (2026-10-17)
- **Vertical cover is composed separately**, never cropped from the 16:9. (2026-10-17)
- **Check the picked thumbnail before `set-meta`** (SKILL.md Release step 3). The invented Muse logo got all the way to the final. (2026-10-17)
- **Identity refs live in `presets/aisa/brand/people/`** (pro headshot for identity, hoodie frames for the AISA look). (2026-10-17)

## Audience results (one row per video, day 7; rules only after 3+ videos agree)

| Public | Video | Views | Avg view % | CTR | Likes / comments | Skool joins | Try next | Style codes |
|---|---|---|---|---|---|---|---|---|
| 2026-10-15 | Link page | | | | | | | |
| 2026-10-17 | Muse: forgotten leads (C9X2qHltpMw) | due 2026-10-24 | | | | | | AISA Tutorial v3 |

## All videos

- Never overwrite a review render. Name them `…-vN.mp4` and keep every version until Hasan picks. (2026-10-15, link page: v1 and v2 lost)
- One session owns an edit. No chains of sub-sessions messaging each other. (2026-10-15)
- Mac has 16 GB RAM and little disk: one render at a time, 1080p, draft quality first, close Studio/preview servers and browser tabs when done, delete proxies not review files. (2026-10-15)
- Face must read clearly: webcam at least 420 px in 16:9 (450 in Shorts). (2026-10-17, forgotten leads v1 → v2)
- Give results time to be read: a silent 2 to 3 s hold on any list or result the viewer must read. (2026-10-17, forgotten leads)
- Blurring a whole list kills it. Blur only what's private, word by word (first letter of names, area code + last 2 digits of phones, first 2 letters + domain of emails). Nothing needs blurring before private data appears. (2026-10-17, forgotten leads)
- Order the explanation simply: hook → set-up step → the one prompt/action → the result → honest part → CTA. (2026-10-17, forgotten leads)
- Hand-placed zooms still beat auto zooms on still screens. Use auto as a first pass, then fix by eye. (2026-10-15, link page v3 vs v4/v5)
- Screen tutorials: a "silence" can be the screen doing the work (AI building, page loading). Check the screen before cutting a pause; speed it up instead of cutting if the result matters. The mistake finder also groups whole steps as "retakes" (link page c015 wanted 72 s including a real step). Read every proposal against the screen. (2026-10-17, smoke test)
- Cut swearing and "let's try again" / "take two" lines even when the finder keeps them. (2026-10-17, smoke test)
- Highlight boxes on a page that scrolls drift off their text. Clip every highlight to its own shot, and drop the box (use a card) when the page moves. (2026-10-17, forgotten leads v3)
- A mix with only a limiter came out at -15.5 LUFS with +0.1 dBTP. Always master on the encoded file with `studio/tools/master_audio.py`, then measure again. (2026-10-17, forgotten leads v3)
- HyperFrames swaps Avenir Next for a similar sans in renders. Fine for now; bundle a font file if Hasan wants an exact font. (2026-10-17)
- Latest correction wins. Never invent a reason for a rejection; ask or offer options. (2026-10, house tours)

## First full run review (forgotten leads v3, 2026-10-17, before Hasan's verdict)

What worked: tutorial layout and graphics from one build script; lint → snapshots → render caught every visual bug before the
full render; 98 s at 1080p rendered in 95 s (685 MB, 3 workers); the re-transcribe check and frame-matched sync check gave real proof.

What was weak, and the rule now:
- Reused v2's hand-made plan, so the new cut tools barely mattered (1.2 s trimmed). Next video: start from the raw Cap file and let
  `cut-silences` + `cut-mistakes` + the transcript propose the story, then check it against the film sheet.
- Screens shown at 1.0x zoom for more than ~2 s read as empty or unreadable (0:12 blank chat, 1:12 tiny call list). On text screens
  hold at 1.4x or more on the part being talked about; on a blank screen cut to the face or a card.
- The Short upscales a 720p webcam to 1080 wide, so the face is soft. Film the camera at 1080p or higher (Cap camera settings).
- Short captions broke mid-phrase ("SITTING IN MY"). Never end a caption chunk on a small word (my, the, a, to, in, of, and, I).
- Re-transcribing the render found a stumble the raw transcript hid ("you may have, might have"). Diff the render transcript
  for repeated words, not just missing ones, and cut them.
- Snapshots every highlight at its midpoint before rendering: two of 13 boxes were wrong. This is now automatic (`highlight-times.txt`).
- Audio mastering was a separate manual step and missed the target first. It now runs inside the build.

## Hybrid trial run (Muse refilm, 2026-10-17, before Hasan's verdict)

- Privacy checks must be frame-exact. OCR every 0.5 s missed a 2-frame flash of Muse's Chats sidebar (real chat titles) at a
  shot start. Check every kept frame and every crossfade handle (`studio/tools/frame-check/frame_check.py`:
  brightness of the sidebar area, closed ~36, open ~72), then OCR. Demo notes don't stop the app's own UI from leaking.
- Check the first and last 0.5 s of every demo shot for window switches; offset the shot's video (`"v"`) instead of
  cutting words. Two glitches came from this (him clicking to Notes, the sidebar closing).
- When he films the demo out of the sheet's order, the assembler's demo anchors are useless (it made two guessed blocks).
  Build the demo plan by hand from the full transcript + a contact sheet every 6 s. Face-beat matching worked (0.92 to 1.00).
- The mistake finder only flags stutters and retakes. It missed every off-topic detour (referral pitch, asides to Claude, his
  wife). Read the whole transcript against the one idea; that's where most of the cutting is.
- Cut any scripted claim the footage contradicts. "It found them in about a minute" was cut; the demo took ~3 min.
- Cards on full-frame face shots need their own layer above the face (`facecard`, top left, off the mouth). Short captions
  over 19 characters shrink to fit (one ran edge to edge).

## Freestyle Cap + API key on screen (Higgsfield v1, 2026-10-27, before Hasan's verdict)

- A real API key on screen needs a frame-exact check. OCR every 0.25 to 0.5 s missed a TextEdit window being dragged: the full key was readable for ~0.25 s in the render. Scan every used frame (`video-projects/higgsfield-api/tools/check_render.py --step 0.1`, and every frame around anything that moves), and put a fixed box over the whole path a secret-holding window moves through. (2026-10-27)
- OCR-driven blur boxes lag a scroll by up to one sample. Keep the carry window short (±0.3 s at 4 fps) or the blur sits on harmless text after the scroll; use a wide fixed box when a secret scrolls. Wrapped tails of long IDs (billing transaction IDs) slip past a 6-character hex rule: box the whole column. (2026-10-27)
- Start demo shots a few frames away from a scroll or window switch: two leaks sat 0.1 s outside a shot's edge. (2026-10-27)
- No film sheet: build the story from the full transcript + a 20 s contact sheet, and cut asides about other people (a friend's Facebook, a phone call) without asking twice. (2026-10-27)
- ElevenLabs can run out of credits (212 left on 2026-10-27). Fallback: mlx-whisper large-v3-turbo under /opt/homebrew/bin/python3.14 (the only Python with it installed); merge "Higgs"+"field" and "$1"+".96" tokens before captions. (2026-10-27)

## Story team on a freestyle recording (Higgsfield v2, 2026-10-27, Hasan: "shits confusing")

- Check the story before anything renders: maker and checker are separate agents, and the checker reads the kept words, never the maker's labels. (2026-10-27)
- If the key beats (hook, what it is, the fail, the money, your turn) have no spoken line in the raw, ask for a short talking script; don't patch with 5 pickups and ~25 cards. Cards carrying the story reads as a slideshow. (2026-10-27, Higgsfield v2)
- Raw order is not story order, but a beat stitched from 4+ fragments of different minutes is a sign to refilm that part. (2026-10-27)
- A rough cut shown to Hasan includes his face cam and the clips' own sound. Screen-only with silent stretches looked "cooked". (2026-10-27)
- Before filming a demo that spends credits, put the cost and the result into words on camera. Those lines were missing and couldn't be re-run. (2026-10-27)

## Filming (put these on every film sheet)

- Webcam at 1080p or higher. The 720p camera goes soft in Shorts. (2026-10-17, forgotten leads v3) Still 720p on the refilm (both the face cam and the Cap
  webcam), so check the resolution in Cap before pressing record. Full-portrait face shots in the Short were blown up 2.7x.
- Close the app's chat/history sidebar before recording, and keep it closed. (2026-10-17, Muse refilm)
- No side pitches mid-demo (the referral code took 2 minutes). Film those as their own Short. (2026-10-17, Muse refilm)
- Say the step out loud as you start it ("Step 3, the prompt"), in the sheet's order. The editor lines the demo up by it. (2026-10-17, Muse refilm)

- Keep the first two lines short enough to say from memory. The link-page opening took 6 takes. (2026-10-15)
- Film every step the lesson promises. A card standing in for a missing step looks weak. (2026-10-15)
- During AI waits, pause Cap or say a planned "while it builds" line. (2026-10-15)
- Say button names out loud as you click (helps auto-zoom find them). (2026-10-15)
- Tidy the background on the webcam side. (2026-10-15)
- Test AI demos off camera first; keep a fallback. (2026-10-15)
- Camera right above the app window, glance at the screen when reacting. Eye line can't be fixed after. (2026-10-17, forgotten leads)
- "Pause and repeat" on stumbles works. The edit keeps the last clean take. (2026-10-15)

## Course in a video (ChatGPT guide Part 1, 2026-10-19, before Hasan's verdict)

- One-Mac filming works off the studio strip (`tools/teleprompter/make_studio.py`): every line on a card, every click a gold DO card. The hooks-only prompter gave a 3-min video because Hasan read only the prompter. (2026-10-19)
- Test every DO card off camera before recording: ch 3 lost 3+ min hunting for Settings → Personalization. (2026-10-19)
- Pause Cap before switching apps: Window mode recorded his Claude window (project names) when he switched mid-take. (2026-10-19)
- Rough cut first (`tools/rough-cut/`), polish after Hasan approves the story. 31 min raw → 17 min rough. (2026-10-19)
- Don't read ChatGPT's answers out loud on camera: hold the answer on screen, say one line about it. (2026-10-19)
- A demo must match the chapter's point: ch 3 says "instructions and memory are different", then pasted memory into instructions. (2026-10-19)

## Phone face + older Cap demo (ChatGPT "not getting dumb" v1, 2026-10-21, Hasan: "this is cool, it worked out pretty good")

- A long face-only read can be split into short videos: the 3 min where he explains one idea + a Cap demo of that idea filmed on another day = a 2.5-min video, no refilm. (2026-10-21)
- iPhone teleprompter footage is HEVC stored 1080x1920 with a -90 rotation. Pre-rotate and trim it into `src/face-clip.mp4` (and shift the transcript) before planning, or the face crop reads the wrong size and cuts off his eyes. (2026-10-21)
- ChatGPT's screen is taller than Muse's: prompt cards need a smaller panel (PX 560, PY 40, PW 1208) or they fall off the bottom. Check the zoom on dialogs (rename) by snapshot. (2026-10-21)
- build_v3 has no tick checklist and no sound effects yet. Don't tell Hasan a trial is "in" until a frame shows it. (2026-10-21)
- Freestyle beats reading: his best minutes are unscripted (brain dump, brand-manager project). Plan for freestyle on the phone, then a short Cap demo that matches what he said. (2026-10-21)
- Two outfits (phone take vs Cap cam) show in one video. Fine for v1; on refilms, wear the same top for both. (2026-10-21)

## No-screen video from a phone take + HTML mock (ChatGPT "make it know you" v4, 2026-10-21, Hasan: "mock works great it gets point across")

- No screen recording? An animated HTML mock of the app (voice memo, copy-it prompt card, chat typing in sync with his words, an answer labelled "SAMPLE ANSWER · MADE UP") carries a screen tutorial. Code: `video-projects/chatgpt-know-you/mock.py`. (2026-10-21)
- Typed text in a mock: about 1 s per phrase, never letter-by-letter at speaking pace. v1 dragged; v2 typed 2x faster. (2026-10-21)
- Silent "hold" segments (`whole: true`) hide sighs and "ah"s. Scan the audio level of every hold before rendering, not after Hasan hears it (he caught the 2:19 sigh). (2026-10-21)
- Ending that works: after the last real line, take his face off, let the app answer fill the screen, then "Your turn" + the prompt + a one-word comment ask ("Comment DONE"), then the Skool card. People won't post blind spots publicly; one word they will. (2026-10-21)
- Decide "one path or two" before building prompt cards. Two prompts on screen read as two required steps; viewers (and Hasan) got confused. Say which is the main step and which is the check. (2026-10-21)
- Whisper invents words over a music-only tail ("Bye.", "connect and connect"). Ignore the tail in the transcript diff; check those seconds by audio level instead. (2026-10-21)
- Skool lesson titles: about 50 characters max (55 got a 422). Keep `pipeline.json` at indent=2, ensure_ascii=False (indent=1 made a 6000-line diff). (2026-10-21)

## House tours

- Different bold house/tech-house track per property; auditions before the full timeline. (2026-10, Kalra + Tim)
- One intro take only. No open-house date. No forced transitions. No freeze tails. (2026-10, Kalra + Tim)
- Cover text inside y 240 to 1680 so the profile grid doesn't clip it. (2026-10, Kalra cover)
- Keep permission state in records, never burned into the video (no "PRIVATE PREVIEW" badge). (2026-10, Tim v3)

## Realtor vlog (day-in-the-life + new build launch; Rohit Homes Dean's Court v7, Hasan: "its perfect")

- Recipe that shipped: hook = flash-forward (event clip → exterior render → kitchen render) with "7 DAYS BEFORE THE PUBLIC", location chip and a "from $price" sticker at ~1.6 s; then the day in order (getting ready → side quest → event) → next-morning office explainer → price card → one tip (GST) → "Comment <WORD>" → "edited 100% by Claude". Project: `video-projects/rohit-homes-vlog/` (edl.json + sheets/prepass.py + build.py). (2026-10-30)
- Keep the human, funny bits (Dollarama side quest, "my favourite store", super-gluing shoes, "filming in public is awkward"). Cut car footage and life-advice tangents (steroids / new city): they slow the road to the offer. (2026-10-30)
- Reach the offer fast: prices and the selling point (location) belong on screen, with roll-up numbers that land on the exact price. Show prices only with the builder's OK. (2026-10-30)
- Never use a clip where he feels he looks bad (the white-shirt change). If unsure about a body/outfit shot, ask. (2026-10-30, "i jsut feel insecure")
- Cut his wife from every shot; she doesn't want to be on camera. Keep out spoken addresses, plates, commission/bonus talk and criticism of named agents. (2026-10-30)
- Keep "Claude edited this whole thing" at the very end, after the CTA: it starts "how did you do this" comments for AISA without stealing the main ask. (2026-10-30)
- Renderings always carry "Artist rendering, conceptual. Features may change." Price cards carry "*Select homes. Prices incl. net GST, subject to change." plus any tenure note (prepaid leasehold). (2026-10-30)
- Hook flash check: step a frame every 0.1 s through the first 5 s; any shot under 0.35 s gets merged into its neighbour. Cut-in cache files are named by content, never by index (a reorder showed the wrong shot). (2026-10-30, "one scene im in for a half miliescond")
- Snapshot every new full-video effect (zoom, blur) at 3 points far apart: a wrapper tween can leak to the whole video. (2026-10-30)
- Make the next one with `studio/tools/realtor-vlog` (README = the recipe, one vlog.json per video). Segment cache is keyed by content now: v7's folder had two stale pieces cut before the EDL changed, so the video didn't match its own plan. (2026-10-30)
- Big footage drops (many clips over days): run `studio/tools/clip-library` first (`ingest --dry-run`, `ingest`, `tag`), then pick shots from `video-projects/ig-library/index.html`. One file at a time, raw moved once and made read-only, GPS places only from `places.json` (never invent addresses). (2026-10-31)

## Realtor ad (paid; Dean's Court v2, Hasan: "holy shit i love it")

- Answer every buyer doubt in order: price shock → where (map) → builder → garage → prices → monthly + condo fees → "Not ready yet?" (pre-sale) → rate cap → GST → tap → end card. Kit: `studio/tools/realtor-ad/`, rules in its RULES.md. (2026-10-30)
- His face carries the ad: selfie hook, "Not ready yet?" and CTA; voice-over for the rest. One session = 30 s + 50 s x 4 openers x 2 formats. (2026-10-30, "have me in there")
- v1 map was too fast: one landmark at a time, route draws on, distance pill, building glows. Real OSM 3D city (fly3d.js) beat the flat map. (2026-10-30, "better view what is happening on the map")
- Geocode the streets around the block; the search pin was 900 m off. New neighbourhoods are barely in OSM: light the boundary, never invent buildings. (2026-10-30)
- Meta Housing: no "who you are" copy (job, student, renter). Place, price and landmarks target instead. GST: "you may get it back" until the builder confirms net-GST pricing (the vlog's price card says prices include net GST). (2026-10-30)
- Read every line in one memo with 2 s pauses; `takes.py` splits and keeps the last clean take. Selfie clips keep a 0.35 s lead-in so lips stay in sync when the picture starts before the voice. (2026-10-30)
- Disk full (1.6 GB free) failed the 3-worker render; 1 worker streams with no frame cache. `render.sh` checks free space. (2026-10-30)

## AI skit reel (Higgsfield personality reel; SOLD → after party, Hasan: "its fucking perfect")

- Recipe that shipped: two 15 s Higgsfield clips in the same outfit, joined with a 0.8 s fade, plus 3 text cards that tell the story: setup ("WHEN THE HOUSE FINALLY SELLS") → bridge at the fade ("MEANWHILE... THE AFTER PARTY") → end card that pays off the joke as the ask ("LIST WITH ME / THE AFTER PARTY'S ON ME"). Project: `video-projects/higgsfield-sold-dance/`. (2026-10-30)
- **Measure where the face is before placing text** (`tools/face-boxes`). AI clips keep his face high (13-32% of the height in the soccer clip), so the "upper third" rule put the hook and progress dots on his face in 53 frames ("look how it covers my face"). Put text in the free space (the grass below him), run `face_check.py`, and keep the Higgsfield look: cutouts, no boxes, no dots. AI skits are one persona (the disco-suit realtor): call back the last one ("after party's still on me") and name Calgary · Saskatoon. (2026-11-06, AI soccer reel v4)
- A jump between two AI scenes needs a text bridge, or sound-off viewers read it as random. Use "Meanwhile..." rather than "Part 1": Part 1 promises a Part 2. (2026-10-30)
- Text cards are cutouts: no box, white Futura Condensed ExtraBold, soft blurred shadow, medium size (~54–62 px on 720 wide), in the upper third, never over a face. Check the last second too: the subject moves into the text. (2026-10-30, "just text cutouts no background ... not too big")
- Write the caption for what the viewer sees, not the backstory. Use well-known jokes ("Turkey hair transplant") over private ones ("minoxidil"). One hair joke, not two. (2026-10-30)
- Real people in an AI skit: confirm who they are (Uncle Mahfuz, not "future me") and get their OK before it goes on the realtor account. (2026-10-28)
- "List with me" / "DM me" makes it advertising: brokerage goes in the caption ("Hasan Sharif · eXp Realty"), not burned into the video. Keep "Made with AI (Higgsfield + Claude Code). Not a real listing." Drop "MCP"; nobody outside tech knows it. (2026-10-30)
- A skit on the realtor account is still advertising, even as a joke: removing one line doesn't change that. Brokerage stays in the caption; in SK, SREC Bylaw 729 wants broker approval before publication. Send eXp the video + caption before it posts, or check if they give a blanket OK for social. (2026-10-31, SOLD reel)
- Cover: build it from real frames of the video, not the Higgsfield logo. Hasan adds "AI skit" on the cover himself. (2026-10-30)

## Reel series (daily IG reels; `tools/reel-series/`, before Hasan's verdict)

- Hasan wants a system that prints reels on repeat: one clip + one line in, checked reel + caption out. Formats get built in order (text-wall → spot → 3D-map explainer → tour → POV one-liner), and each one is proven on a real post before the next. Compare every new reel to his last posts' numbers. (2026-10-31, "build a systme we can just print on repeat")
- Measured from 953 reels by 6 AB/SK realtors (Vault `EDIT-TEARDOWN.md`): frame 1 carries the hook text at 0.0 s. Text sits between 8% and 75% of the height. Winners are 6-35 s; Hasan's own run 45-160 s at a median of ~330 views. His best topic is suite income (1,044 / 942). (2026-10-31)
- Text-wall layout: title and list are fitted to one line each in the browser (`fitText`), never by guessing character widths. The first guess wrapped the title into the list (v2). Measure a row by its children's width, not `scrollWidth` (v3 shrank every row to the minimum). (2026-10-31, test reel)
- Every reel with a CTA is advertising: brokerage line in the caption (`deliver` adds it). SK posts need broker approval per the SREC rule above. Other agents' listings (format 4) need the listing agent's written OK and a "Listed by NAME, BROKERAGE" credit. (2026-10-31)
- Brad McCallum: copy the first-second stunt and kinetic hook text, not his budget. His recent content targets agents. (2026-10-31, Hasan: "becareful w/ brad")

## Vibe reels (2026-11-01, trial; vibe menu `video-projects/ig-library/vibes.html`, Vault `RESET-2026-11-01.md`)
- Hasan rejected all 6 topic-first plans: "none of these stories really work… more vibes we are missing". Why (he agreed): each started with a point and used clips as proof; long, talky, the pretty and funny moments got cut. New shape to test: one mood, the best-looking shots, one line on frame 1, 8-20 s, cut on the music's bars, no lesson.
- Pushback kept on file: pure vibes (pretty b-roll + song) is Angela's shape (median 14-350 views). Winners are one mood **plus one sharp line** (Ali 27k, Scott 22k).
- **The line must match what the footage shows.** "Everyone said Calgary is dead after 5" over empty night streets argued against itself. Hasan: "calgary doesnt look packed at all… def not gonna get posted" (after-dark v4). He liked the editing. A "busy/lively" claim needs crowds on screen; empty footage gets a calm/solo line instead. (2026-11-01)
- Pho v1 (music only, 20 s): "best one so far… quick n easy" but "i dont like how im staring at the camera eating in a weird way, i wanted to be nonchalant", "doesnt scream beltline calgary pho restaurant". Rules: no eye-contact eating shots; pick moments where he's looking at the food or around. Name the place on frame 1 (eyebrow "Beltline · Calgary", verified address on file) and show where it's made (kitchen, menu). His own short lines ("We are at Pho Daddy", "delicious delicious food, yum yum yum") make it feel like him, so music-only is not the default for spots. (2026-11-01)
- Sunday v1: "doesnt even say bowness". Every vibe reel names the place on screen (Photos place name, not a guess). No talking is fine for scenery. (2026-11-01)
- "is this the best we can do?" Honest answer on file: the shot log judges shots from text, so it misses mood; the Oct 31 batch has few wide establishing shots (busy streets, signs, crowds). Next batch needs a short film list per place: sign, street wide, inside, the thing being made, him doing it (not looking at the lens), one line to camera. (2026-11-01)
- Pho v2: "pho v2 is dope". It becomes the food-review recipe (Calgary spots) once the voice-over version is approved. (2026-11-01)
- **Watch the footage, not the shot log.** "we gotta watch the actual videos… thats why youre not picking it up". Watching the Beltline evening at 1 frame/s found the 4.8 s walk-in clip (line at the counter, full tables) that proves "packed"; the text log had rated it q2-3. Tool: `studio/tools/clip-library/watch.py` (sheets + motion/loudness per second). Curate from watch sheets; the shot log is only an index. (2026-11-01)
- He wants more aggressive cuts "that make sense to showcase the busy… hit ppls tiktok brains": 1 s cuts on the beat through arrival → inside → kitchen → food; slow down only for the hero shot and his lines. (2026-11-01)
- Pho v3: "chops up a little too fast". Food reels: 1.5-3 s shots, 1 s only for the walk-in flurry; with his voice-over, cut on his sentence breaks. Spot reels run 25-30 s. (2026-11-01)
- No borrowed photos (Google/Yelp/IG reviews, the restaurant's site) without written permission. Premium visuals come from our own kit: 3D map fly-in to the spot (`video-projects/pho-map/`, realtor-ad map engine, OSM credit on screen) and the menu rebuilt as an `lx_list` glass card (names read from his own menu-board footage). Staff faces: use a still of the menu instead of the live clip. (2026-11-01, pho v5)
- One reel = one place. The Cochrane haunted hayloft is its own reel, not part of the pho reel. (2026-11-01)
- He's happy to record background voice-over to make clips make sense: "im ok to film some background talk we can put over any clip". (2026-11-01)
- Sound: licensed clean music he can't get in trouble for, or a trending IG song he adds in-app. Text: clean Didot for now (he also likes Tahoma). (2026-11-01)
- Kit: `beats.py` finds a track's BPM (check it by the loudness pattern too: soft tracks fool it). `lx_title` `frame1` sets the hook at 0.0 s. Render remuxes `assets/mix.m4a` when HyperFrames drifts (music-only reels came out 6 dB quiet). Empty SFX lists no longer crash the mix.
- **Car thoughts** (weekly deadpan car-selfie series, ep 1 approved 2026-11-01, `video-projects/car-thoughts-01/`). v4 (7 s) cut the "six billion" line as unsourced, which left "I can't even count to a billion" with nothing to answer. Hasan: "so fucking short… does that really make sense?" Rule: **never cut the setup a punchline answers.** Check a "fact" before cutting it. Whisper heard "finance"; it was Binance's $6.3B hack (CNBC/CNN, Oct 29), which checks out. On-screen source chip, caption credits the source. He approved the full script (v7, 15 s: question → "other question… six billion dollars" → billion line → still with "How much does it take? Tell me below."). (2026-11-01)
- One-liner reels end on a question back to the viewer: the line is the comment bait. His caption angle came from him (gear myth: "you really don't need anything", "do the basics perfectly", his MMA coach). Ask him for his take on the topic before writing the caption. Drop hustle hashtags (#Entrepreneur). (2026-11-01)
- Whisper word times stretch across pauses ("i" 22.50-23.86, "but" 11.90-13.10). Cutting inside a pause drops a word you hear or captions one you don't. Find joins by the loudness per 50 ms, fix the time in the project's transcript copy, and trust the re-transcribe in `check`. Kit todo: `lx_title frame1` still fades its shade in from 0, so frame 1 has no shade (workaround: `#hook .lxshade{opacity:1 !important}` in `css_extra`). (2026-11-01)
- **Haunted Hayloft (Cochrane), v4 approved "yes its scary lets do it".** v2 wasn't scary because it opened at home smiling, used party techno, cut every shot on the bar (no build), had the night lift brightening the dark, no sound design, and a friendly realtor ending. v3 fixed it: open on the scariest place ("Don't go in / alone."), drone + heartbeat, long creeps then hits, picture darkened with grain, ending on black. Scary needs a jump moment: next haunt, film a dark corridor walk-in and his reaction to an actor. Name and tag the organisers (verified on their site). (2026-11-01)
- Sunday by the Bow v3 approved ("v3 way better honestly"): 24 s, 6 shots on 9 bars, hook "People move here for the jobs.", his one line unmuted, end "They stay for Sundays like this." He wants a longer "Living in Bowness" (~45 s, map, benefits, his voice-over) as the start of a NW Calgary series. (2026-11-01)
- Track every reel in Vault `ig-reel-library/POST-LOG.md` (calendar, state, format, day 7). One post per day: check it and Zara before scheduling. (2026-11-01, "so i can basically post every single day")

## Luxe motion (2026-11-01, trial; `style-library/03-luxe-motion/`)
- Premium = one ease per role: snapSettle/softLand in, accelExit out, cruise for drifts and counters, glide for camera. No bounce, spin or letter-by-letter.
- Frame 1 is the thumbnail: something lit and readable at 0.0 s, never a fade up from black.
- No dead frames: holds keep a ~0.5%/s push or a 3 px drift.
- Numbers step (not ease) and land on the real figure.
- A gold label on cream needs a shade behind it. `text-shadow` on gold gradient text turns muddy; use `drop-shadow`.
- Grain and vignette go in ffmpeg (`motion-finish/finish.sh`), not the page; vignette in forward mode only.
- Real motion blur (`shutter.sh`) on finals only, ~8x render time.
- Code from noncommercial repos (video-talkcraft) is ideas only.
- At most one `lx_push` per ~10 s, never next to a snap zoom. A light-sweep label on a dark night shot can read too faint: check it on the frame sheet (Pho Daddy luxe v1).
- "Some clips are still harsh" (Hasan, 2026-11-01), causes found: copied AAC pieces clicked at every join, per-clip loudnorm pumped short clips, dark night selfies went in near-black, two jump cuts were 1.4-1.5 s. All fixed in `prepass` (smoothing pass, on by default). Clicks at joins measured 0.012 → 0.002 avg. Night lift capped at gamma 1.15 so night still reads as night.
- End card: "Comment WORD 👇" must stay on one line (kit fixed 2026-11-01).
- `lx_*` blocks stay trial until Hasan approves a real video that uses them (Halloween + Pho Daddy luxe before/after sent 2026-11-01). Next: Dean's Court ad v3 on approved v2 (lx_price, lx_push, finish, shutter), side by side with v2.

## Publishing

- The Skool resource the CTA points to must be live before the video is. (2026-10-15)
- Log a publish only after reading it back live. Keep delivered / staged / owner-reported / verified / results as separate states. (2026-10)
- Never log signed upload URLs or keys. (2026-10, Kalra)
- Zara media limit is 100 MiB: export a post copy (x264 5.2 Mbps, faststart, audio copied; check SSIM ≥ 0.99 vs master; grain, foliage and bright-sky reels land at 0.97-0.988, so if the master is under 100 MiB upload the master instead) before saving. Local files go in through `zara_save_local_social_media`. (2026-10-30, Dean's Court)
- Reel covers: **always** attach one, programmatically (Hasan: "always add a cover photo so it looks premium"; he won't open Zara). Premium cover from Codex image_gen via `/codex-handoff` (`studio/tools/reel-cover/CODEX-COVER-BRIEF.md`), finished with `make_cover.py`, set as the post's `thumbnailMediaId` before approval. Cover gate: always ask "Approve this cover?" (or "premium or quick?" if none yet) with the Reel; no approve/schedule until he says yes. Zara sends it to Instagram (`cover_url`) and Facebook. IG can't change a cover after posting. Live in Zara since 2026-11-04 (version c30256cd). The first covered Reel is the real check: look at it on IG, and fall back to IG app → Edit → Edit cover if it's wrong. Zara still can't send a collab invite: Hasan adds the collaborator himself. Say this before he approves. (2026-11-04)
- Covers: ChatGPT from real frames + COVER-PROMPT.md worked first try (Hasan's face, rendering behind, exact text). Proof the 3:4 grid and 4:5 crops before posting. (2026-10-30, Dean's Court)
- Captions tag the builder's verified @handle on IG (web search, then confirm the account), plain name on FB. Every fact in the caption is from the builder's brochure or disclosure. (2026-10-30, Dean's Court)
- Publish through Zara Studio. Zara can show `receipt_mismatch` / "uncertain" while the post actually went live (YouTube 2026-10-21, Instagram Reel 2026-10-30): ask Hasan to check the platform before retrying, never create a second post.
- After a release, fix wording with the tools that exist: `update_description.py` (YouTube, description only), `skool_companion.py swap` with `body_paragraphs` (Skool page). Skool announcement posts have no edit tool yet: give Hasan the text. (2026-10-21)
- Zara flow that worked first try (2026-10-30, SOLD reel): `zara_save_local_social_media` (exact file) → `zara_update_post` (mediaIds + caption; `scheduledAt` with the offset, e.g. `2026-10-31T11:00:00-06:00` for Calgary) → `zara_get_approval_preview` → `zara_approve_post` (hash + asset sha256 + visual OK) → `zara_schedule_posts`. Read back the delivery as "scheduled".
- Editing a scheduled Zara post cancels its delivery and clears approval: re-approve and re-schedule in the same go, and tell Hasan. Show him any caption change as saved in Zara, not just in chat. (2026-10-30)
- Real estate business in Zara is `America/Edmonton`; Hasan's own clock is Regina. Say both ("11 a.m. Calgary, noon your time"). (2026-10-30)
- Confirm the day, not just the time, before scheduling. "Aim for 10pm" meant tomorrow (Car thoughts, cancelled at 21:40, nothing posted). Only @nasahctus Instagram is connected for real estate in Zara (no Facebook). Zara labels 04:00 UTC as "10:00 p.m." for the Edmonton business, and that is right: **Alberta stayed on UTC-6 on Nov 1, 2026 ("Alberta Time", permanent), so Calgary = Regina all year** (https://www.alberta.ca/albertas-new-time-system-abt). The old "really 9 pm Calgary" note was wrong. (2026-11-01, corrected 11-04)

- **"Calgary words I had to Google" locked (2026-11-03, "yes this is the vibes lets lock in this recipe").** One word per reel, 7 beats, a cut per beat, ending on what it means when you buy here + "Next: …". Recipe `studio/playbooks/recipes/reel-calgary-word/`. Why: "What Calgary locals mean by…" felt fake ("im not realyl a calgary local… how does this help someone?") and "YYC = Calgary" taught nothing. Lines must be useful to a mover, and the footage must show the line.
- **Calgary words No. 02 Quadrants (2026-11-03), scheduled Tue 11-10 6 pm Calgary.** Hasan: "ideally if we had the motion thing to show the calgary city and then show the 4 quadrants… then its approved". A drawn cross wasn't enough: the real city outline (OSM relation 3227127, Bow River 9631291) drawing in, then the dividers, then labels, is what sold it. OSM data needs "© OpenStreetMap" on screen (ODbL). Generator + data: `video-projects/calgary-words-02-quadrants/map/`.
- Check a "proof" example before building on it: "16 Ave NW vs 16 Ave NE" is one continuous road, so it proves nothing; "10 Street is in all four quadrants" (OSM Nominatim) does.
- Scan every house shot for a readable house number before posting (IMG_6230 showed "2522" as the camera panned: swapped the shot, a blur won't hold on a moving camera).
- Hasan's iCloud Photos holds ~2,100 Calgary-GPS videos (most not in ig-library). `osxphotos query --only-movies --json` (sandbox off), filter by GPS/portrait/labels, export only picked UUIDs. Check the Vault `USED-CLIPS.md` ledger before reusing a clip and add every clip you use. "get more clips of me not just all stock footage".
- Post window: evenings after work, 4-7 pm (Hasan 11-03: "it should always be in evening… after work"). Calgary words = Tuesday; 01:00 UTC = 7 pm in Calgary and Regina (same clock since Nov 1, 2026). Hasan to confirm 6 or 7 pm.
- **Calgary words No. 03 Deerfoot (2026-11-04), scheduled Tue 11-17 6 pm Calgary.** Hasan: "approved for that schedule posting" on v2. Real OSM route (202 "Deerfoot Trail" ways, both carriageways averaged) drawing north to south over the city outline; 6 of 7 shots his own. v1 text sat on his face in the rear-view mirror: check where his face is before placing text.
- osxphotos export into a folder that already has `.osxphotos_export.db` asks "continue? y/N" and silently aborts in the background: always pass `--update` and `< /dev/null`. When it still says "Skipping missing original", a plain AppleScript export per UUID downloaded fine: `osascript -e 'tell application "Photos" to export {media item id "<UUID>/L0/001"} to (POSIX file "<dir>") with using originals'` (sandbox off). Photos serves one export at a time: two sessions exporting at once both stall. (2026-11-04)
- Overpass timed out again (11-03, 11-04). Nominatim `search?q=<road>, Calgary&dedupe=0&polygon_geojson=1` paged with `exclude_place_ids` returns every named way. (2026-11-04)
- make-bg.sh: output `-t` cut each part 1-2 frames short (bg 22.07 s); `-frames:v round(t*30)` gives exact cuts. (2026-11-04)
- **"AI advice" Sunday series locked (2026-11-04, "i think we got this formula locked in so thats a month of content").** 6 parts (body, money, people, mind, work, life). Hook names "Claude Opus 5.5" with the Claude logo + "Part X of 6", one bar (~2 s) per advice line, ends on a follow line (not "Part 2 Sunday": "follow for more… calgary content would feel more natural"). Template + recipe: `studio/tools/reel-series/ai-advice-template/`, `AI-ADVICE-RECIPE.md`. Parts 1-2 scheduled Sun 11-08 and 11-15, 6 pm Regina.
- Sunday sound is Deep Urban (124 BPM), Tuesday Calgary words keeps its own track: never swap them (Hasan: "sunday sound needs to be different form the one im posting on tuesday"). He wanted "catchy deep house". Cut every shot on the beat grid (`make-bg.sh`, exact `-frames:v`).
- Stock-only parts failed: "this shit is whack we gotta have more clips of me". Search his whole iCloud Photos (`osxphotos query --only-movies --person "Hasan Sharif"`) before Pexels; most shots must be him. Clips can be reused across @nasahctus but log them in `USED-CLIPS.md` and avoid repeats.
- Build one part at a time and wait for his yes ("do it in phases like video at a time"). Building all six at once before the formula was proven wasted a round.
- Never post wedding/marriage footage (IMG_0447 looked fine by its Apple caption but was his wedding). Keep his wife to 1-2 brief shots. Apple captions mislabel clips ("holding a baby" was a mic): look at the frame before using it.
- Text never sits on his face: a `low` third option and `HOOK_AT_TOP` for selfie hooks. Blur a burned-in caption instead of cropping (cropping pushed his face out).
- HyperFrames render audio comes out ~3.5 dB quiet and the Deep Urban master clips: music -6 dB, loudnorm -14, alimiter 0.7, then `finish.sh` re-lays `assets/mix.m4a`.
- Zara: auto mode blocked `create_post` until Hasan named the time himself ("6pm for both is fine"). Get the exact day + time in his words before booking. When zara-studio drops (ENOTFOUND), only Hasan can reconnect it; save media and book later. (2026-11-04)
- **@nasahctus board in Video Studio (2026-11-04).** Hasan: "everything i need… drag and drop… see past clips videos and frames… clean apple like way", MVP first. Switch "@nasahctus" at http://127.0.0.1:4747: Weeks (drag posts between days; Zara-booked posts locked), Series, Clips (library + USED-CLIPS ledger), post drawer (cuts, frame sheets, caption, notes, "copy for Claude"). Data `studio/ig/board.json`; Zara status `studio/ig/zara-snapshot.json` (refresh it with zara_list_posts when you schedule anything). Code `studio/dashboard/ig.py` + `static/ig.js`. Instagram views/likes: Zara has no insights permission yet (unknown, not zero).
- **Clock fix (2026-11-04):** Alberta stays on UTC-6 year-round since Nov 1, 2026 (Mac tz data: America/Edmonton = CST in Nov 2026). Calgary time = Regina time, and Zara's labels are correct. This replaces the older notes here that say Calgary is UTC-7 / Zara mislabels after DST. Schedule with `-06:00`.
- **iCloud clip index (2026-11-04).** All 2,916 iCloud videos (Calgary GPS + no-GPS clips of Hasan) are sorted at http://127.0.0.1:4747/photos (Video Studio sidebar "iCloud clips"), with no downloads: osxphotos metadata + on-disk Photos thumbnails, OSM community outlines, Sonnet first pass, then an Opus review with context (time order, reference faces, Apple places/speech/source, reel log), which changed ~600 tags. Hasan's own review (tags, ★, never-use, notes) saves to `photos-index-data/reviews.json` and wins. The woman pass 1 called "wife" was a different person Hasan never wants shown: never trust a "wife" guess without his reference photos. Search this index before exporting anything. How-to: `studio/tools/clip-library/README.md`.
