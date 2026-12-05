# Repo bloat inventory (2026-12-05)

> **READ-ONLY INVENTORY. Awaiting Hasan's approval.**
> Nothing in this list was deleted, moved, or rewritten. No media, font, or model file was touched. This document only measures.

- Measured at commit `41ebcc3` on tracked files only (`git ls-files`), so local caches and `node_modules` are not counted.
- "MB" here means MiB (1,048,576 bytes). Byte counts are given where exactness matters.
- Duplicates are byte-identical files, matched by SHA-256, 1 KB or larger.

## The short version

| Finding | Size | Bucket |
| --- | --- | --- |
| The repo is 69.94 MB in 2,414 files. `engine/library/` is 98% of that. | 68.45 MB / 2,254 files | |
| Fonts are 74% of the repo. Almost half of the font bytes are exact copies. | 51.48 MB / 242 files, of which **25.00 MB / 118 files are duplicates** | Safe to dedupe (needs a small code change) |
| Font licence text files copied into every theme. | 0.66 MB / 132 duplicate files | Safe to dedupe (with care, licences) |
| One person-segmentation model. | 5.88 MB (6,163,938 bytes; "6.16 MB" in decimal) | LFS candidate |
| 472 "video and image" files are not media at all. They are 3-line placeholder text files. | 0.06 MB on disk (73.31 MB if they were real) | Decision needed |
| Everything else (code, JSON, SFX, vendor libraries). | about 11 MB | Keep |

Honest take: the "sample reels and lighting clips" are **not** a size problem. They are empty placeholders. The one real win is duplicate fonts: about 25 MB, which is 36% of the repo.

## Where the bytes are

### Top level (tracked files)

| Path | Files | Size |
| --- | ---: | ---: |
| `engine/` | 2,353 | 69.43 MB |
| `contracts/` | 17 | 0.15 MB |
| `director/` | 10 | 0.12 MB |
| `extras/` (all `extras/herk/`) | 8 | 0.09 MB (89,292 bytes) |
| `runner/` | 7 | 0.09 MB |
| `presets/` | 12 | 0.03 MB |
| `docs/` | 1 | 1,896 bytes |
| Root files (`LICENSE`, `NOTICE`, `README.md`, `THIRD_PARTY_NOTICES.md`, `package.json`, `.gitignore`) | 6 | 0.04 MB |
| **Total** | **2,414** | **69.94 MB (73,334,368 bytes)** |

Git history (`.git`) is about 28 MB on top of this.

### Inside `engine/`

| Path | Files | Size |
| --- | ---: | ---: |
| `engine/library/` | 2,254 | 68.45 MB (71,777,982 bytes) |
| `engine/pipeline/` | 65 | 0.58 MB |
| `engine/bin/` | 7 | 0.11 MB |
| `engine/templates/` | 14 | 0.11 MB |
| `engine/skills/` | 7 | 0.07 MB |
| `engine/test/` | 1 | 0.07 MB |
| `engine/style/` | 1 | 1,530 bytes |

### Inside `engine/library/`

| Path | Files | Size |
| --- | ---: | ---: |
| `themes/futuristic` | 268 | 8.22 MB |
| `themes/grunge` | 152 | 7.02 MB |
| `models/pphumanseg` | 3 | 5.89 MB |
| `themes/editorial` | 169 | 4.75 MB |
| `themes/psychedelic` | 121 | 3.85 MB |
| `themes/fashion` | 172 | 3.63 MB |
| `themes/modern` | 129 | 3.54 MB |
| `themes/glass` | 118 | 3.52 MB |
| `themes/lifestyle` | 145 | 3.48 MB |
| `themes/historical` | 150 | 3.17 MB |
| `themes/lines-of-light` | 140 | 3.12 MB |
| `themes/gta6` | 164 | 2.99 MB |
| `ui/claude` | 25 | 2.88 MB |
| `_shared/signature` | 38 | 2.27 MB |
| `themes/horror` | 150 | 2.20 MB |
| `themes/minimal` | 47 | 1.81 MB |
| `themes/comic` | 143 | 1.72 MB |
| `_shared/sfx` | 32 | 1.24 MB |
| `_shared/vendor` | 6 | 1.20 MB |
| `ui/instagram` | 15 | 0.71 MB |
| `ui/reel-kit` | 19 | 0.70 MB |
| `models/yunet` | 3 | 0.22 MB |
| `_shared/common` | 12 | 0.06 MB |
| `_shared/lighting` | 9 | 1,178 bytes |
| `_shared/music` | 1 | 520 bytes |
| `voiceover/samples` | 2 | 262 bytes |

### By file type in `engine/library/`

| Type | Files | Size |
| --- | ---: | ---: |
| `.ttf` fonts | 242 | 51.48 MB |
| `.onnx` models | 2 | 6.10 MB |
| `.js` | 847 | 4.14 MB |
| `.json` | 345 | 3.46 MB |
| `.wav` sound effects | 29 | 1.22 MB |
| `.txt` (mostly font licences) | 225 | 1.05 MB |
| `.py` | 58 | 0.56 MB |
| `.mjs` | 13 | 0.21 MB |
| `.jpg` | 9 | 0.12 MB |
| `.mp4` (all placeholders) | 461 | 0.06 MB |
| `.png`, `.mp3`, `.md`, `.html`, other | 23 | 0.06 MB |

---

## Bucket 1: safe to dedupe (after approval)

Total exact duplicates in the repo: **101 groups, 258 redundant copies, 25.73 MB (26,975,499 bytes).**

| Type | Groups | Redundant copies | Wasted |
| --- | ---: | ---: | ---: |
| `.ttf` fonts | 49 | 118 | 25.00 MB |
| `.txt` font licences | 44 | 132 | 0.66 MB |
| `.json` | 6 | 6 | 0.04 MB |
| `LICENSE` vs `engine/LICENSE` | 1 | 1 | 0.03 MB |
| `THIRD_PARTY_NOTICES.md` | 1 | 1 | under 0.01 MB |

So 242 font files hold only 124 different fonts (about 26.5 MB of real font data).

### 1a. Duplicate fonts: 25.00 MB

The same font file is copied into each theme's `fonts/files/` folder. Biggest groups:

| Font | Size each | Copies | Wasted | Where |
| --- | ---: | ---: | ---: | --- |
| `InterTight-Variable.ttf` | 568.0 KB | 11 | 5.55 MB | 8 themes + `ui/claude`, `ui/instagram`, `ui/reel-kit` |
| `Montserrat-Variable.ttf` | 727.5 KB | 6 | 3.55 MB | fashion, glass, grunge, lifestyle, modern, psychedelic |
| `Unbounded-Variable.ttf` | 760.0 KB | 5 | 2.97 MB | fashion, glass, grunge, modern, psychedelic |
| `Anton-Regular.ttf` | 166.8 KB | 10 | 1.47 MB | 10 themes |
| `DMSans-Variable.ttf` | 234.5 KB | 6 | 1.15 MB | 6 themes |
| `Oswald-Variable.ttf` | 168.1 KB | 7 | 0.98 MB | 7 themes |
| `Inter-Variable.ttf` | 856.0 KB | 2 | 0.84 MB | minimal, `ui/claude` |
| `BigShouldersDisplay-Variable.ttf` | 214.4 KB | 4 | 0.63 MB | 4 themes |
| `PlayfairDisplay-Variable.ttf` | 293.7 KB | 3 | 0.57 MB | editorial, historical, lifestyle |
| `Syne-Variable.ttf` | 143.5 KB | 5 | 0.56 MB | 5 themes |
| `Outfit-Variable.ttf` | 108.3 KB | 6 | 0.53 MB | 6 themes |
| `BebasNeue-Regular.ttf` | 60.0 KB | 10 | 0.53 MB | 10 themes |
| `Manrope-Variable.ttf` | 160.8 KB | 4 | 0.47 MB | 4 themes |
| `SpecialElite-Regular.ttf` | 162.3 KB | 3 | 0.32 MB | 3 themes |
| `LeagueGothic-Regular.ttf` | 64.4 KB | 6 | 0.31 MB | 6 themes |
| `Exo2-Variable.ttf` | 296.8 KB | 2 | 0.29 MB | 2 themes |
| `InstrumentSerif-Italic.ttf` | 69.9 KB | 5 | 0.27 MB | 5 themes |
| `SpaceGrotesk-Variable.ttf` | 133.5 KB | 3 | 0.26 MB | 3 themes |
| `Jura-Variable.ttf` | 252.3 KB | 2 | 0.25 MB | 2 themes |
| `Antonio-Variable.ttf` | 72.4 KB | 4 | 0.21 MB | 4 themes |
| 29 smaller groups (SpaceMono-Bold, IMFellEnglish, JetBrainsMono, ArchivoBlack, BlackOpsOne, Poppins-SemiBold, Poppins-Bold, VT323, PermanentMarker, RubikMonoOne, InstrumentSerif-Regular, and others) | | | about 3.3 MB | |

**Why this is not a simple delete.** The live renderer finds fonts by theme folder:

- It reads `engine/library/themes/<theme>/fonts/catalog.json` and loads files from that same theme's `fonts/files/`.
- It also has a hardcoded fallback list in `engine/bin/render-scene.mjs` pointing at specific copies: `gta6/…/Anton-Regular.ttf`, `comic/…/Anton-Regular.ttf`, `gta6/…/BarlowCondensed-ExtraBold.ttf`, `comic/…/Bangers-Regular.ttf`, `comic/…/BebasNeue-Regular.ttf`, `gta6/…/Poppins-SemiBold.ttf`, `gta6/…/Poppins-Bold.ttf`.

- The cinematic-short template (`engine/templates/cinematic-short/render.py`) hardcodes `themes/historical/…/Cinzel-Variable.ttf`.
- `presets/sync-catalog.mjs` reads every theme folder to build the style catalog.

Deleting copies without changing that lookup would make captions fall back to a system font, silently. A safe dedupe is: one shared font folder, each theme's catalog points to it, the fallback lists are updated, and a render test proves every theme still finds its fonts. That touches Track 1's file and protected folders, so it is a follow-up job, not part of this pass.

Also note: same name does not always mean same file. `_shared/signature/fonts/Anton-Regular.ttf` (130,324 bytes) is a different build from the theme copies (166.8 KB), while the signature copies of `InstrumentSerif-Italic.ttf` and `Michroma-Regular.ttf` are exact matches. Dedupe by hash, never by filename.

### 1b. Duplicate font licence text: 0.66 MB

132 redundant `.txt` licence files. Example: one 11.1 KB Open Font License text appears 16 times under different names. These are legally required to ship with the fonts. If fonts are consolidated, keep exactly one licence file next to each surviving font. Do not remove licences on their own.

### 1c. Small stuff: under 0.1 MB

Six duplicate `.json` files, plus `LICENSE` and `THIRD_PARTY_NOTICES.md` each existing at the root and under `engine/`. Not worth the risk. Recommend leaving as is.

---

## Bucket 2: LFS candidates and the placeholder problem

### 2a. Real large binaries (candidates for Git LFS or download-on-setup)

| File | Size | Used by |
| --- | ---: | --- |
| `engine/library/models/pphumanseg/human_segmentation_pphumanseg_2023mar.onnx` | 5.88 MB (6,163,938 bytes) | Upstream toolbox (person cut-out). Not on the Zara runner path. |
| `engine/library/models/yunet/face_detection_yunet_2026may.onnx` | 0.22 MB (229,738 bytes) | Upstream toolbox (face detection). Not on the runner path. |
| `engine/library/_shared/vendor/three-0.160.1.min.js` | 0.64 MB (669,884 bytes) | Theme effect pages, loaded by `_shared/loader.js` (upstream toolbox). |
| `engine/library/_shared/vendor/lottie-5.12.2.min.js` | 0.29 MB (305,543 bytes) | Same. |
| `engine/library/_shared/vendor/d3-7.9.2.min.js` | 0.27 MB (280,622 bytes) | Same. |
| Largest one-off fonts: `DotGothic16-Regular.ttf` 1.97 MB, `RubikDirt-Regular.ttf` 1.42 MB, `SourceSerif4-Variable.ttf` 1.15 MB, `RubikSprayPaint-Regular.ttf` 0.90 MB, `CormorantSC-Bold.ttf` 0.73 MB, `Archivo-Variable.ttf` 0.63 MB | 6.80 MB | Their themes. |

Recommendation: **do not move anything to LFS right now.** After a font dedupe the repo would be about 45 MB, which is small. LFS adds a setup step on Green Bean (a clone without git-lfs gets placeholders and the renderer breaks quietly). Only the pphumanseg model is worth a second look, and only if the upstream toolbox is retired, in which case it can simply go.

### 2b. 472 orphaned placeholder files

| What | Count |
| --- | ---: |
| `.mp4` | 461 |
| `.png` | 5 |
| `.jpg` | 4 |
| `.mp3` | 2 |
| **Total** | **472 files, 61,673 bytes on disk** |

Each one is a 3-line Git LFS pointer ("version https://git-lfs…, oid sha256…, size…") saved as plain text. The real media was left out when the upstream project was imported (see `NOTICE`). There is no `.gitattributes`, and this repo's remote holds no LFS objects, so they can never turn into real files here. `engine/pipeline/setup.mjs` has upstream code that tries to download them and would fail for every file.

If they were real they would total 73.31 MB:

| Where | Placeholders | Size if real |
| --- | ---: | ---: |
| `themes/*/effects` (preview clips) | 240 | 38.27 MB |
| `themes/*/transitions` (preview clips) | 191 | 19.67 MB |
| `themes/*/art` (images) | 9 | 7.96 MB |
| `_shared/signature` (13 clips + 8 sample reels) | 21 | 5.18 MB |
| `_shared/lighting` (clips) | 9 | 1.16 MB |
| `voiceover/samples` | 2 | 1.07 MB |

No live code reads any of them. They cost almost no space, but they are 20% of the file count and they mislead anyone who opens one expecting a video.

Options for Hasan:

1. **Remove the 472 placeholders** in one reviewed commit. Recommended. Zero render impact, 472 fewer confusing files.
2. Leave them. Costs nothing in size.
3. Restore the real media from upstream (73 MB more). Only makes sense if the upstream dashboard and gallery get vendored too.

---

## Bucket 3: keep (required)

Worth knowing first: the live Zara renderer (`engine/bin/`) reads only **theme fonts** from the library (`themes/<theme>/fonts/` plus its fallback list). The catalog generator (`presets/sync-catalog.mjs`) also reads the theme folders, the UI kits, and the SFX and music catalogs. Everything else in the library is used only by the upstream toolbox. So "keep" below means "keep while that toolbox stays", except for the theme fonts and catalogs, which paid jobs need.

| Item | Size | Why |
| --- | ---: | --- |
| All 14 theme folders (code, JSON, one copy of each font) | about 28 MB after dedupe | Every theme is offered as a `theme:*` style in `contracts/theme-catalog.json`. Only 4 back a preset today (modern, minimal, comic, futuristic), but any job can ask for the others. Removing a theme means retiring a style first. |
| Fonts named in hardcoded fallback lists (gta6 and comic copies, historical Cinzel) | under 1 MB | Hardcoded paths in the live renderer and the cinematic-short template. |
| `_shared/sfx/` (29 `.wav`) | 1.24 MB | Sound effects for the upstream toolbox. Its catalog feeds the style catalog. |
| `_shared/signature/fonts/` (10 fonts) | about 2.2 MB | Signature-kit fonts (Track 3 owns the code that uses them). Two are exact copies of theme fonts, the rest are their own builds. |
| `_shared/vendor/` (3 libraries + 3 licences) | 1.20 MB | Theme effect pages load them offline. |
| `ui/claude`, `ui/instagram`, `ui/reel-kit` | 4.29 MB | UI mock-up kits, listed in the style catalog (their InterTight and Inter copies are in the dedupe list). |
| `models/` | 6.11 MB | Keep while the upstream toolbox stays. Goes with it if it is retired. |
| `LICENSE*`, `NOTICE*`, `THIRD_PARTY_NOTICES.md`, model and vendor licences, `extras/herk/` | under 0.3 MB | Legal. The repo is AGPL with third-party parts. Never trim. |
| `engine/pipeline/`, `engine/templates/`, `engine/skills/`, `contracts/`, `presets/`, `director/`, `runner/` | about 1.2 MB | Code and contracts. Small. |

---

## What a cleanup could save

| Action | Saves | Risk | Needs |
| --- | ---: | --- | --- |
| Dedupe fonts into one shared folder | about 25 MB (36% of the repo) | Medium: captions break silently if a path is missed. | Code change in the renderer's font lookup + a render test per theme. |
| Remove 472 placeholders | 0.06 MB, 472 files | Low. | One reviewed commit. |
| Retire the upstream toolbox (see the architecture doc) | at least 6.7 MB (models + toolbox code), more if unused theme effect code goes too | Medium: needs Tracks 1 and 3 to agree, and `voice.py` must stay. | Its own pass. |
| Git LFS | 0 MB in the working copy | Adds a failure mode on Green Bean. | Not recommended. |

Note that cleaning the working copy does not shrink Git history. Old copies stay in `.git` unless history is rewritten, and rewriting history means a force-push, which is not recommended here.

## How this was measured

- File list: `git ls-files` at `41ebcc3`. Sizes: on-disk byte size of each tracked file.
- Duplicates: SHA-256 of every tracked file of 1 KB or more, grouped by hash. "Wasted" = size × (copies − 1).
- Placeholders: files under 400 bytes that start with `version https://git-lfs`. "Size if real" is the `size` field inside each placeholder.
- This branch's own code edits (14 lines removed from 4 files) do not change any number above beyond a few hundred bytes.
