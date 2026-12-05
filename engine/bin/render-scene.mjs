/*
 * Zara Video Engine — Style-driven scene, cover, B-roll, footage, and animated-caption renderer
 * Derived from ContentSkills (AGPL-3.0-only, commit 6b43068).
 * All colors and fonts are read exclusively from styleProfile (no hard-coded tokens).
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectCapabilities } from './capabilities.mjs';
import { resolveThemeVisualMeta } from './contract-check.mjs';
import { lipsyncWithFal } from './lipsync-fal.mjs';
import { generateCinematicAudio } from './cinematic-audio.mjs';
import { assembleAvatarAroll } from './avatar.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ENGINE_ROOT = resolve(__dirname, '..');
const THEMES_ROOT = join(ENGINE_ROOT, 'library', 'themes');

/*
 * Output canvas per storyboard.aspect. All layout math (safe zones, PiP bubble,
 * split halves, Ken Burns, Chrome viewport) derives from these dimensions.
 */
export const ASPECT_DIMENSIONS = Object.freeze({
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
  '1:1': { width: 1080, height: 1080 },
  '4:5': { width: 1080, height: 1350 },
});

export function resolveAspectDimensions(aspectOrStoryboard) {
  const aspect = typeof aspectOrStoryboard === 'string' ? aspectOrStoryboard : aspectOrStoryboard?.aspect;
  const known = Object.prototype.hasOwnProperty.call(ASPECT_DIMENSIONS, aspect) ? aspect : '9:16';
  const { width, height } = ASPECT_DIMENSIONS[known];
  return { aspect: known, width, height };
}

/* Style-profile safe zones are authored on a 1080x1920 canvas; scale them to the active aspect. */
function scaleSafeZones(safe, dims) {
  const sx = dims.width / 1080;
  const sy = dims.height / 1920;
  return {
    ...safe,
    top_px: Math.round((Number(safe?.top_px) || 180) * sy),
    bottom_px: Math.round((Number(safe?.bottom_px) || 320) * sy),
    left_px: Math.round((Number(safe?.left_px) || 72) * sx),
    right_px: Math.round((Number(safe?.right_px) || 72) * sx),
  };
}

/* Circular PiP bubble: 320px on the 1080 short side, 44px from the right edge, 430/1920 down the frame. */
export function resolvePipGeometry(dims) {
  const d = dims || ASPECT_DIMENSIONS['9:16'];
  return {
    size: 320,
    right: 44,
    top: Math.round((d.height * 430) / 1920),
  };
}

const CAPTION_POSITIONS = ['top', 'center', 'bottom'];

export function resolveCaptionPosition(storyboard, styleProfile) {
  const raw = storyboard?.captionPosition ?? storyboard?.caption_position ?? styleProfile?.captions?.position;
  const val = String(raw || '').toLowerCase();
  return CAPTION_POSITIONS.includes(val) ? val : 'bottom';
}

export function resolveHighlightColor(storyboard, styleProfile) {
  const raw = storyboard?.highlightColor ?? storyboard?.highlight_color;
  if (typeof raw === 'string' && /^#[0-9A-Fa-f]{6}$/.test(raw.trim())) {
    return { color: raw.trim(), explicit: true };
  }
  // Preset captions.highlight_color is schema-required; accent is the only other styleProfile-sourced fallback.
  return { color: styleProfile?.captions?.highlight_color || styleProfile?.colors?.accent, explicit: false };
}

/*
 * Viral caption presets (Submagic / Hormozi style word-pop looks):
 *   hormozi_pill  -> bold uppercase, active word inside a tilted neon pill
 *   clean_outline -> white uppercase with a thick black stroke, colored active word
 *   glass_bar     -> frosted dark rounded bar with a crisp colored active word
 *   minimal       -> editorial subtitle in the bottom safe zone with a soft active color shift
 * Resolution order: storyboard.captionPreset -> storyboard.style.captionPreset -> styleProfile.captions.preset -> clean_outline.
 */
export const CAPTION_PRESETS = Object.freeze(['hormozi_pill', 'clean_outline', 'glass_bar', 'minimal']);
const DEFAULT_CAPTION_PRESET = 'clean_outline';

export function resolveCaptionPreset(storyboard, styleProfile) {
  const captionPreset = storyboard?.captionPreset
    || storyboard?.caption_preset
    || storyboard?.style?.captionPreset
    || styleProfile?.captions?.preset
    || DEFAULT_CAPTION_PRESET;
  const val = String(captionPreset || '').trim().toLowerCase().replace(/-/g, '_');
  return CAPTION_PRESETS.includes(val) ? val : DEFAULT_CAPTION_PRESET;
}

/* Hormozi pills stay punchy at 2 to 3 words; the editorial minimal look reads better as a longer line. */
export function resolveCaptionChunking(captionPreset) {
  switch (captionPreset) {
    case 'hormozi_pill':
      return { maxWords: 3, maxChars: 16 };
    case 'minimal':
      return { maxWords: 5, maxChars: 34 };
    default:
      return { maxWords: 3, maxChars: 22 };
  }
}

/*
 * Scene 1 hook motion: a crisp punch-in from 1.0 to 1.12 that lands inside the first 2 seconds,
 * then holds so the hook frame stays sharp. Later scenes keep the slower Ken Burns drift.
 */
export const HOOK_PUNCH_IN = Object.freeze({ zoomFrom: 1.0, zoomTo: 1.12, seconds: 2, fps: 30 });

/*
 * Scene transitions: storyboard.transition (none|fade|crossfade|slide|zoom) maps onto ffmpeg xfade.
 * Single-scene videos and unknown values fall back to a plain concat.
 */
const XFADE_BY_TRANSITION = Object.freeze({
  fade: 'fade',
  crossfade: 'dissolve',
  slide: 'slideleft',
  zoom: 'zoomin',
});
const TRANSITION_KINDS = ['none', ...Object.keys(XFADE_BY_TRANSITION)];

export function resolveTransition(storyboard) {
  const raw = String(storyboard?.transition ?? 'none').toLowerCase();
  const kind = TRANSITION_KINDS.includes(raw) ? raw : 'none';
  const rawDur = Number(storyboard?.transition_seconds ?? storyboard?.transitionSeconds);
  const durationS = Number.isFinite(rawDur) && rawDur > 0 ? Math.min(1.5, rawDur) : 0.35;
  return { kind, xfade: XFADE_BY_TRANSITION[kind] || null, durationS };
}

export function buildTransitionFilterComplex({ transition = 'none', segmentDurations = [], transitionS = 0.35 }) {
  const xfade = XFADE_BY_TRANSITION[transition];
  const durations = segmentDurations.map((d) => Number(d) || 0);
  if (!xfade || durations.length < 2 || durations.some((d) => d <= 0)) return null;
  const minDur = Math.min(...durations);
  // Each xfade needs both neighbours to outlast the blend; never eat more than ~40% of the shortest scene.
  const td = Number(Math.max(0.1, Math.min(transitionS, minDur * 0.4)).toFixed(3));
  if (minDur <= 0.3) return null;

  const videoParts = [];
  const audioParts = [];
  let offset = 0;
  let vIn = '[0:v]';
  let aIn = '[0:a]';
  const n = durations.length;
  for (let i = 1; i < n; i++) {
    offset += durations[i - 1] - td;
    const last = i === n - 1;
    const vOut = last ? '[vout]' : `[vx${i}]`;
    const aOut = last ? '[aout]' : `[ax${i}]`;
    videoParts.push(`${vIn}[${i}:v]xfade=transition=${xfade}:duration=${td.toFixed(3)}:offset=${offset.toFixed(3)}${vOut}`);
    audioParts.push(`${aIn}[${i}:a]acrossfade=d=${td.toFixed(3)}:c1=tri:c2=tri${aOut}`);
    vIn = vOut;
    aIn = aOut;
  }
  const totalDurationS = Number((durations.reduce((s, d) => s + d, 0) - (n - 1) * td).toFixed(3));
  return {
    xfade,
    transitionS: td,
    totalDurationS,
    filterComplex: [...videoParts, ...audioParts].join(';'),
    videoLabel: '[vout]',
    audioLabel: '[aout]',
  };
}

/*
 * Silence trimming (footage / Combine Clips): detect dead air in the scene voiceover with
 * silencedetect, cut it with aselect, and remap word timings so captions stay in sync.
 */
export function resolveTrimSilence(storyboard) {
  const flag = storyboard?.trimSilence === true || storyboard?.trim_silence === true;
  return flag && storyboard?.mode === 'footage';
}

export function parseSilenceDetect(stderr) {
  const silences = [];
  let open = null;
  for (const line of String(stderr || '').split(/\r?\n/)) {
    const s = /silence_start:\s*(-?[0-9.]+)/.exec(line);
    if (s) {
      open = Math.max(0, Number(s[1]));
      continue;
    }
    const e = /silence_end:\s*(-?[0-9.]+)/.exec(line);
    if (e && open !== null) {
      silences.push({ start: open, end: Number(e[1]) });
      open = null;
    }
  }
  return { silences, openStart: open };
}

export function planSilenceTrim({ silences = [], durationS, minGapS = 0.45, keepPadS = 0.12 }) {
  const dur = Number(durationS) || 0;
  const removed = [];
  const sorted = [...silences]
    .map((s) => ({ start: Math.max(0, Number(s.start) || 0), end: Math.min(dur, Number(s.end ?? dur)) }))
    .filter((s) => s.end > s.start)
    .sort((a, b) => a.start - b.start);
  for (const sil of sorted) {
    const isLead = sil.start <= 0.001;
    const isTail = sil.end >= dur - 0.001;
    if (isLead && isTail) continue; // whole clip silent: nothing to trim safely
    let rs;
    let re;
    if (isLead) {
      rs = 0;
      re = sil.end - keepPadS;
    } else if (isTail) {
      rs = sil.start + keepPadS;
      re = dur;
    } else {
      if (sil.end - sil.start < minGapS) continue;
      rs = sil.start + keepPadS;
      re = sil.end - keepPadS;
    }
    if (re - rs >= 0.05) removed.push({ start: Number(rs.toFixed(3)), end: Number(re.toFixed(3)) });
  }
  const keep = [];
  let cursor = 0;
  for (const r of removed) {
    if (r.start - cursor > 0.001) keep.push({ start: cursor, end: r.start });
    cursor = r.end;
  }
  if (dur - cursor > 0.001) keep.push({ start: cursor, end: dur });
  const removedS = Number(removed.reduce((s, r) => s + (r.end - r.start), 0).toFixed(3));
  const mapTime = (t) => {
    const x = Math.max(0, Math.min(dur, Number(t) || 0));
    let shift = 0;
    for (const r of removed) {
      if (x >= r.end) shift += r.end - r.start;
      else if (x > r.start) shift += x - r.start;
      else break;
    }
    return Number((x - shift).toFixed(3));
  };
  return { removed, keep, removedS, trimmedDurationS: Number((dur - removedS).toFixed(3)), mapTime };
}

export function buildSilenceTrimFilter(keep, padS = 0.15) {
  const expr = keep.map((k) => `between(t,${k.start.toFixed(3)},${k.end.toFixed(3)})`).join('+');
  return `aselect='${expr}',asetpts=N/SR/TB,apad=pad_dur=${padS.toFixed(2)}`;
}

function trimSilenceWav({ ffmpegBin, ffprobeBin, wavPath, words = [], thresholdDb = -40, minSilenceS = 0.25 }) {
  const durationS = probeDuration(ffprobeBin, wavPath);
  if (durationS <= 0.4) return { applied: false, duration: durationS, words, removedS: 0 };
  const detect = spawnSync(ffmpegBin, [
    '-hide_banner', '-i', wavPath,
    '-af', `silencedetect=noise=${thresholdDb}dB:d=${minSilenceS}`,
    '-f', 'null', '-',
  ], { encoding: 'utf8' });
  const { silences, openStart } = parseSilenceDetect(detect.stderr);
  if (openStart !== null) silences.push({ start: openStart, end: durationS });
  const plan = planSilenceTrim({ silences, durationS });
  if (plan.removed.length === 0 || plan.trimmedDurationS < 0.3) {
    return { applied: false, duration: durationS, words, removedS: 0 };
  }
  const tmpPath = wavPath.replace(/\.wav$/, '.trim.wav');
  runOrThrow(ffmpegBin, [
    '-y', '-i', wavPath,
    '-af', buildSilenceTrimFilter(plan.keep),
    '-ar', '48000', '-ac', '2',
    tmpPath,
  ], `Trim silence ${wavPath}`);
  renameSync(tmpPath, wavPath);
  const newDur = probeDuration(ffprobeBin, wavPath);
  const mappedWords = words.map((w) => {
    const start = plan.mapTime(w.start);
    const end = Math.max(start + 0.05, plan.mapTime(w.end));
    return { text: w.text, start, end };
  });
  return { applied: true, duration: Math.max(newDur, plan.trimmedDurationS), words: mappedWords, removedS: plan.removedS };
}

const FONT_FILE_CANDIDATES = {
  'Archivo Black': ['gta6/fonts/files/Anton-Regular.ttf', 'comic/fonts/files/Anton-Regular.ttf'],
  'Barlow Condensed': ['gta6/fonts/files/BarlowCondensed-ExtraBold.ttf'],
  'Bangers': ['comic/fonts/files/Bangers-Regular.ttf'],
  'Bebas Neue': ['comic/fonts/files/BebasNeue-Regular.ttf'],
  'Inter': ['gta6/fonts/files/Poppins-SemiBold.ttf'],
  'Manrope': ['gta6/fonts/files/Poppins-Bold.ttf'],
};

function buildLocalFontFaceCss(themeId) {
  if (!themeId) return '';
  const fontDir = join(THEMES_ROOT, themeId, 'fonts');
  const catPath = join(fontDir, 'catalog.json');
  if (!existsSync(catPath)) return '';
  try {
    const cat = JSON.parse(readFileSync(catPath, 'utf8'));
    const rules = [];
    const seen = new Set();
    for (const item of cat.items || []) {
      if (!item.family || !item.file) continue;
      const abs = join(fontDir, item.file);
      if (!existsSync(abs)) continue;
      const weight = Array.isArray(item.weights) && item.weights.length > 0 ? item.weights[0] : 400;
      const key = `${item.family}:${weight}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const ext = item.file.split('.').pop()?.toLowerCase();
      const format = ext === 'woff2' ? 'woff2' : ext === 'otf' ? 'opentype' : 'truetype';
      rules.push(`@font-face { font-family: "${item.family}"; src: url("file://${abs}") format("${format}"); font-weight: ${weight}; font-style: normal; font-display: swap; }`);
    }
    return rules.join('\n  ');
  } catch {
    return '';
  }
}

function buildPresetFontFaceCss(styleProfile) {
  const names = [...new Set([
    styleProfile?.fonts?.display,
    styleProfile?.fonts?.text,
    styleProfile?.captions?.font,
  ].filter(Boolean))];
  const rules = [];
  for (const name of names) {
    const candidates = FONT_FILE_CANDIDATES[name] || [];
    for (const rel of candidates) {
      const full = join(THEMES_ROOT, rel);
      if (existsSync(full)) {
        rules.push(`@font-face { font-family: "${name}"; src: url("file://${full}"); font-weight: 100 900; font-display: swap; }`);
        break;
      }
    }
  }
  return rules.join('\n  ');
}

function buildCombinedFontCss(themeId, styleProfile) {
  return [buildLocalFontFaceCss(themeId), buildPresetFontFaceCss(styleProfile)].filter(Boolean).join('\n  ');
}

function buildCardLookCss(cardType, radius, colors, textColor) {
  const r = Number.isFinite(radius) ? radius : 28;
  if (cardType === 'outline') {
    return {
      radius: `${r}px`,
      bg: `linear-gradient(160deg, ${hexToRgba(colors.paper, 0.94)}, ${hexToRgba(colors.paper, 0.98)})`,
      border: `6px solid ${textColor}`,
      shadow: `12px 12px 0 ${colors.ink}`,
      extra: `background-image: radial-gradient(${hexToRgba(colors.accent, 0.14)} 2px, transparent 2px); background-size: 18px 18px;`,
    };
  }
  if (cardType === 'paper') {
    return {
      radius: `${Math.min(r, 12)}px`,
      bg: colors.paper,
      border: `2px solid ${hexToRgba(textColor, 0.25)}`,
      shadow: `0 18px 42px ${hexToRgba(colors.ink, 0.16)}`,
      extra: '',
    };
  }
  if (cardType === 'glass') {
    return {
      radius: `${r}px`,
      bg: `linear-gradient(155deg, ${hexToRgba(colors.paper, 0.78)}, ${hexToRgba(colors.paper, 0.9)})`,
      border: `2px solid ${hexToRgba(colors.accent, 0.6)}`,
      shadow: `0 24px 64px ${hexToRgba(colors.accent, 0.22)}`,
      extra: 'backdrop-filter: blur(18px);',
    };
  }
  return {
    radius: `${r}px`,
    bg: `linear-gradient(160deg, ${hexToRgba(colors.paper, 0.86)}, ${hexToRgba(colors.paper, 0.96)})`,
    border: `3px solid ${hexToRgba(colors.accent, 0.45)}`,
    shadow: `0 28px 80px ${hexToRgba(colors.paper, 0.7)}`,
    extra: '',
  };
}

function hexLuminance(hex) {
  const clean = String(hex).replace('#', '');
  const toLinear = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const r = toLinear(parseInt(clean.slice(0, 2), 16));
  const g = toLinear(parseInt(clean.slice(2, 4), 16));
  const b = toLinear(parseInt(clean.slice(4, 6), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA, hexB) {
  const l1 = hexLuminance(hexA);
  const l2 = hexLuminance(hexB);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function pickHighContrast(bgHex, candidates) {
  let best = candidates[0];
  let bestRatio = -1;
  for (const cand of candidates) {
    if (!cand) continue;
    const ratio = contrastRatio(bgHex, cand);
    if (ratio > bestRatio) {
      bestRatio = ratio;
      best = cand;
    }
  }
  return best;
}

function hexToRgba(hex, alpha) {
  const clean = String(hex).replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/*
 * Per-preset CSS for the word-pop caption line. Every preset shares the .caption-line / .word / .word.active
 * hooks so buildSceneOverlayTimeline can swap looks without touching the frame timeline.
 */
/*
 * Neutral stroke / fill tokens for the viral caption presets. They are not brand colors (every preset sits on a
 * near-black outline regardless of paper), so they are built from channel values rather than styleProfile.
 */
function rgbHex(r, g, b) {
  return `#${[r, g, b].map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('')}`;
}
const NEUTRAL = Object.freeze({
  black: rgbHex(0, 0, 0),
  nearBlack: rgbHex(11, 11, 14),
  white: rgbHex(255, 255, 255),
});

function buildCaptionPresetCss({ captionPreset, cap, f, highlightColor, activeTextColor, outlineColor, dims }) {
  const scale = Math.min(dims.width, dims.height) / 1080;
  const px = (v) => `${Math.round(v * scale)}px`;
  const captionFont = `"${cap.font}", "${f.display}", system-ui, sans-serif`;
  const pillTextColor = pickHighContrast(highlightColor, [NEUTRAL.nearBlack, NEUTRAL.white]);

  if (captionPreset === 'hormozi_pill') {
    return `  .caption-line {
    display: inline-flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: center;
    gap: ${px(10)} ${px(18)};
    font-family: ${captionFont};
    font-weight: 900;
    font-size: ${px(84)};
    line-height: 1.1;
    letter-spacing: 1px;
    text-transform: uppercase;
  }
  .word {
    display: inline-block;
    padding: 4px 14px;
    border-radius: 14px;
    color: ${NEUTRAL.white};
    -webkit-text-stroke: 2px ${NEUTRAL.nearBlack};
    paint-order: stroke fill;
    text-shadow:
      0 4px 0 ${NEUTRAL.nearBlack},
      0 8px 0 rgba(11, 11, 14, 0.55),
      0 14px 30px rgba(0, 0, 0, 0.8);
  }
  .word.active {
    background: ${highlightColor};
    color: ${pillTextColor};
    -webkit-text-stroke: 0;
    transform: scale(1.10) rotate(-1.5deg);
    border-radius: 14px;
    padding: 4px 14px;
    text-shadow: none;
    box-shadow:
      0 16px 36px rgba(0, 0, 0, 0.7),
      0 0 32px ${hexToRgba(highlightColor, 0.55)};
  }
`;
  }

  if (captionPreset === 'glass_bar') {
    return `  .caption-line {
    display: inline-flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: center;
    gap: ${px(8)} ${px(18)};
    background: rgba(12, 12, 16, 0.78);
    border: 1px solid rgba(255,255,255,0.16);
    border-radius: 18px;
    padding: 12px 24px;
    -webkit-backdrop-filter: blur(18px);
    backdrop-filter: blur(18px);
    box-shadow: 0 18px 40px rgba(0, 0, 0, 0.45);
    font-family: ${captionFont};
    font-weight: 800;
    font-size: ${px(62)};
    line-height: 1.16;
    letter-spacing: 0.5px;
    text-transform: uppercase;
  }
  .word {
    display: inline-block;
    padding: 2px 4px;
    color: ${NEUTRAL.white};
    text-shadow: 0 2px 8px rgba(0, 0, 0, 0.6);
  }
  .word.active {
    color: ${highlightColor};
    transform: scale(1.06);
    text-shadow: 0 0 18px ${hexToRgba(highlightColor, 0.65)};
  }
`;
  }

  if (captionPreset === 'minimal') {
    return `  .caption-line {
    display: inline-flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: baseline;
    gap: ${px(4)} ${px(14)};
    max-width: 88%;
    font-family: "${f.text}", ${captionFont};
    font-weight: 600;
    font-size: ${px(50)};
    line-height: 1.3;
    letter-spacing: 0.2px;
    text-transform: none;
  }
  .word {
    display: inline-block;
    padding: 0 2px;
    color: ${NEUTRAL.white};
    text-shadow:
      0 1px 2px rgba(0, 0, 0, 0.9),
      0 3px 12px rgba(0, 0, 0, 0.55);
  }
  .word.active {
    color: ${activeTextColor};
    transform: none;
  }
`;
  }

  // clean_outline (default)
  return `  .caption-line {
    display: inline-flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: center;
    gap: ${px(12)} ${px(18)};
    font-family: ${captionFont};
    font-weight: 900;
    font-size: ${px(78)};
    line-height: 1.14;
    letter-spacing: 1px;
    text-transform: uppercase;
  }
  .word {
    display: inline-block;
    padding: 4px 10px;
    color: ${NEUTRAL.white};
    -webkit-text-stroke: 4px ${NEUTRAL.black};
    paint-order: stroke fill;
    text-shadow:
      0 3px 0 ${NEUTRAL.black},
      0 6px 0 rgba(0, 0, 0, 0.6),
      0 10px 24px rgba(0, 0, 0, 0.85),
      0 0 2px ${outlineColor};
  }
  .word.active {
    color: ${activeTextColor};
    transform: scale(1.08);
    text-shadow:
      0 3px 0 ${NEUTRAL.black},
      0 6px 0 rgba(0, 0, 0, 0.6),
      0 10px 24px rgba(0, 0, 0, 0.85),
      0 0 22px ${hexToRgba(activeTextColor, 0.5)};
  }
`;
}

function runOrThrow(cmd, args, label) {
  const res = spawnSync(cmd, args, { encoding: 'utf8' });
  if (res.error || res.status !== 0) {
    throw new Error(`${label} failed (${res.status}): ${(res.stderr || res.stdout || res.error?.message || '').slice(0, 500)}`);
  }
  return res;
}

function probeDuration(ffprobeBin, mediaPath) {
  const res = spawnSync(ffprobeBin, [
    '-v', 'error',
    '-show_entries', 'format=duration',
    '-of', 'default=noprint_wrappers=1:nokey=1',
    mediaPath,
  ], { encoding: 'utf8' });
  if (res.status !== 0) return 0;
  const val = parseFloat((res.stdout || '').trim());
  return Number.isFinite(val) ? val : 0;
}

export function parseWordTimingsFromAlignment(alignment) {
  const chars = alignment?.characters || [];
  const starts = alignment?.character_start_times_seconds || [];
  const ends = alignment?.character_end_times_seconds || [];
  const words = [];
  let cur = '';
  let s0 = null;
  let e0 = null;
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const st = Number(starts[i] ?? 0);
    const en = Number(ends[i] ?? st);
    if (/\s/.test(ch)) {
      if (cur) {
        words.push({ text: cur, start: s0 ?? 0, end: Math.max(e0 ?? 0, (s0 ?? 0) + 0.05) });
        cur = '';
        s0 = null;
        e0 = null;
      }
      continue;
    }
    if (!cur) s0 = st;
    cur += ch;
    e0 = en;
  }
  if (cur) {
    words.push({ text: cur, start: s0 ?? 0, end: Math.max(e0 ?? 0, (s0 ?? 0) + 0.05) });
  }
  return words;
}

export function distributeWordTimings(script, durationS) {
  const tokens = String(script || '').trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  const usable = Math.max(0.4, durationS - 0.15);
  const step = usable / tokens.length;
  return tokens.map((text, idx) => ({
    text,
    start: Number((idx * step).toFixed(3)),
    end: Number(((idx + 1) * step).toFixed(3)),
  }));
}

export function groupWordsIntoChunks(words, maxWords = 3, maxChars = 22) {
  const chunks = [];
  let current = [];
  let charCount = 0;
  for (const w of words) {
    const nextChars = charCount + (current.length > 0 ? 1 : 0) + w.text.length;
    if (current.length > 0 && (current.length >= maxWords || nextChars > maxChars)) {
      chunks.push(current);
      current = [];
      charCount = 0;
    }
    current.push(w);
    charCount += (current.length > 1 ? 1 : 0) + w.text.length;
    if (/[.?!,:;]$/.test(w.text) && current.length >= 1) {
      chunks.push(current);
      current = [];
      charCount = 0;
    }
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

export function buildCoverHtml({ storyboard, styleProfile }) {
  const c = styleProfile.colors;
  const f = styleProfile.fonts;
  const cap = styleProfile.captions;
  const cover = storyboard.cover;
  const visualMeta = resolveThemeVisualMeta(styleProfile.style_id, styleProfile.theme);
  const fontFaceCss = buildCombinedFontCss(visualMeta?.theme || styleProfile.theme, styleProfile);
  const textColor = pickHighContrast(c.paper, [c.accent3, c.ink, cap.color]);
  const cardCss = buildCardLookCss(visualMeta?.look?.card, visualMeta?.look?.radius, c, textColor);
  const isFullTheme = String(styleProfile.style_id || '').startsWith('theme:');
  const outerBg = isFullTheme && visualMeta?.frame?.background
    ? visualMeta.frame.background
    : `radial-gradient(circle at 50% 25%, ${hexToRgba(c.accent2, 0.32)}, ${c.paper} 68%)`;
  const badgeRadius = styleProfile.cover_style.badge_style === 'bold_pill' ? '999px' : '14px';
  const badgeText = storyboard.platform.replace(/_/g, ' ').toUpperCase();
  const badgeTextColor = pickHighContrast(c.accent, [c.ink, c.accent3, c.paper, cap.color]);
  const subtitleColor = pickHighContrast(c.paper, [cap.highlight_color, textColor]);
  const bgPath = cover.background_image && existsSync(cover.background_image)
    ? cover.background_image
    : (storyboard.scenes?.[0]?.background_image && existsSync(storyboard.scenes[0].background_image)
      ? storyboard.scenes[0].background_image
      : null);

  const safeBg = bgPath
    ? `linear-gradient(160deg, ${hexToRgba(c.paper, 0.62)}, ${hexToRgba(c.paper, 0.80)})`
    : cardCss.bg;
  const dims = resolveAspectDimensions(storyboard);
  const safe = scaleSafeZones(styleProfile.safe_zones, dims);
  // center_4x5 safe zone: tallest 4:5 box that fits the canvas, vertically centered (285/1350 on 9:16).
  const safeH = Math.min(dims.height, Math.round(dims.width * 1.25));
  const safeTop = Math.round((dims.height - safeH) / 2);

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  ${fontFaceCss}
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: ${dims.width}px;
    height: ${dims.height}px;
    overflow: hidden;
    position: relative;
    background: ${outerBg};
    color: ${textColor};
    font-family: "${f.text}", system-ui, sans-serif;
  }
  .bg-art {
    position: absolute;
    inset: 0;
    width: ${dims.width}px;
    height: ${dims.height}px;
    object-fit: cover;
  }
  .bg-scrim {
    position: absolute;
    inset: 0;
    background: radial-gradient(circle at 50% 45%, ${hexToRgba(c.paper, 0.34)}, ${hexToRgba(c.paper, 0.82)} 78%);
  }
  .safe-4x5 {
    position: absolute;
    left: ${safe.left_px}px;
    right: ${safe.right_px}px;
    top: ${safeTop}px;
    height: ${safeH}px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    text-align: center;
    padding: 48px;
    border-radius: ${cardCss.radius};
    background: ${safeBg};
    border: ${bgPath ? `4px solid ${hexToRgba(c.accent, 0.72)}` : cardCss.border};
    box-shadow: ${cardCss.shadow};
    ${bgPath ? '' : cardCss.extra}
  }
  .badge {
    display: inline-block;
    padding: 14px 34px;
    border-radius: ${badgeRadius};
    background: ${c.accent};
    color: ${badgeTextColor};
    font-family: "${f.display}", system-ui, sans-serif;
    font-weight: 900;
    font-size: 32px;
    letter-spacing: 2px;
    margin-bottom: 44px;
    box-shadow: 0 8px 24px ${hexToRgba(c.paper, 0.5)};
  }
  .title {
    font-family: "${f.display}", system-ui, sans-serif;
    font-weight: 900;
    font-size: 104px;
    line-height: 1.02;
    color: ${textColor};
    margin-bottom: 32px;
    text-shadow: 0 8px 30px ${hexToRgba(c.paper, 0.85)};
  }
  .subtitle {
    font-family: "${f.text}", system-ui, sans-serif;
    font-weight: 700;
    font-size: 46px;
    line-height: 1.28;
    color: ${subtitleColor};
    max-width: 820px;
    text-shadow: 0 4px 18px ${hexToRgba(c.paper, 0.8)};
  }
  .accent-bar {
    width: 200px;
    height: 12px;
    border-radius: 6px;
    background: ${c.accent2};
    margin-top: 48px;
  }
</style>
</head>
<body>
  ${bgPath ? `<img class="bg-art" src="file://${bgPath}" /><div class="bg-scrim"></div>` : ''}
  <div class="safe-4x5">
    <div class="badge">${escapeHtml(badgeText)}</div>
    <h1 class="title">${escapeHtml(cover.title)}</h1>
    ${cover.subtitle ? `<p class="subtitle">${escapeHtml(cover.subtitle)}</p>` : ''}
    <div class="accent-bar"></div>
  </div>
</body>
</html>`;
}

/*
 * variant: 'card' (legacy full card: HUD + headline + static caption box, used as split secondary)
 *          'backdrop' (faceless base layer: headline + motion card only; HUD and animated word-pop
 *          captions are composited on top by the caption overlay timeline).
 */
export function buildSceneHtml({ scene, totalScenes, storyboard, styleProfile, variant = 'card' }) {
  const c = styleProfile.colors;
  const f = styleProfile.fonts;
  const cap = styleProfile.captions;
  const dims = resolveAspectDimensions(storyboard);
  const safe = scaleSafeZones(styleProfile.safe_zones, dims);
  const isBackdrop = variant === 'backdrop';
  const highlight = resolveHighlightColor(storyboard, styleProfile).color;
  const captionPosition = resolveCaptionPosition(storyboard, styleProfile);
  const sy = dims.height / 1920;
  // Backdrop: keep the headline card clear of wherever the animated captions will land.
  const stageJustify = !isBackdrop
    ? 'space-between'
    : captionPosition === 'center'
      ? 'flex-start'
      : captionPosition === 'top'
        ? 'flex-end'
        : 'center';
  const heroOffsetCss = isBackdrop && captionPosition === 'center' ? `margin-top: ${Math.round(40 * sy)}px;` : '';
  const progressPct = Math.round((scene.n / totalScenes) * 100);
  const textColor = pickHighContrast(c.paper, [c.accent3, c.ink, cap.color]);
  const badgeTextColor = pickHighContrast(c.accent, [c.ink, c.accent3, c.paper, cap.color]);
  const captionBgColor = pickHighContrast(cap.color, [c.ink, c.paper, c.accent3]);
  const bgCaption = cap.background_box ? hexToRgba(captionBgColor, 0.85) : 'transparent';
  const visualMeta = resolveThemeVisualMeta(styleProfile.style_id, styleProfile.theme);
  const fontFaceCss = buildCombinedFontCss(visualMeta?.theme || styleProfile.theme, styleProfile);
  const cardCss = buildCardLookCss(visualMeta?.look?.card, visualMeta?.look?.radius, c, textColor);
  const isFullTheme = String(styleProfile.style_id || '').startsWith('theme:');
  const outerBg = isFullTheme && visualMeta?.frame?.background
    ? visualMeta.frame.background
    : `linear-gradient(175deg, ${c.paper} 0%, ${hexToRgba(c.paper, 0.96)} 100%)`;

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  ${fontFaceCss}
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: ${dims.width}px;
    height: ${dims.height}px;
    overflow: hidden;
    background: ${outerBg};
    color: ${textColor};
    font-family: "${f.text}", system-ui, sans-serif;
  }
  .glow {
    position: absolute;
    inset: 0;
    background: radial-gradient(circle at 50% 35%, ${hexToRgba(c.accent, 0.22)}, transparent 62%);
  }
  .stage {
    position: relative;
    width: 100%;
    height: 100%;
    padding: ${safe.top_px}px ${safe.right_px}px ${safe.bottom_px}px ${safe.left_px}px;
    display: flex;
    flex-direction: column;
    justify-content: ${stageJustify};
  }
  .top-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 24px;
  }
  .pill {
    display: inline-block;
    padding: 12px 28px;
    border-radius: 999px;
    background: ${hexToRgba(c.accent2, 0.22)};
    border: 2px solid ${c.accent2};
    color: ${textColor};
    font-family: "${f.display}", system-ui, sans-serif;
    font-weight: 700;
    font-size: 28px;
    letter-spacing: 1px;
  }
  .progress-track {
    flex: 1;
    height: 10px;
    border-radius: 999px;
    background: ${hexToRgba(textColor, 0.16)};
    overflow: hidden;
  }
  .progress-fill {
    width: ${progressPct}%;
    height: 100%;
    background: ${c.accent};
  }
  .hero-card {
    background: ${cardCss.bg};
    border: ${cardCss.border};
    border-radius: ${cardCss.radius};
    padding: 56px 48px;
    box-shadow: ${cardCss.shadow};
    ${cardCss.extra}
    ${heroOffsetCss}
    text-align: center;
  }
  .on-screen {
    font-family: "${f.display}", system-ui, sans-serif;
    font-weight: 900;
    font-size: 76px;
    line-height: 1.08;
    color: ${textColor};
  }
  .caption-box {
    background: ${bgCaption};
    border-left: 8px solid ${highlight};
    border-radius: 20px;
    padding: 28px 34px;
  }
  .caption-text {
    font-family: "${cap.font}", system-ui, sans-serif;
    font-weight: ${cap.weight};
    font-size: 40px;
    line-height: 1.3;
    color: ${cap.color};
  }
  .motion-card {
    margin-top: 24px;
    padding: 22px 26px;
    border-radius: 18px;
    background: ${hexToRgba(c.paper, 0.92)};
    border: 2px solid ${c.accent2};
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .motion-card-title {
    font-family: "${f.display}", system-ui, sans-serif;
    font-size: 26px;
    font-weight: 800;
    letter-spacing: 1px;
    text-transform: uppercase;
    color: ${c.accent2};
  }
  .motion-card-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 16px;
    font-size: 28px;
    font-weight: 700;
    color: ${textColor};
    padding: 8px 0;
    border-bottom: 1px solid ${hexToRgba(textColor, 0.14)};
  }
  .motion-card-row:last-child { border-bottom: none; }
  .motion-card-val { color: ${c.accent}; font-weight: 800; }
  .watermark-tag {
    font-size: 22px;
    font-weight: 700;
    letter-spacing: 1px;
    color: ${hexToRgba(textColor, 0.65)};
  }
</style>
</head>
<body>
  <div class="glow"></div>
  <div class="stage">
    ${isBackdrop ? '' : `<div class="top-bar">
      ${storyboard?.hud_mode === 'cinematic'
        ? (scene.source_badge ? `<span class="pill">${escapeHtml(scene.source_badge)}</span>` : '')
        : `<span class="pill">SCENE ${scene.n} / ${totalScenes}</span>`}
      <div class="progress-track"><div class="progress-fill"></div></div>
      ${storyboard?.watermark ? `<span class="watermark-tag">${escapeHtml(storyboard.watermark)}</span>` : ''}
    </div>`}
    <div class="hero-card">
      <div class="on-screen">${escapeHtml(scene.on_screen_text || storyboard.cover.title)}</div>
      ${scene.motion_card ? `<div class="motion-card">
        <div class="motion-card-title">${escapeHtml(scene.motion_card.title || scene.motion_card.type || 'TELEMETRY')}</div>
        ${(scene.motion_card.items || []).map((it) => `<div class="motion-card-row"><span>${it.checked === true ? '✓ ' : it.checked === false ? '✕ ' : ''}${escapeHtml(it.label || '')}</span><span class="motion-card-val">${escapeHtml(it.value || '')}</span></div>`).join('')}
      </div>` : ''}
    </div>
    ${isBackdrop ? '' : `<div class="caption-box">
      <div class="caption-text">${escapeHtml(scene.script)}</div>
    </div>`}
  </div>
</body>
</html>`;
}

export function buildCaptionOverlayHtml({
  scene,
  totalScenes,
  storyboard = {},
  styleProfile,
  chunkWords = [],
  activeWordIndex = -1,
  hasPip = false,
  showHeadline = true,
}) {
  const c = styleProfile.colors;
  const f = styleProfile.fonts;
  const cap = styleProfile.captions;
  const dims = resolveAspectDimensions(storyboard);
  const sy = dims.height / 1920;
  const safe = scaleSafeZones(styleProfile.safe_zones, dims);
  const pip = resolvePipGeometry(dims);
  const captionPosition = resolveCaptionPosition(storyboard, styleProfile);
  const highlight = resolveHighlightColor(storyboard, styleProfile);
  const progressPct = Math.round((scene.n / totalScenes) * 100);
  const textColor = pickHighContrast(c.paper, [c.accent3, c.ink, cap.color]);
  const badgeTextColor = pickHighContrast(c.accent, [c.ink, c.accent3, c.paper, cap.color]);
  const outlineColor = pickHighContrast(cap.color, [c.ink, c.paper]);
  const captionPreset = resolveCaptionPreset(storyboard, styleProfile);
  // An explicit storyboard highlightColor is honored verbatim; otherwise keep the preset highlight (then accent)
  // as long as it reads at WCAG 4.5:1 against the near-black stroke every viral preset sits on, else fall back to white.
  const legibleHighlight = [highlight.color, c.accent].find((hex) => hex && contrastRatio(NEUTRAL.nearBlack, hex) >= 4.5);
  const activeTextColor = highlight.explicit ? highlight.color : (legibleHighlight || NEUTRAL.white);
  const presetCss = buildCaptionPresetCss({ captionPreset, cap, f, highlightColor: highlight.color, activeTextColor, outlineColor, dims });
  const captionStageCss = captionPosition === 'top'
    ? `top: ${safe.top_px + Math.round(200 * sy)}px;`
    : captionPosition === 'center'
      ? 'top: 50%; transform: translateY(-50%);'
      : `bottom: ${safe.bottom_px + Math.round(60 * sy)}px;`;
  const visualMeta = resolveThemeVisualMeta(styleProfile.style_id, styleProfile.theme);
  const fontFaceCss = buildCombinedFontCss(visualMeta?.theme || styleProfile.theme, styleProfile);
  const headline = showHeadline ? (scene.on_screen_text || '').trim() : '';

  const wordsHtml = chunkWords.map((w, idx) => {
    const isActive = idx === activeWordIndex;
    return `<span class="word${isActive ? ' active' : ''}">${escapeHtml(w.text)}</span>`;
  }).join(' ');

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  ${fontFaceCss}
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: ${dims.width}px;
    height: ${dims.height}px;
    overflow: hidden;
    background: transparent;
    font-family: "${f.text}", system-ui, sans-serif;
  }
  .top-scrim {
    position: absolute;
    left: 0;
    right: 0;
    top: 0;
    height: ${safe.top_px + Math.round(220 * sy)}px;
    background: linear-gradient(to bottom, ${hexToRgba(c.paper, 0.82)} 0%, ${hexToRgba(c.paper, 0.38)} 60%, transparent 100%);
  }
  .bottom-scrim {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: ${safe.bottom_px + Math.round(420 * sy)}px;
    background: linear-gradient(to top, ${hexToRgba(c.paper, 0.88)} 0%, ${hexToRgba(c.paper, 0.52)} 58%, transparent 100%);
  }
  .top-hud {
    position: absolute;
    left: ${safe.left_px}px;
    right: ${safe.right_px}px;
    top: ${Math.max(48, safe.top_px - 36)}px;
    display: flex;
    flex-direction: column;
    gap: 20px;
  }
  .top-bar {
    display: flex;
    align-items: center;
    gap: 20px;
  }
  .pill {
    display: inline-block;
    padding: 10px 24px;
    border-radius: 999px;
    background: ${hexToRgba(c.paper, 0.84)};
    border: 2px solid ${c.accent2};
    color: ${textColor};
    font-family: "${f.display}", system-ui, sans-serif;
    font-weight: 800;
    font-size: 26px;
    letter-spacing: 1px;
  }
  .progress-track {
    flex: 1;
    height: 10px;
    border-radius: 999px;
    background: ${hexToRgba(textColor, 0.22)};
    overflow: hidden;
  }
  .progress-fill {
    width: ${progressPct}%;
    height: 100%;
    background: ${c.accent};
  }
  .headline-wrap {
    display: flex;
    justify-content: center;
  }
  .headline-pill {
    display: inline-block;
    padding: 14px 30px;
    border-radius: 16px;
    background: ${c.accent};
    color: ${badgeTextColor};
    border: 4px solid ${outlineColor};
    box-shadow: 6px 6px 0 ${outlineColor};
    font-family: "${f.display}", system-ui, sans-serif;
    font-weight: 900;
    font-size: 40px;
    letter-spacing: 1.5px;
    text-transform: uppercase;
    text-align: center;
  }
  .caption-stage {
    position: absolute;
    left: ${safe.left_px}px;
    right: ${safe.right_px}px;
    ${captionStageCss}
    display: flex;
    justify-content: center;
    align-items: center;
    text-align: center;
    min-height: 180px;
  }
${presetCss}
  .pip-ring {
    position: absolute;
    right: ${pip.right}px;
    top: ${pip.top}px;
    width: ${pip.size}px;
    height: ${pip.size}px;
    border-radius: 50%;
    border: 8px solid ${c.accent};
    box-shadow: 0 12px 32px ${hexToRgba(outlineColor, 0.75)};
    pointer-events: none;
  }
  .hud-telemetry {
    align-self: flex-end;
    padding: 14px 22px;
    border-radius: 14px;
    background: ${hexToRgba(c.paper, 0.88)};
    border: 2px solid ${c.accent2};
    color: ${textColor};
    display: flex;
    flex-direction: column;
    gap: 4px;
    max-width: 440px;
  }
  .hud-telemetry-label {
    font-size: 20px;
    font-weight: 700;
    letter-spacing: 1px;
    text-transform: uppercase;
    color: ${c.accent2};
  }
  .hud-telemetry-value {
    font-family: "${f.display}", system-ui, sans-serif;
    font-size: 32px;
    font-weight: 900;
    color: ${c.accent};
  }
  .hud-motion-card {
    padding: 16px 22px;
    border-radius: 16px;
    background: ${hexToRgba(c.paper, 0.88)};
    border: 2px solid ${c.accent2};
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .hud-motion-title {
    font-family: "${f.display}", system-ui, sans-serif;
    font-size: 22px;
    font-weight: 800;
    letter-spacing: 1px;
    text-transform: uppercase;
    color: ${c.accent2};
  }
  .hud-motion-row {
    display: flex;
    justify-content: space-between;
    gap: 16px;
    font-size: 24px;
    font-weight: 700;
    color: ${textColor};
  }
  .hud-motion-val { color: ${c.accent}; font-weight: 800; }
  .watermark-hud {
    font-size: 22px;
    font-weight: 700;
    letter-spacing: 1px;
    color: ${hexToRgba(textColor, 0.65)};
  }
</style>
</head>
<body>
  <div class="top-scrim"></div>
  <div class="bottom-scrim"></div>
  ${hasPip ? '<div class="pip-ring"></div>' : ''}
  <div class="top-hud">
    <div class="top-bar">
      ${storyboard?.hud_mode === 'cinematic'
        ? (scene.source_badge ? `<span class="pill">${escapeHtml(scene.source_badge)}</span>` : '')
        : `<span class="pill">SCENE ${scene.n} / ${totalScenes}</span>`}
      <div class="progress-track"><div class="progress-fill"></div></div>
      ${storyboard?.watermark ? `<span class="watermark-hud">${escapeHtml(storyboard.watermark)}</span>` : ''}
    </div>
    ${headline ? `<div class="headline-wrap"><div class="headline-pill">${escapeHtml(headline)}</div></div>` : ''}
    ${scene.hud_metric ? `<div class="hud-telemetry">
      <div class="hud-telemetry-label">${escapeHtml(scene.hud_metric.label || 'TELEMETRY')}</div>
      <div class="hud-telemetry-value">${escapeHtml(scene.hud_metric.value || '')}${scene.hud_metric.status ? ` · ${escapeHtml(scene.hud_metric.status)}` : ''}</div>
    </div>` : ''}
    ${scene.motion_card ? `<div class="hud-motion-card">
      <div class="hud-motion-title">${escapeHtml(scene.motion_card.title || scene.motion_card.type || 'CHECKLIST')}</div>
      ${(scene.motion_card.items || []).map((it) => `<div class="hud-motion-row"><span>${it.checked === true ? '✓ ' : it.checked === false ? '✕ ' : ''}${escapeHtml(it.label || '')}</span><span class="hud-motion-val">${escapeHtml(it.value || '')}</span></div>`).join('')}
    </div>` : ''}
  </div>
  <div class="caption-stage" data-position="${captionPosition}" data-preset="${captionPreset}" data-aspect="${dims.aspect}">
    ${chunkWords.length > 0 ? `<div class="caption-line">${wordsHtml}</div>` : ''}
  </div>
</body>
</html>`;
}

function renderHtmlToPng(chromeBin, htmlPath, pngPath, dims = ASPECT_DIMENSIONS['9:16']) {
  runOrThrow(chromeBin, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--hide-scrollbars',
    `--window-size=${dims.width},${dims.height}`,
    `--screenshot=${pngPath}`,
    `file://${htmlPath}`,
  ], `Chrome screenshot ${pngPath}`);
}

async function renderOverlayPngsWithCdp(chromeBin, tasks, dims = ASPECT_DIMENSIONS['9:16']) {
  if (!tasks || tasks.length === 0) return;
  const chrome = spawn(chromeBin, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--hide-scrollbars',
    '--remote-debugging-port=0',
    `--window-size=${dims.width},${dims.height}`,
    'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });

  let ws = null;
  try {
    const port = await new Promise((resolvePort, rejectPort) => {
      let buf = '';
      const timer = setTimeout(() => rejectPort(new Error('Chrome CDP port timeout')), 10_000);
      chrome.stderr.on('data', (chunk) => {
        buf += chunk.toString();
        const m = buf.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
        if (m) {
          clearTimeout(timer);
          resolvePort(Number(m[1]));
        }
      });
      chrome.on('exit', (code) => {
        clearTimeout(timer);
        rejectPort(new Error(`Chrome exited early (${code})`));
      });
    });

    const targetsRes = await fetch(`http://127.0.0.1:${port}/json/list`);
    const targets = await targetsRes.json();
    const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
    if (!pageTarget?.webSocketDebuggerUrl) {
      throw new Error('No Chrome CDP page target found');
    }

    ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((resolveOpen, rejectOpen) => {
      ws.addEventListener('open', resolveOpen, { once: true });
      ws.addEventListener('error', rejectOpen, { once: true });
    });

    let nextId = 1;
    const pending = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message || 'CDP error'));
        else res(msg.result);
      }
    });

    const sendCdp = (method, params = {}) => new Promise((res, rej) => {
      const id = nextId++;
      pending.set(id, { res, rej });
      ws.send(JSON.stringify({ id, method, params }));
    });

    await sendCdp('Page.enable');
    const { frameTree } = await sendCdp('Page.getFrameTree');
    const frameId = frameTree.frame.id;
    await sendCdp('Emulation.setDeviceMetricsOverride', {
      width: dims.width,
      height: dims.height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await sendCdp('Emulation.setDefaultBackgroundColorOverride', {
      color: { r: 0, g: 0, b: 0, a: 0 },
    });

    for (const task of tasks) {
      await sendCdp('Page.setDocumentContent', { frameId, html: task.html });
      await sendCdp('Runtime.evaluate', { expression: 'document.fonts.ready', awaitPromise: true });
      const { data } = await sendCdp('Page.captureScreenshot', { format: 'png', omitBackground: true });
      writeFileSync(task.pngPath, Buffer.from(data, 'base64'));
    }
  } finally {
    try { ws?.close(); } catch {}
    try { chrome.kill('SIGKILL'); } catch {}
  }
}

export function resolveFootageTrim(scene) {
  const inMs = scene?.media?.footage_in_ms;
  const outMs = scene?.media?.footage_out_ms;
  const startS = Number.isInteger(inMs) && inMs >= 0
    ? inMs / 1000
    : (Number(scene?.video_start_s) || 0);
  const clipDurS = Number.isInteger(outMs) && outMs > (Number.isInteger(inMs) ? inMs : 0)
    ? (outMs - (Number.isInteger(inMs) ? inMs : 0)) / 1000
    : null;
  return { startS, clipDurS };
}

function buildPipCompositeTail({ pipInputIndex, maskInputIndex, overlayInputIndex, dims }) {
  const pip = resolvePipGeometry(dims);
  return `[${pipInputIndex}:v]scale=${pip.size}:${pip.size}:force_original_aspect_ratio=increase,crop=${pip.size}:${pip.size},setsar=1,format=rgba[piprgb];[${maskInputIndex}:v]format=gray[pipm];[piprgb][pipm]alphamerge[bubble];[bg][bubble]overlay=W-w-${pip.right}:${pip.top}:shortest=1[bgpip];[bgpip][${overlayInputIndex}:v]overlay=0:0:shortest=1,format=yuv420p[v]`;
}

export function buildSplitFilterComplex({
  layout = 'split_top',
  eqFilter = 'eq=contrast=1:saturation=1',
  fadeIn = '',
  hasPip = false,
  trimFilter = '',
  dims = ASPECT_DIMENSIONS['9:16'],
}) {
  const w = dims.width;
  // Both halves must stay even for yuv420p (1350 -> 676 + 674).
  const primaryH = Math.ceil(dims.height / 4) * 2;
  const secondaryH = dims.height - primaryH;
  const primaryChain = trimFilter
    ? `[0:v]${trimFilter},scale=${w}:${primaryH}:force_original_aspect_ratio=increase,crop=${w}:${primaryH},setsar=1[p]`
    : `[0:v]scale=${w}:${primaryH}:force_original_aspect_ratio=increase,crop=${w}:${primaryH},setsar=1[p]`;
  const secondaryChain = `[1:v]scale=${w}:${secondaryH}:force_original_aspect_ratio=increase,crop=${w}:${secondaryH},setsar=1[s]`;
  const stackOrder = layout === 'split_bottom' ? '[s][p]' : '[p][s]';
  const stackChain = `${stackOrder}vstack=inputs=2,${eqFilter}${fadeIn}[bg]`;
  const tail = hasPip
    ? buildPipCompositeTail({ pipInputIndex: 4, maskInputIndex: 5, overlayInputIndex: 2, dims })
    : `[bg][2:v]overlay=0:0:shortest=1,format=yuv420p[v]`;
  return `${primaryChain};${secondaryChain};${stackChain};${tail}`;
}

async function synthesizeElevenLabsAudio({
  text,
  voiceId,
  apiKey,
  outWav,
  workDir,
  sceneN,
  ffmpegBin,
  ffprobeBin,
  model = 'eleven_multilingual_v2',
  voiceSettings = {},
  apiBase = process.env.ELEVENLABS_API_BASE || 'https://api.elevenlabs.io/v1',
}) {
  const base = apiBase.replace(/\/$/, '');
  const tsUrl = `${base}/text-to-speech/${encodeURIComponent(voiceId)}/with-timestamps?output_format=mp3_44100_192`;
  const stability = typeof voiceSettings.stability === 'number' ? voiceSettings.stability : 0.45;
  const similarityBoost = typeof voiceSettings.similarity_boost === 'number' ? voiceSettings.similarity_boost : 0.8;
  const style = typeof voiceSettings.style === 'number' ? voiceSettings.style : 0.2;
  const speed = typeof voiceSettings.speed === 'number'
    ? Math.min(1.3, Math.max(0.7, voiceSettings.speed))
    : 1.0;

  let modelUsed = model || 'eleven_multilingual_v2';
  const makePayload = (m) => JSON.stringify({
    text,
    model_id: m,
    voice_settings: {
      stability,
      similarity_boost: similarityBoost,
      style,
      use_speaker_boost: true,
    },
  });

  let res = await fetch(tsUrl, {
    method: 'POST',
    headers: {
      'xi-api-key': apiKey,
      'content-type': 'application/json',
      accept: 'application/json',
    },
    body: makePayload(modelUsed),
  });

  // Fallback from eleven_v3 to eleven_multilingual_v2 on 400/422 (matches audio_elevenlabs.py)
  if (!res.ok && modelUsed === 'eleven_v3' && (res.status === 400 || res.status === 422)) {
    modelUsed = 'eleven_multilingual_v2';
    res = await fetch(tsUrl, {
      method: 'POST',
      headers: {
        'xi-api-key': apiKey,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: makePayload(modelUsed),
    });
  }

  const mp3Path = join(workDir, `scene-${sceneN}.mp3`);
  let words = [];

  if (res.ok && (res.headers.get('content-type') || '').includes('application/json')) {
    const json = await res.json();
    if (!json.audio_base64) {
      throw new Error('ElevenLabs with-timestamps response missing audio_base64');
    }
    writeFileSync(mp3Path, Buffer.from(json.audio_base64, 'base64'));
    words = parseWordTimingsFromAlignment(json.alignment || json.normalized_alignment);
  } else {
    if (!res.ok) {
      if (res.status === 404 || res.status === 405) {
        res = await fetch(`${base}/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_192`, {
          method: 'POST',
          headers: {
            'xi-api-key': apiKey,
            'content-type': 'application/json',
            accept: 'audio/mpeg',
          },
          body: makePayload(modelUsed),
        });
      }
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`ElevenLabs TTS failed (HTTP ${res.status}): ${errText.slice(0, 200)}`);
      }
    }
    const audioBuf = Buffer.from(await res.arrayBuffer());
    writeFileSync(mp3Path, audioBuf);
  }

  const speedArgs = Math.abs(speed - 1.0) > 0.005 ? ['-af', `atempo=${speed.toFixed(3)}`] : [];
  runOrThrow(ffmpegBin, ['-y', '-i', mp3Path, ...speedArgs, '-ar', '48000', '-ac', '2', outWav], `Convert ElevenLabs audio scene ${sceneN}`);
  const dur = probeDuration(ffprobeBin, outWav);
  if (words.length > 0 && Math.abs(speed - 1.0) > 0.005) {
    words = words.map((w) => ({
      text: w.text,
      start: Number((w.start / speed).toFixed(3)),
      end: Number((w.end / speed).toFixed(3)),
    }));
  }
  if (words.length === 0) {
    words = distributeWordTimings(text, Math.max(dur, 1));
  }
  return { backend: 'elevenlabs', model_used: modelUsed, duration: Math.max(dur, 1), words };
}

function synthesizeKokoroAudio({ scene, storyboard, outWav, workDir, ffmpegBin, ffprobeBin, caps }) {
  const voiceScript = join(ENGINE_ROOT, 'pipeline', 'voice.py');
  if (!existsSync(voiceScript) || !caps.tools.python?.available || !caps.modes.voice_kokoro) {
    return null;
  }
  const projDir = join(workDir, `kokoro-scene-${scene.n}`);
  mkdirSync(projDir, { recursive: true });
  const shotId = `scene_${scene.n}`;
  const miniBoard = {
    voice: {
      provider: 'kokoro',
      voice: storyboard.voice?.voice_id || 'af_heart',
      speed: typeof storyboard.voice?.settings?.speed === 'number' ? storyboard.voice.settings.speed : 1.0,
    },
    shots: [{ id: shotId, narration: scene.script }],
  };
  writeFileSync(join(projDir, 'storyboard.json'), JSON.stringify(miniBoard, null, 2), 'utf8');
  const res = spawnSync(
    caps.tools.python.path || 'python3',
    [voiceScript, projDir, caps.tools.kokoro.models_dir],
    { encoding: 'utf8', timeout: 60_000 },
  );
  const rawWav = join(projDir, 'voice', `${shotId}.wav`);
  if (res.status !== 0 || !existsSync(rawWav)) {
    return null;
  }
  runOrThrow(ffmpegBin, ['-y', '-i', rawWav, '-ar', '48000', '-ac', '2', outWav], `Convert Kokoro audio scene ${scene.n}`);
  const dur = probeDuration(ffprobeBin, outWav);
  let words = [];
  const voiceJsonPath = join(projDir, 'voice', 'voice.json');
  if (existsSync(voiceJsonPath)) {
    try {
      const parsed = JSON.parse(readFileSync(voiceJsonPath, 'utf8'));
      words = parsed?.shots?.[shotId]?.words || [];
    } catch {}
  }
  const finalDur = Math.max(dur, scene.seconds);
  if (words.length === 0) words = distributeWordTimings(scene.script, finalDur);
  return { backend: 'kokoro', model_used: 'kokoro-v1.1', duration: finalDur, words };
}

async function synthesizeSceneAudio({ scene, storyboard, outWav, workDir, ffmpegBin, ffprobeBin, caps }) {
  if (storyboard.voice?.provider === 'elevenlabs') {
    const voiceId = storyboard.voice.voice_id;
    const apiKey = process.env.ELEVENLABS_API_KEY;
    if (!voiceId) {
      throw new Error('ElevenLabs voice_id is required when voice.provider is elevenlabs');
    }
    if (!apiKey) {
      throw new Error('KEY_MISSING: ELEVENLABS_API_KEY is required when voice.provider is elevenlabs');
    }
    const el = await synthesizeElevenLabsAudio({
      text: scene.script,
      voiceId,
      apiKey,
      outWav,
      workDir,
      sceneN: scene.n,
      ffmpegBin,
      ffprobeBin,
      model: storyboard.voice.model_id || 'eleven_multilingual_v2',
      voiceSettings: storyboard.voice.settings || {},
    });
    const dur = el.duration >= 1.5 ? Number((el.duration + 0.35).toFixed(2)) : Math.max(el.duration, scene.seconds);
    return { backend: 'elevenlabs', model_used: el.model_used, duration: dur, words: el.words };
  }
  if (storyboard.voice?.provider === 'kokoro' && caps.modes.voice_kokoro) {
    const kokoroRes = synthesizeKokoroAudio({ scene, storyboard, outWav, workDir, ffmpegBin, ffprobeBin, caps });
    if (kokoroRes) return kokoroRes;
  }
  if (caps.tools.macos_say?.available) {
    const aiffPath = outWav.replace(/\.wav$/, '.aiff');
    runOrThrow('/usr/bin/say', ['-o', aiffPath, scene.script], `macOS say scene ${scene.n}`);
    runOrThrow(ffmpegBin, ['-y', '-i', aiffPath, '-ar', '48000', '-ac', '2', outWav], `Convert audio scene ${scene.n}`);
    const dur = probeDuration(ffprobeBin, outWav);
    const finalDur = Math.max(dur, scene.seconds);
    return { backend: 'macos_say_draft', model_used: null, duration: finalDur, words: distributeWordTimings(scene.script, finalDur) };
  }
  runOrThrow(ffmpegBin, [
    '-y', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo',
    '-t', String(scene.seconds),
    outWav,
  ], `Silent audio scene ${scene.n}`);
  return { backend: 'ffmpeg_silence_fallback', model_used: null, duration: scene.seconds, words: distributeWordTimings(scene.script, scene.seconds) };
}

function buildSceneOverlayTimeline({ scene, totalScenes, storyboard = {}, styleProfile, words, totalDur, workDir, hasPip = false, showHeadline = true }) {
  const chunking = resolveCaptionChunking(resolveCaptionPreset(storyboard, styleProfile));
  const chunks = groupWordsIntoChunks(words, chunking.maxWords, chunking.maxChars);
  const events = [];
  const tasks = [];

  const basePng = join(workDir, `scene-${scene.n}-ov-base.png`);
  tasks.push({
    pngPath: basePng,
    html: buildCaptionOverlayHtml({ scene, totalScenes, storyboard, styleProfile, chunkWords: [], activeWordIndex: -1, hasPip, showHeadline }),
  });

  let cursor = 0;
  let frameIdx = 0;
  for (const chunk of chunks) {
    for (let wi = 0; wi < chunk.length; wi++) {
      const w = chunk[wi];
      const nextWord = chunk[wi + 1];
      const wStart = Math.max(cursor, Number(w.start) || cursor);
      const rawEnd = nextWord ? Math.max(wStart + 0.05, Number(nextWord.start) || w.end) : Math.max(wStart + 0.08, Number(w.end) || wStart + 0.2);
      const wEnd = Math.min(totalDur, rawEnd);

      if (wStart - cursor > 0.04) {
        events.push({ pngPath: basePng, duration: Number((wStart - cursor).toFixed(3)) });
        cursor = wStart;
      }
      const dur = Math.max(0.04, wEnd - cursor);
      const pngPath = join(workDir, `scene-${scene.n}-ov-${frameIdx++}.png`);
      tasks.push({
        pngPath,
        html: buildCaptionOverlayHtml({ scene, totalScenes, storyboard, styleProfile, chunkWords: chunk, activeWordIndex: wi, hasPip, showHeadline }),
      });
      events.push({ pngPath, duration: Number(dur.toFixed(3)) });
      cursor += dur;
    }
  }

  if (totalDur - cursor > 0.02 || events.length === 0) {
    events.push({ pngPath: basePng, duration: Number(Math.max(0.05, totalDur - cursor).toFixed(3)) });
  }

  const concatPath = join(workDir, `scene-${scene.n}-captions.txt`);
  const lines = [];
  for (const ev of events) {
    const safePath = ev.pngPath.replace(/'/g, "'\\''");
    lines.push(`file '${safePath}'`);
    lines.push(`duration ${ev.duration.toFixed(3)}`);
  }
  lines.push(`file '${events[events.length - 1].pngPath.replace(/'/g, "'\\''")}'`);
  writeFileSync(concatPath, lines.join('\n') + '\n', 'utf8');

  return { concatPath, tasks };
}

export function kenBurnsExpr(sceneN, frames, dims = ASPECT_DIMENSIONS['9:16']) {
  const f = Math.max(frames, 2);
  const size = `${dims.width}x${dims.height}`;
  if (sceneN === 1) {
    // Hook punch-in: ease-out from 1.0 to 1.12 inside the first 2 s (or the whole scene if shorter), then hold.
    const hookFrames = Math.max(2, Math.min(f, HOOK_PUNCH_IN.seconds * HOOK_PUNCH_IN.fps));
    const delta = (HOOK_PUNCH_IN.zoomTo - HOOK_PUNCH_IN.zoomFrom).toFixed(2);
    return `zoompan=z='${HOOK_PUNCH_IN.zoomFrom.toFixed(1)}+${delta}*(1-pow(1-min(on/${hookFrames}\\,1)\\,3))':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${f}:s=${size}:fps=30`;
  }
  switch (sceneN % 4) {
    case 1:
      return `zoompan=z='1.0+0.12*on/${f}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${f}:s=${size}:fps=30`;
    case 2:
      return `zoompan=z='1.12-0.10*on/${f}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${f}:s=${size}:fps=30`;
    case 3:
      return `zoompan=z='1.08':x='(iw-iw/zoom)*on/${f}':y='ih/2-(ih/zoom/2)':d=${f}:s=${size}:fps=30`;
    default:
      return `zoompan=z='1.08':x='(iw-iw/zoom)*(1-on/${f})':y='ih/2-(ih/zoom/2)':d=${f}:s=${size}:fps=30`;
  }
}

export async function renderStoryboard({ storyboard, styleProfile, outDir }) {
  const caps = detectCapabilities();
  if (!caps.tools.ffmpeg.available) {
    throw new Error('ffmpeg is required for engine make');
  }
  if (!caps.tools.chrome.available) {
    throw new Error('Headless Chrome is required for engine make (set CHROME_PATH if installed elsewhere)');
  }
  if (storyboard.voice?.provider === 'elevenlabs' && !process.env.ELEVENLABS_API_KEY) {
    throw new Error('KEY_MISSING: ELEVENLABS_API_KEY is required when voice.provider is elevenlabs');
  }
  const wantsPipLipsync = Boolean(storyboard.pip_lipsync || storyboard.scenes.some((s) => s.pip_lipsync));
  if (wantsPipLipsync && !process.env.FAL_KEY) {
    throw new Error('KEY_MISSING: FAL_KEY is required when pip_lipsync is enabled');
  }
  const isAvatarMode = storyboard.mode === 'avatar';
  if (isAvatarMode && storyboard.character?.provider === 'fal' && !process.env.FAL_KEY) {
    throw Object.assign(new Error('KEY_MISSING: FAL_KEY is required for fal avatar lipsync'), { code: 'KEY_MISSING' });
  }

  const ffmpegBin = caps.tools.ffmpeg.path || 'ffmpeg';
  const ffprobeBin = caps.tools.ffprobe.path || 'ffprobe';
  const chromeBin = caps.tools.chrome.path;
  const dims = resolveAspectDimensions(storyboard);
  const transition = resolveTransition(storyboard);
  const wantsSilenceTrim = resolveTrimSilence(storyboard);
  const captionPosition = resolveCaptionPosition(storyboard, styleProfile);
  const highlight = resolveHighlightColor(storyboard, styleProfile);
  const captionPreset = resolveCaptionPreset(storyboard, styleProfile);

  const workDir = join(outDir, '_work');
  mkdirSync(workDir, { recursive: true });

  // 1. Render cover.jpg (aspect canvas, <= 2 MiB, centered 4:5 safe zone)
  const coverHtml = join(workDir, 'cover.html');
  const coverPng = join(workDir, 'cover.png');
  const coverJpg = join(outDir, 'cover.jpg');
  writeFileSync(coverHtml, buildCoverHtml({ storyboard, styleProfile }), 'utf8');
  renderHtmlToPng(chromeBin, coverHtml, coverPng, dims);
  runOrThrow(ffmpegBin, ['-y', '-i', coverPng, '-q:v', '3', coverJpg], 'Convert cover.jpg');
  const coverBytes = statSync(coverJpg).size;
  if (coverBytes > 2 * 1024 * 1024) {
    throw new Error(`cover.jpg exceeds 2 MiB limit (${coverBytes} bytes)`);
  }

  // 2. Synthesize audio for all scenes first (gives exact durations & word timings)
  let voiceBackend = 'ffmpeg_silence_fallback';
  let voiceModelUsed = null;
  const totalScenes = storyboard.scenes.length;
  const preparedScenes = [];
  const allOverlayTasks = [];
  const sceneStartTimes = {};
  let timelineCursor = 0;

  const silenceTrim = { enabled: wantsSilenceTrim, scenes_trimmed: 0, removed_s: 0 };

  // 2a. Voice pass: synthesize (and optionally silence-trim) every scene so durations are final.
  for (const scene of storyboard.scenes) {
    const wavPath = join(workDir, `scene-${scene.n}.wav`);
    const audioInfo = await synthesizeSceneAudio({
      scene,
      storyboard,
      outWav: wavPath,
      workDir,
      ffmpegBin,
      ffprobeBin,
      caps,
    });
    voiceBackend = audioInfo.backend;
    voiceModelUsed = audioInfo.model_used ?? null;
    let dur = audioInfo.duration;
    let words = audioInfo.words || [];
    if (wantsSilenceTrim) {
      const trimmed = trimSilenceWav({ ffmpegBin, ffprobeBin, wavPath, words });
      if (trimmed.applied) {
        dur = Math.max(0.8, Number((trimmed.duration + 0.25).toFixed(2)));
        words = trimmed.words;
        silenceTrim.scenes_trimmed += 1;
        silenceTrim.removed_s = Number((silenceTrim.removed_s + trimmed.removedS).toFixed(3));
      }
    }
    sceneStartTimes[scene.n] = Number(timelineCursor.toFixed(3));
    timelineCursor += dur;
    const hasVideoClip = Boolean(scene.video_clip && existsSync(scene.video_clip));
    const hasBgImage = !hasVideoClip && Boolean(scene.background_image && existsSync(scene.background_image));
    const hasPip = Boolean(scene.pip_video && existsSync(scene.pip_video));
    preparedScenes.push({ scene, wavPath, dur, words, hasVideoClip, hasBgImage, hasPip, overlayConcatPath: null, avatarPrimary: null });
  }

  // 2b. Avatar A-roll: slice the HeyGen master (or fal LatentSync result) into per-scene segments.
  //     layout 'pip' puts the avatar in the bubble over B-roll; any other layout makes it the primary clip.
  let avatarAssembly = null;
  if (isAvatarMode) {
    avatarAssembly = await assembleAvatarAroll({
      storyboard,
      preparedScenes,
      workDir,
      ffmpegBin,
      dims,
      lipsyncFn: lipsyncWithFal,
    });
    if (avatarAssembly.assembled) {
      for (const item of preparedScenes) {
        const seg = avatarAssembly.segments.get(item.scene.n);
        if (!seg) continue;
        const layout = item.scene.media?.layout || 'full';
        if (layout === 'pip') {
          item.effectivePipVideo = seg.videoPath;
          item.effectivePipStartS = seg.startS;
          item.hasPip = true;
        } else {
          item.avatarPrimary = { path: seg.videoPath, startS: seg.startS, provider: seg.provider };
          item.hasVideoClip = true;
          item.hasBgImage = false;
        }
      }
    }
  }

  // 2c. Caption pass: every scene (footage, B-roll, avatar, and faceless cards) gets synced word-pop captions.
  for (const item of preparedScenes) {
    const isCard = !item.hasVideoClip && !item.hasBgImage;
    const timeline = buildSceneOverlayTimeline({
      scene: item.scene,
      totalScenes,
      storyboard,
      styleProfile,
      words: item.words,
      totalDur: item.dur,
      workDir,
      hasPip: item.hasPip,
      // The faceless backdrop card already shows on_screen_text large; skip the duplicate headline pill.
      showHeadline: !isCard,
    });
    item.overlayConcatPath = timeline.concatPath;
    allOverlayTasks.push(...timeline.tasks);
  }

  // 2b. Optional ElevenLabs cinematic SFX + music_v1 generation (approved storyboard only)
  let cinematicAudio = null;
  if (
    (storyboard.audio?.sfx?.length || storyboard.audio?.music) &&
    process.env.ELEVENLABS_API_KEY
  ) {
    cinematicAudio = generateCinematicAudio({
      storyboard,
      workDir,
      includeVo: false,
      sceneStartTimes,
      totalDurationS: timelineCursor,
    });
  }

  // 3. Batch-render all transparent animated-caption PNGs via a single Chrome CDP session
  if (allOverlayTasks.length > 0) {
    await renderOverlayPngsWithCdp(chromeBin, allOverlayTasks, dims);
  }

  const anyPip = preparedScenes.some((item) => item.hasPip);
  if (wantsPipLipsync && anyPip) {
    const pipGroups = new Map();
    for (const item of preparedScenes) {
      // Avatar bubbles are already lip-synced upstream; only group raw pip_video scenes.
      if (!item.hasPip || item.effectivePipVideo || !item.scene.pip_video) continue;
      const key = item.scene.pip_video;
      if (!pipGroups.has(key)) pipGroups.set(key, []);
      pipGroups.get(key).push(item);
    }

    let groupIdx = 0;
    for (const [pipVideoPath, groupItems] of pipGroups.entries()) {
      const idx = groupIdx++;
      const audioListPath = join(workDir, `pip-group-${idx}-audio.txt`);
      writeFileSync(
        audioListPath,
        groupItems.map((it) => `file '${it.wavPath.replace(/'/g, "'\\''")}'`).join('\n') + '\n',
        'utf8',
      );
      const audioMp3Path = join(workDir, `pip-group-${idx}-audio.mp3`);
      runOrThrow(ffmpegBin, [
        '-y', '-f', 'concat', '-safe', '0', '-i', audioListPath,
        '-c:a', 'libmp3lame', '-b:a', '192k',
        audioMp3Path,
      ], `Concatenate PiP group ${idx} audio`);

      const groupDur = groupItems.reduce((sum, it) => sum + it.dur, 0);
      const initialStartS = Number(groupItems[0].scene.pip_start_s) || 0;
      const srcPath = join(workDir, `pip-group-${idx}-src.mp4`);
      const startArgs = initialStartS > 0 ? ['-ss', String(initialStartS)] : [];
      runOrThrow(ffmpegBin, [
        '-y', '-stream_loop', '-1', ...startArgs, '-i', pipVideoPath,
        '-t', groupDur.toFixed(2),
        '-vf', 'scale=512:512:force_original_aspect_ratio=increase,crop=512:512,setsar=1,fps=25,format=yuv420p',
        '-an', '-c:v', 'libx264', '-preset', 'fast', '-crf', '18',
        srcPath,
      ], `Prepare PiP group ${idx} base video`);

      const syncedPath = join(workDir, `pip-group-${idx}-synced.mp4`);
      await lipsyncWithFal({
        videoPath: srcPath,
        audioPath: audioMp3Path,
        outPath: syncedPath,
      });

      let groupCursor = 0;
      for (const it of groupItems) {
        it.effectivePipVideo = syncedPath;
        it.effectivePipStartS = Number(groupCursor.toFixed(3));
        groupCursor += it.dur;
      }
    }
  }

  const pipMaskPath = join(workDir, 'pip-mask.png');
  const pipGeo = resolvePipGeometry(dims);
  if (anyPip) {
    const half = pipGeo.size / 2;
    const r = half - 4;
    runOrThrow(ffmpegBin, [
      '-y', '-f', 'lavfi', '-i', `color=c=black:s=${pipGeo.size}x${pipGeo.size}:d=1`,
      '-vf', `format=gray,geq=lum='if(lte(pow(X-${half},2)+pow(Y-${half},2),${r}*${r}),255,0)'`,
      '-frames:v', '1', pipMaskPath,
    ], 'Generate circular PiP mask');
  }

  // 4. Encode each scene MP4 segment (avatar A-roll, real video_clip, Ken Burns B-roll, or faceless card + captions)
  const segmentPaths = [];
  const eqFilter = `eq=contrast=${styleProfile.grade.contrast}:saturation=${styleProfile.grade.saturation}`;
  const W = dims.width;
  const H = dims.height;
  // xfade blends neighbouring scenes; a per-scene fade-from-black would flash inside the blend.
  const useSceneFadeIn = transition.kind === 'none' || preparedScenes.length < 2;

  for (const item of preparedScenes) {
    const { scene, wavPath, dur, hasVideoClip, hasBgImage, hasPip, overlayConcatPath } = item;
    const segPath = join(workDir, `scene-${scene.n}.mp4`);
    const fadeIn = useSceneFadeIn && scene.n > 1 ? ',fade=t=in:st=0:d=0.14' : '';
    const pipPath = item.effectivePipVideo || scene.pip_video;
    const pipStartS = item.effectivePipVideo ? item.effectivePipStartS : (Number(scene.pip_start_s) || 0);
    const pipStartArgs = pipStartS > 0 ? ['-ss', pipStartS.toFixed(3)] : [];
    const pipInputs = hasPip ? ['-stream_loop', '-1', ...pipStartArgs, '-i', pipPath, '-loop', '1', '-i', pipMaskPath] : [];
    const compositeTail = hasPip
      ? buildPipCompositeTail({ pipInputIndex: 3, maskInputIndex: 4, overlayInputIndex: 1, dims })
      : `[bg][1:v]overlay=0:0:shortest=1,format=yuv420p[v]`;
    const primaryClipPath = item.avatarPrimary?.path || scene.video_clip;
    const primaryTrim = item.avatarPrimary
      ? { startS: item.avatarPrimary.startS, clipDurS: null }
      : resolveFootageTrim(scene);

    const layout = scene.media?.layout || 'full';
    const isSplit = (layout === 'split_top' || layout === 'split_bottom') && (hasVideoClip || hasBgImage);

    if (isSplit) {
      const { startS, clipDurS } = primaryTrim;
      const startArgs = hasVideoClip && startS > 0 ? ['-ss', startS.toFixed(3)] : [];
      const trimFilter = hasVideoClip && clipDurS !== null
        ? `trim=duration=${clipDurS.toFixed(3)},setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=${Math.max(0, dur - clipDurS + 0.5).toFixed(2)}`
        : '';
      let secondaryPath = scene.secondary_media_path && existsSync(scene.secondary_media_path)
        ? scene.secondary_media_path
        : null;
      let secondaryIsVideo = Boolean(secondaryPath && /\.(mp4|mov|webm|mkv)$/i.test(secondaryPath));
      if (!secondaryPath) {
        const cardHtml = join(workDir, `scene-${scene.n}-split-card.html`);
        const cardPng = join(workDir, `scene-${scene.n}-split-card.png`);
        writeFileSync(cardHtml, buildSceneHtml({ scene, totalScenes, storyboard, styleProfile }), 'utf8');
        renderHtmlToPng(chromeBin, cardHtml, cardPng, dims);
        secondaryPath = cardPng;
        secondaryIsVideo = false;
      }
      const primaryInputs = hasVideoClip
        ? ['-stream_loop', '-1', ...startArgs, '-i', primaryClipPath]
        : ['-loop', '1', '-i', scene.background_image];
      const secondaryInputs = secondaryIsVideo
        ? ['-stream_loop', '-1', '-i', secondaryPath]
        : ['-loop', '1', '-i', secondaryPath];
      const filterComplex = buildSplitFilterComplex({ layout, eqFilter, fadeIn, hasPip, trimFilter, dims });
      runOrThrow(ffmpegBin, [
        '-y',
        ...primaryInputs,
        ...secondaryInputs,
        '-f', 'concat', '-safe', '0', '-i', overlayConcatPath,
        '-i', wavPath,
        ...pipInputs,
        '-filter_complex', filterComplex,
        '-map', '[v]',
        '-map', '3:a',
        '-t', dur.toFixed(2),
        '-r', '30',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21',
        '-c:a', 'aac', '-b:a', '128k',
        '-shortest',
        segPath,
      ], `Encode split (${layout}) segment ${scene.n}`);
    } else if (hasVideoClip) {
      const { startS, clipDurS } = primaryTrim;
      const startArgs = startS > 0 ? ['-ss', startS.toFixed(3)] : [];
      const trimPrefix = clipDurS !== null
        ? `trim=duration=${clipDurS.toFixed(3)},setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=${Math.max(0, dur - clipDurS + 0.5).toFixed(2)},`
        : '';
      const filterComplex = `[0:v]${trimPrefix}scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,${eqFilter}${fadeIn}[bg];${compositeTail}`;
      runOrThrow(ffmpegBin, [
        '-y',
        '-stream_loop', '-1', ...startArgs, '-i', primaryClipPath,
        '-f', 'concat', '-safe', '0', '-i', overlayConcatPath,
        '-i', wavPath,
        ...pipInputs,
        '-filter_complex', filterComplex,
        '-map', '[v]',
        '-map', '2:a',
        '-t', dur.toFixed(2),
        '-r', '30',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21',
        '-c:a', 'aac', '-b:a', '128k',
        '-shortest',
        segPath,
      ], item.avatarPrimary ? `Encode avatar A-roll segment ${scene.n}` : `Encode video_clip segment ${scene.n}`);
    } else if (hasBgImage) {
      const frames = Math.max(2, Math.ceil(dur * 30));
      const kb = kenBurnsExpr(scene.n, frames, dims);
      const filterComplex = `[0:v]scale=${W * 2}:${H * 2}:force_original_aspect_ratio=increase,crop=${W * 2}:${H * 2},${kb},${eqFilter}${fadeIn}[bg];${compositeTail}`;
      runOrThrow(ffmpegBin, [
        '-y',
        '-i', scene.background_image,
        '-f', 'concat', '-safe', '0', '-i', overlayConcatPath,
        '-i', wavPath,
        ...pipInputs,
        '-filter_complex', filterComplex,
        '-map', '[v]',
        '-map', '2:a',
        '-t', dur.toFixed(2),
        '-r', '30',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21',
        '-c:a', 'aac', '-b:a', '128k',
        '-shortest',
        segPath,
      ], `Encode B-roll segment ${scene.n}`);
    } else {
      // Faceless: styled backdrop card + synced word-pop caption overlay (same HUD/caption system as footage).
      const htmlPath = join(workDir, `scene-${scene.n}.html`);
      const pngPath = join(workDir, `scene-${scene.n}.png`);
      writeFileSync(htmlPath, buildSceneHtml({ scene, totalScenes, storyboard, styleProfile, variant: 'backdrop' }), 'utf8');
      renderHtmlToPng(chromeBin, htmlPath, pngPath, dims);
      const filterComplex = `[0:v]scale=${W}:${H},setsar=1,${eqFilter}${fadeIn}[bg];${compositeTail}`;
      runOrThrow(ffmpegBin, [
        '-y',
        '-loop', '1', '-i', pngPath,
        '-f', 'concat', '-safe', '0', '-i', overlayConcatPath,
        '-i', wavPath,
        ...pipInputs,
        '-filter_complex', filterComplex,
        '-map', '[v]',
        '-map', '2:a',
        '-t', dur.toFixed(2),
        '-r', '30',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22',
        '-c:a', 'aac', '-b:a', '128k',
        '-shortest',
        segPath,
      ], `Encode faceless caption segment ${scene.n}`);
    }
    segmentPaths.push(segPath);
  }

  // 5. Join segments into video-raw.mp4: xfade transitions when requested (>= 2 scenes), else stream-copy concat.
  const videoPath = join(outDir, 'video.mp4');
  const rawVideoPath = join(workDir, 'video-raw.mp4');
  const segmentDurations = segmentPaths.map((p) => probeDuration(ffprobeBin, p));
  const xfadePlan = buildTransitionFilterComplex({
    transition: transition.kind,
    segmentDurations,
    transitionS: transition.durationS,
  });
  let transitionApplied = false;
  if (xfadePlan) {
    const xfadeRes = spawnSync(ffmpegBin, [
      '-y',
      ...segmentPaths.flatMap((p) => ['-i', p]),
      '-filter_complex', xfadePlan.filterComplex,
      '-map', xfadePlan.videoLabel,
      '-map', xfadePlan.audioLabel,
      '-r', '30',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '128k',
      '-movflags', '+faststart',
      rawVideoPath,
    ], { encoding: 'utf8' });
    if (xfadeRes.status === 0 && existsSync(rawVideoPath)) {
      transitionApplied = true;
    } else {
      process.stderr.write(`[engine] xfade '${transition.kind}' failed; falling back to hard cuts: ${(xfadeRes.stderr || '').slice(-300)}\n`);
      rmSync(rawVideoPath, { force: true });
    }
  }
  if (!transitionApplied) {
    const concatFile = join(workDir, 'concat.txt');
    writeFileSync(concatFile, segmentPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n') + '\n', 'utf8');
    runOrThrow(ffmpegBin, [
      '-y', '-f', 'concat', '-safe', '0', '-i', concatFile,
      '-c', 'copy',
      '-movflags', '+faststart',
      rawVideoPath,
    ], 'Concatenate video-raw.mp4');
  }

  const isAudioV3 = storyboard.audio_master === 'audio_v3';
  const cinematicMusicPath = cinematicAudio?.manifest?.music?.path && existsSync(cinematicAudio.manifest.music.path)
    ? cinematicAudio.manifest.music.path
    : null;
  const effectiveMusicPath = storyboard.music_path && existsSync(storyboard.music_path)
    ? storyboard.music_path
    : cinematicMusicPath;
  const effectiveSfx = (cinematicAudio?.manifest?.sfx || []).filter((s) => s?.file && existsSync(s.file));

  let audioStageVideoPath = rawVideoPath;
  if (effectiveSfx.length > 0) {
    const sfxVideoPath = join(workDir, 'video-sfx.mp4');
    const sfxInputs = [];
    const sfxFilters = ['[0:a]volume=1.0[base_a]'];
    const mixLabels = ['[base_a]'];
    for (let i = 0; i < effectiveSfx.length; i++) {
      const sfx = effectiveSfx[i];
      const delayMs = Math.max(0, Math.round((Number(sfx.t) || 0) * 1000));
      sfxInputs.push('-i', sfx.file);
      const inIdx = i + 1;
      sfxFilters.push(`[${inIdx}:a]adelay=${delayMs}|${delayMs},volume=0.65[sfx_${i}]`);
      mixLabels.push(`[sfx_${i}]`);
    }
    sfxFilters.push(`${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=first:dropout_transition=2[sfx_out]`);
    runOrThrow(ffmpegBin, [
      '-y',
      '-i', rawVideoPath,
      ...sfxInputs,
      '-filter_complex', sfxFilters.join(';'),
      '-map', '0:v',
      '-map', '[sfx_out]',
      '-c:v', 'copy',
      '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k',
      sfxVideoPath,
    ], 'Mix ElevenLabs SFX cues');
    rmSync(rawVideoPath, { force: true });
    audioStageVideoPath = sfxVideoPath;
  }

  if (effectiveMusicPath) {
    const rawDur = Math.max(1, probeDuration(ffprobeBin, audioStageVideoPath));
    const duckDb = cinematicAudio?.manifest?.music?.duck_db;
    const duckVol = typeof duckDb === 'number' ? Number(Math.pow(10, duckDb / 20).toFixed(3)) : null;
    const musicVol = typeof storyboard.music_volume === 'number'
      ? storyboard.music_volume
      : (duckVol ?? (isAudioV3 ? 0.20 : 0.10));
    const fadeOutAt = Math.max(0, rawDur - 1.2).toFixed(2);
    // Avatar A-roll always ducks the music bed under the talking head.
    const useSidechain = isAudioV3 || Boolean(cinematicMusicPath) || Boolean(avatarAssembly?.assembled);
    const filterComplex = useSidechain
      ? `[0:a]asplit=2[vo_mix][vo_sc];[1:a]volume=${musicVol},afade=t=in:st=0:d=0.4,afade=t=out:st=${fadeOutAt}:d=1.2[music_pre];[music_pre][vo_sc]sidechaincompress=threshold=0.02:ratio=4:attack=20:release=320[music_duck];[vo_mix][music_duck]amix=inputs=2:duration=first:dropout_transition=2,loudnorm=I=-14.5:TP=-1.5:LRA=7[aout]`
      : `[0:a]volume=1.0[va];[1:a]volume=${musicVol},afade=t=in:st=0:d=0.4,afade=t=out:st=${fadeOutAt}:d=1.2[ma];[va][ma]amix=inputs=2:duration=first:dropout_transition=2[aout]`;
    runOrThrow(ffmpegBin, [
      '-y',
      '-i', audioStageVideoPath,
      '-stream_loop', '-1', '-i', effectiveMusicPath,
      '-filter_complex', filterComplex,
      '-map', '0:v',
      '-map', '[aout]',
      '-c:v', 'copy',
      '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k',
      '-movflags', '+faststart',
      videoPath,
    ], useSidechain ? 'Mix Audio V3 sidechain music bed' : 'Mix background music bed');
    rmSync(audioStageVideoPath, { force: true });
  } else if (isAudioV3) {
    runOrThrow(ffmpegBin, [
      '-y',
      '-i', audioStageVideoPath,
      '-af', 'loudnorm=I=-14.5:TP=-1.5:LRA=7',
      '-c:v', 'copy',
      '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k',
      '-movflags', '+faststart',
      videoPath,
    ], 'Master Audio V3 loudness');
    rmSync(audioStageVideoPath, { force: true });
  } else {
    renameSync(audioStageVideoPath, videoPath);
  }

  // 6. Verify Frame 0 is clean (non-black)
  const blackCheck = spawnSync(ffmpegBin, [
    '-i', videoPath, '-t', '0.5', '-vf', 'blackdetect=d=0.05:pix_th=0.10', '-f', 'null', '-',
  ], { encoding: 'utf8' });
  const frame0Black = /black_start:0(\.0+)?\b/.test(blackCheck.stderr || '');
  if (frame0Black) {
    throw new Error('Frame 0 failed non-black check (frame0_clean violation)');
  }

  // 7. Generate contact-sheet.jpg (2x2 grid across scenes)
  const contactSheetPath = join(outDir, 'contact-sheet.jpg');
  const durationS = probeDuration(ffprobeBin, videoPath);
  const fpsSample = Math.max(0.1, 4 / Math.max(durationS, 1));
  runOrThrow(ffmpegBin, [
    '-y', '-i', videoPath,
    '-vf', `fps=${fpsSample.toFixed(4)},scale=${W / 2}:-2,tile=2x2`,
    '-frames:v', '1', '-q:v', '4',
    contactSheetPath,
  ], 'Generate contact-sheet.jpg');

  const videoBytes = statSync(videoPath).size;
  const coverTimestampMs = Number.isInteger(storyboard.cover?.timestamp_ms) ? storyboard.cover.timestamp_ms : 0;

  const manifest = {
    storyboard_id: storyboard.storyboard_id,
    style_id: styleProfile.style_id,
    aspect: dims.aspect,
    width: W,
    height: H,
    voice_provider: storyboard.voice.provider,
    voice_backend: voiceBackend,
    voice_model_used: voiceModelUsed,
    captions: { position: captionPosition, highlight_color: highlight.color, preset: captionPreset, word_pop: true },
    motion: {
      scene_1: 'hook_punch_in',
      punch_in_zoom: HOOK_PUNCH_IN.zoomTo,
      punch_in_seconds: HOOK_PUNCH_IN.seconds,
    },
    transition: {
      requested: transition.kind,
      applied: transitionApplied,
      xfade: transitionApplied ? xfadePlan.xfade : null,
      duration_s: transitionApplied ? xfadePlan.transitionS : 0,
    },
    silence_trim: silenceTrim,
    avatar: avatarAssembly?.assembled
      ? {
          enabled: true,
          provider: avatarAssembly.plan.provider || avatarAssembly.segments.values().next().value?.provider || null,
          character: avatarAssembly.plan.characterName,
          likeness_confirmed: avatarAssembly.plan.likenessConfirmed,
          synthetic_disclosure: true,
          scenes: [...avatarAssembly.segments.keys()],
        }
      : { enabled: false, provider: null, scenes: [] },
    cinematic_audio: {
      sfx_count: effectiveSfx.length,
      music_generated: Boolean(cinematicMusicPath),
    },
    pip_lipsync: wantsPipLipsync && anyPip
      ? { enabled: true, provider: 'fal-latentsync', model: process.env.FAL_LIPSYNC_MODEL || 'fal-ai/latentsync' }
      : { enabled: false, provider: null, model: null },
    video_path: videoPath,
    cover_path: coverJpg,
    contact_sheet_path: contactSheetPath,
    cover_timestamp_ms: coverTimestampMs,
    frame0_clean: true,
    duration_s: Number(durationS.toFixed(2)),
    bytes: videoBytes,
    cover_bytes: coverBytes,
  };
  writeFileSync(join(outDir, 'render-manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  return manifest;
}
