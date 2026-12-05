/*
 * Layout dimensions, safe zones, PiP geometry, font/color/contrast helpers, and process utilities.
 * All brand colors and fonts are sourced from styleProfile; neutral stroke tokens use rgbHex().
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const ENGINE_ROOT = resolve(__dirname, '..', '..');
export const THEMES_ROOT = join(ENGINE_ROOT, 'library', 'themes');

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
export function scaleSafeZones(safe, dims) {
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

/*
 * Scene 1 hook motion: a crisp punch-in from 1.0 to 1.12 that lands inside the first 2 seconds,
 * then holds so the hook frame stays sharp. Later scenes keep the slower Ken Burns drift.
 */
export const HOOK_PUNCH_IN = Object.freeze({ zoomFrom: 1.0, zoomTo: 1.12, seconds: 2, fps: 30 });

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

export function buildCombinedFontCss(themeId, styleProfile) {
  return [buildLocalFontFaceCss(themeId), buildPresetFontFaceCss(styleProfile)].filter(Boolean).join('\n  ');
}

export function buildCardLookCss(cardType, radius, colors, textColor) {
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

export function hexLuminance(hex) {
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

export function contrastRatio(hexA, hexB) {
  const l1 = hexLuminance(hexA);
  const l2 = hexLuminance(hexB);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

export function pickHighContrast(bgHex, candidates) {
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

export function hexToRgba(hex, alpha) {
  const clean = String(hex).replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/*
 * Neutral stroke / fill tokens for the viral caption presets. They are not brand colors (every preset sits on a
 * near-black outline regardless of paper), so they are built from channel values rather than styleProfile.
 */
export function rgbHex(r, g, b) {
  return `#${[r, g, b].map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('')}`;
}

export const NEUTRAL = Object.freeze({
  black: rgbHex(0, 0, 0),
  nearBlack: rgbHex(11, 11, 14),
  white: rgbHex(255, 255, 255),
});

export function runOrThrow(cmd, args, label) {
  const res = spawnSync(cmd, args, { encoding: 'utf8' });
  if (res.error || res.status !== 0) {
    throw new Error(`${label} failed (${res.status}): ${(res.stderr || res.stdout || res.error?.message || '').slice(0, 500)}`);
  }
  return res;
}

export function probeDuration(ffprobeBin, mediaPath) {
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
