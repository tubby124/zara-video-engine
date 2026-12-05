/*
 * Caption preset resolution, chunking, caption CSS builder, and word-timing parsers/distributors.
 */
import { NEUTRAL, pickHighContrast, hexToRgba } from './layout-and-constants.mjs';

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
 * Per-preset CSS for the word-pop caption line. Every preset shares the .caption-line / .word / .word.active
 * hooks so buildSceneOverlayTimeline can swap looks without touching the frame timeline.
 */
export function buildCaptionPresetCss({ captionPreset, cap, f, highlightColor, activeTextColor, outlineColor, dims }) {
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
