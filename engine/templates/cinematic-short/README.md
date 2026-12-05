# Cinematic short

The edit step of the `cinematic-short` skill (SHORT-FACTORY): a JSON timeline of generated shots in, a 1080x1920 30fps
short out at -14 LUFS / true peak about -2 dBTP. It is the ContentSkills port of the box short-template
(`/workspace/video-kit/short-template/render.py`).

```sh
npm run template cinematic-short my-short.json my-short   # -> projects/my-short/out/cut.mp4, cut.report.json, gate-d/
python3 templates/cinematic-short/render.py my-short.json --check          # validate only, no render
python3 templates/cinematic-short/render.py --loudness-only in.mp4 out.mp4  # the separate loudness pass alone
python3 templates/cinematic-short/gate_d.py out/cut.mp4 --shortpack short.json
python3 -m unittest templates/cinematic-short/test_render.py                # CINEMATIC_SHORT_RENDER_TEST=1 adds real renders
```

It is a **direct** template (ffmpeg renders it; stdlib Python, no extra packages).

## ElevenLabs audio

Paid ElevenLabs multi-voice `eleven_v3` VO, SFX and Music are the cinematic-short default.
Plan the cast, action cues and score in the pitch and storyboard. Use a silent-only cut only on explicit request.

```sh
python3 templates/cinematic-short/audio_elevenlabs.py --list-voices
python3 templates/cinematic-short/audio_elevenlabs.py short.json --out audio --dry-run
python3 templates/cinematic-short/audio_elevenlabs.py short.json --out audio --sfx --music
```

Voice listing is free and requires an account key. The dry run works offline and prints casting, text,
character count, cues, music prompt and length. Generation spends credits and requires a recorded script approval with
`by`, `at` and `ref`. The key comes from `ELEVENLABS_API_KEY`, then the repository’s `.env.local`,
then the macOS Keychain service `elevenlabs-api`.

The [audio plan](../../skills/cinematic-short/references/shortpack.md#audio-plan) controls casting and cue times.
The default `eleven_v3` voice request falls back to `eleven_multilingual_v2` on HTTP 400 or 422.
Keep the output directory to reuse cached provider responses when adjusting pitch, reverb or placement.
The Music request uses `music_v1`. Its raw response is cached in `music.raw.json` before conversion to
44.1 kHz stereo WAV. Changing the prompt or length requests a new score.

Copy `vo`, `sfx` and `music` from `audio_manifest.json` into the render timeline’s `audio` object.
VO and SFX paths are absolute. The music file is relative to the manifest. If the timeline is elsewhere,
adjust `music.file` relative to the timeline (for example, `audio/music.wav` for a timeline beside the audio folder). Per-frame durations, model names
and pitch-scaled word timings are in `vo_timings.json`.

## Stages

1. **Picture + sound (this template).** Per clip: trim (`in`/`out` or warp-skip `segments`, source seconds), optional
   `speed`, slow punch-in (`zoom`) aimed with `focus`, `reverse`, fades; Flow audio is always stripped; scaled and
   cropped to 1080x1920 at 30fps. Then black tail, glow pulses, impact `shake` and `flash`, title cards, word-pop
   captions, VO / music / SFX mix with ducking and hard-silence windows, and last the
   **separate loudness pass**: two-pass loudnorm (I -14, TP -2, LRA 11), measure, gain to target, alimiter 0.79,
   re-measure. Gate D's machine checks run at the end (`out/gate-d/GATE-D.md`, contact sheet every 0.5s).
2. **Other caption looks (ContentSkills, optional).** The SUNBEARER captions are built in (`captions`). For another
   look, copy `out/cut.mp4` into a footage project (`"footage": {"file":
   "footage.mp4", "uncut": true}`, like `projects/ripe-v3`), set the caption style from
   `skills/cinematic-short/references/edit-style.md`, `npm run make`, then run `--loudness-only` on the result.

## Timeline keys

| Key | Meaning |
|---|---|
| `title` | series name for the report |
| `clips[]` | `{shot, src, in, out, speed?, zoom?: [z0, z1], focus?: [fx, fy], reverse?, fade_in?, fade_out?}` in story order. A clip over 5s on screen warns (dead-tail rule). |
| `clips[].segments` | `[[a, b], …]` source seconds instead of `in`/`out`: the pieces are joined, then speed, reverse, zoom and fades apply to the join. Skips a mid-take warp (INHALE P1 S07). |
| `clips[].focus` | `[fx, fy]` in 0..1 (default `[0.5, 0.5]`): where the crop sits once the clip is zoomed. `[0.2, 0.4]` with `zoom: [1.3, 1.45]` punches into the upper left (INHALE P1 S08). |
| `black_tail` | seconds of black after the last clip (SUNBEARER: 4 frames ≈ 0.15) |
| `cards[]` | `{png, in, out, fade?}` a transparent 1080x1920 PNG, or `{text, subtext?, subtext_position?: "above", position?: "top"/"center", y?: 0.138, size?, color?, in, out, fade?}`: a SUNBEARER card (Cinzel Bold ivory, drop shadow, gold rule, gold subtext) drawn with headless Chrome. Without a browser it falls back to ffmpeg `drawtext`. |
| `glow[]` | `{t, dur, amount, sigma?}`: a glow pulse (screen-blended blur, gaussian in time) on the key beat |
| `shake[]` | `{t, dur?: 0.16, px?: 18, freq?: 28}`: a damped camera jolt after an impact (sine on x, cosine at 1.3x on y). The frame is unchanged outside the window. |
| `flash[]` | `{t, dur?: 0.07, color?: "white"/"gold"/"black"/"#RRGGBB", amount?: 0.85}`: a full-frame flash on the hit |
| `captions` | `{vo_timings: "audio/vo_timings.json"}` (from `audio_elevenlabs.py`; each line is placed by its `audio.vo` entry whose file name matches the frame id, or by `offsets: {frame_id: t}`) or pre-timed `{groups: [{in, out, words: [{word, in, out}]}]}`. Options: `words_per_group` 4, `max_chars` 26, `y` 0.76, `size` 52, `hold` 0.25. Draws the dark pill with the spoken word in gold. Warns when a card sits within 0.12 of the caption band at the same time. |
| `audio.vo[]` | `{file, t, gain_db?}` voice lines at timeline seconds |
| `audio.music` | `{file, t?, gain_db?, fade_in?, fade_out?, duck_db?}` plus either `offset` (seconds into the file) or `swell_at` (timeline s) + `swell_in_file` (music s) so the swell hits the action |
| `audio.sfx[]` | `{file, t, gain_db?}`; one single-hit SFX per on-screen action |
| `audio.silence[]` | `[t0, t1]` windows where music and SFX drop out (the breath before a reveal) |
| `loudness` | `{target: -14, tp: -2, lra: 11, limit: 0.79}` |

Paths are relative to the spec file. `example.json` is LANTERN-shaped but illustrative: its numbers are not the real
LANTERN v2 edit.

## TODO

- **Copy the box code.** The original `render.py` lives on the box at `/workspace/video-kit/short-template/` (with a
  RIPE v4 Monday-Tuesday example JSON). It was not on GreenBean when this port was written (2026-11-30), so this
  interface was designed from SHORT-FACTORY.md, VIDEO-LESSONS.md and the SUNBEARER v1 `build.py` / `edl.json`. Copy
  the box folder into `templates/cinematic-short/box-original/`, diff, and fold in what is missing: comic bursts
  (SMACK!), day labels, and captions timed from VO word timings inside the direct render.
- Text cards and captions are drawn with a headless Chromium, so the minimal ffmpeg builds (Homebrew, GreenBean: no
  `drawtext`, no `subtitles`) work. The browser is found from `CHROME_PATH`, the repo's `.tools/browser`
  (`npm run setup`), or an installed Chrome, Chromium, Edge or Brave on macOS, Windows or Linux.
  `CINEMATIC_SHORT_NO_BROWSER=1` forces the `drawtext` fallback. Cinzel comes from
  `library/themes/historical/fonts/files/` (it falls back to a system serif if that folder moves).
