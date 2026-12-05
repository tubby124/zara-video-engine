/*
 * Zara Video Engine — Contract & Banned-Phrase Validator
 * Derived from ContentSkills (AGPL-3.0-only, commit 6b43068).
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, '..', '..');
let cachedCatalog = null;

export function loadThemeCatalog() {
  if (cachedCatalog) return cachedCatalog;
  const catalogPath = join(REPO_ROOT, 'contracts', 'theme-catalog.json');
  if (!existsSync(catalogPath)) return null;
  cachedCatalog = JSON.parse(readFileSync(catalogPath, 'utf8'));
  return cachedCatalog;
}

export function resolveThemeVisualMeta(styleId, themeFallback = null) {
  const catalog = loadThemeCatalog();
  if (!catalog || !Array.isArray(catalog.styles)) return null;
  const exact = catalog.styles.find((s) => s.style_id === styleId || s.id === styleId);
  if (exact) return exact;
  if (themeFallback) {
    return catalog.styles.find((s) => s.style_id === `theme:${themeFallback}` || s.id === themeFallback) || null;
  }
  return null;
}

export const DEFAULT_BANNED_PHRASES = [
  'shared for fun',
  'ai-written lines',
  'claude opus 5.5',
];

const REQUIRED_PLATFORMS = [
  'instagram',
  'facebook',
  'youtube',
  'linkedin',
  'pinterest',
  'tiktok',
  'x',
  'threads',
  'bluesky',
];

export function validateStoryboardContract(sb) {
  const errors = [];
  if (!sb || typeof sb !== 'object') {
    return ['Storyboard must be a JSON object'];
  }
  const required = [
    'storyboard_id',
    'business_id',
    'version',
    'hash',
    'mode',
    'platform',
    'target_platforms',
    'aspect',
    'target_seconds',
    'style_id',
    'voice',
    'footage_ids',
    'cover',
    'caption',
    'hashtags',
    'cta',
    'caption_rules',
    'scenes',
    'compliance',
  ];
  for (const k of required) {
    if (sb[k] === undefined || sb[k] === null) {
      errors.push(`Missing required field '${k}'`);
    }
  }
  if (typeof sb.storyboard_id !== 'string' || !/^sb_[A-Za-z0-9_-]+$/.test(sb.storyboard_id)) {
    errors.push('Invalid storyboard_id');
  }
  if (typeof sb.hash !== 'string' || !/^sha256:[a-f0-9]{64}$/.test(sb.hash)) {
    errors.push('Invalid sha256 hash');
  }
  if (!['faceless', 'footage', 'story', 'avatar'].includes(sb.mode)) {
    errors.push(`Invalid mode '${sb.mode}'`);
  }
  if (sb.media_approved_hash !== undefined && sb.media_approved_hash !== null) {
    if (typeof sb.media_approved_hash !== 'string' || !/^sha256:[a-f0-9]{64}$/.test(sb.media_approved_hash)) {
      errors.push('Invalid media_approved_hash');
    }
  }
  if (sb.voice && typeof sb.voice === 'object') {
    if (!['kokoro', 'elevenlabs'].includes(sb.voice.provider)) {
      errors.push(`Invalid voice.provider '${sb.voice.provider}'`);
    }
    if (
      sb.voice.model_id !== undefined &&
      !['eleven_v3', 'eleven_multilingual_v2', 'eleven_flash_v2_5'].includes(sb.voice.model_id)
    ) {
      errors.push(`Invalid voice.model_id '${sb.voice.model_id}'`);
    }
    if (sb.voice.settings !== undefined && sb.voice.settings !== null) {
      const s = sb.voice.settings;
      for (const k of ['stability', 'similarity_boost', 'style']) {
        if (s[k] !== undefined && (typeof s[k] !== 'number' || s[k] < 0 || s[k] > 1)) {
          errors.push(`Invalid voice.settings.${k}`);
        }
      }
      if (s.speed !== undefined && (typeof s.speed !== 'number' || s.speed < 0.7 || s.speed > 1.3)) {
        errors.push('Invalid voice.settings.speed');
      }
    }
  }
  if (sb.character !== undefined && sb.character !== null) {
    if (typeof sb.character !== 'object' || !sb.character.name || !['fal', 'heygen'].includes(sb.character.provider)) {
      errors.push('Invalid character block');
    }
  }
  if (!Array.isArray(sb.target_platforms) || sb.target_platforms.length === 0) {
    errors.push('target_platforms must be a non-empty array');
  } else {
    for (const p of sb.target_platforms) {
      if (!REQUIRED_PLATFORMS.includes(p)) errors.push(`Unknown target_platform '${p}'`);
    }
  }
  if (!sb.cover || typeof sb.cover !== 'object') {
    errors.push('Missing cover object');
  } else {
    if (!sb.cover.title || typeof sb.cover.title !== 'string') errors.push('cover.title required');
    if (!['hook_card', 'hero_frame', 'custom_asset'].includes(sb.cover.frame_style)) {
      errors.push('Invalid cover.frame_style');
    }
    if (sb.cover.safe_zone !== 'center_4x5_in_9x16') {
      errors.push("cover.safe_zone must be 'center_4x5_in_9x16'");
    }
    if (!Number.isInteger(sb.cover.timestamp_ms) || sb.cover.timestamp_ms < 0) {
      errors.push('cover.timestamp_ms must be integer >= 0');
    }
  }

  const caption = String(sb.caption || '');
  const lower = caption.toLowerCase();
  const customBans = Array.isArray(sb.caption_rules?.ban_phrases) ? sb.caption_rules.ban_phrases : [];
  const allBans = [...new Set([...DEFAULT_BANNED_PHRASES, ...customBans.map((p) => String(p).toLowerCase())])];
  for (const phrase of allBans) {
    if (phrase && lower.includes(phrase)) {
      errors.push(`Caption contains banned phrase: '${phrase}'`);
    }
  }

  if (!Array.isArray(sb.scenes) || sb.scenes.length === 0) {
    errors.push('scenes must be a non-empty array');
  } else {
    for (const scene of sb.scenes) {
      if (!Number.isInteger(scene.n) || scene.n < 1) errors.push('scene.n must be integer >= 1');
      if (typeof scene.script !== 'string' || !scene.script.trim()) errors.push(`scene ${scene.n} missing script`);
      if (typeof scene.seconds !== 'number' || scene.seconds <= 0) errors.push(`scene ${scene.n} invalid seconds`);
      if (scene.media !== undefined && scene.media !== null) {
        if (scene.media.kind !== undefined && !['theme', 'footage', 'still', 'motion', 'avatar'].includes(scene.media.kind)) {
          errors.push(`scene ${scene.n} invalid media.kind`);
        }
        if (scene.media.layout !== undefined && !['full', 'pip', 'split_top', 'split_bottom'].includes(scene.media.layout)) {
          errors.push(`scene ${scene.n} invalid media.layout`);
        }
        if (
          Number.isInteger(scene.media.footage_in_ms) &&
          Number.isInteger(scene.media.footage_out_ms) &&
          scene.media.footage_out_ms <= scene.media.footage_in_ms
        ) {
          errors.push(`scene ${scene.n} invalid footage trim range`);
        }
      }
    }
  }
  return errors;
}

export function validateStyleProfileContract(sp) {
  const errors = [];
  if (!sp || typeof sp !== 'object') return ['Style profile must be a JSON object'];
  const required = ['style_id', 'theme', 'colors', 'fonts', 'captions', 'grade', 'safe_zones', 'cover_style'];
  for (const k of required) {
    if (sp[k] === undefined || sp[k] === null) errors.push(`Missing style field '${k}'`);
  }
  const hexRe = /^#[0-9A-Fa-f]{6}$/;
  for (const c of ['accent', 'accent2', 'accent3', 'ink', 'paper']) {
    if (!sp.colors?.[c] || !hexRe.test(sp.colors[c])) errors.push(`Invalid colors.${c}`);
  }
  if (!sp.fonts?.display || !sp.fonts?.text) errors.push('fonts.display and fonts.text required');
  if (!sp.captions?.font || !sp.captions?.color || !sp.captions?.highlight_color) {
    errors.push('captions font/color/highlight_color required');
  }
  if (sp.safe_zones?.cover_center_4x5 !== true) {
    errors.push('safe_zones.cover_center_4x5 must be true');
  }
  return errors;
}

export function resolveStyleProfile(styleId, explicitStylePath = null) {
  if (explicitStylePath) {
    const sp = JSON.parse(readFileSync(explicitStylePath, 'utf8'));
    const errs = validateStyleProfileContract(sp);
    if (errs.length) throw new Error(`Invalid style profile ${explicitStylePath}: ${errs.join('; ')}`);
    return sp;
  }
  const catalog = loadThemeCatalog();
  if (catalog && Array.isArray(catalog.styles)) {
    const entry = catalog.styles.find((s) => s.style_id === styleId || s.id === styleId);
    if (entry?.profile) {
      const errs = validateStyleProfileContract(entry.profile);
      if (errs.length) throw new Error(`Invalid catalog style profile '${styleId}': ${errs.join('; ')}`);
      return entry.profile;
    }
  }
  const slug = String(styleId || 'preset:clean-modern').replace(/^preset:/, '');
  const candidate = join(REPO_ROOT, 'presets', `${slug}.json`);
  const fallback = join(REPO_ROOT, 'presets', 'clean-modern.json');
  const file = existsSync(candidate) ? candidate : fallback;
  if (!existsSync(file)) {
    throw new Error(`Style profile not found for '${styleId}' and no clean-modern fallback at ${fallback}`);
  }
  const sp = JSON.parse(readFileSync(file, 'utf8'));
  const errs = validateStyleProfileContract(sp);
  if (errs.length) throw new Error(`Invalid style profile ${file}: ${errs.join('; ')}`);
  return sp;
}
