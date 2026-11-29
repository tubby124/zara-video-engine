#!/usr/bin/env node
/*
 * Zara Video Engine — Full GitHub Theme & Business Preset Catalog Generator
 * Reads all 14 ContentSkills themes + 6 business presets and emits:
 *   - contracts/theme-catalog.json
 *   - (with --export-ts <path>) a typed TypeScript catalog for Zara Studio
 * Zero hard-coded hex colors or font-family literals.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateStyleProfileContract } from '../engine/bin/contract-check.mjs';
import { contrastRatio } from './lint-style.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, '..');
const THEMES_ROOT = join(REPO_ROOT, 'engine', 'library', 'themes');
const HEX_RE = /^#[0-9A-Fa-f]{6}$/;

function readJson(filePath) {
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

function isHex(val) {
  return typeof val === 'string' && HEX_RE.test(val.trim());
}

function normalizeHex(val) {
  return String(val).trim().toUpperCase();
}

function collectThemeHexCandidates(tj) {
  const raw = [];
  const push = (v) => {
    if (isHex(v)) {
      const h = normalizeHex(v);
      if (!raw.includes(h)) raw.push(h);
    }
  };
  if (tj.look) {
    push(tj.look.ink);
    push(tj.look.surface);
    push(tj.look.accent);
    push(tj.look.accent2);
    push(tj.look.dim);
    push(tj.look.line);
  }
  if (tj.frame) {
    push(tj.frame.headingColor);
    push(tj.frame.background);
  }
  if (tj.colors) {
    for (const v of Object.values(tj.colors)) push(v);
  }
  return raw;
}

function pickBestContrast(bgHex, candidates, minRatio = 4.5) {
  let best = candidates[0];
  let bestRatio = -1;
  for (const c of candidates) {
    if (!isHex(c)) continue;
    const ratio = contrastRatio(bgHex, c);
    if (ratio >= minRatio) {
      return { hex: normalizeHex(c), ratio };
    }
    if (ratio > bestRatio) {
      bestRatio = ratio;
      best = normalizeHex(c);
    }
  }
  return { hex: best, ratio: bestRatio };
}

function readCatalogIds(themeDir, category) {
  const catPath = join(themeDir, category, 'catalog.json');
  if (!existsSync(catPath)) return [];
  const data = readJson(catPath);
  return (data.items || []).map((item) => item.id || item.name).filter(Boolean);
}

function buildThemeEntry(themeId) {
  const themeDir = join(THEMES_ROOT, themeId);
  const tj = readJson(join(themeDir, 'theme.json'));
  const look = tj.look || {};
  const frame = tj.frame || {};
  const palette = collectThemeHexCandidates(tj);

  const paper = isHex(look.surface)
    ? normalizeHex(look.surface)
    : isHex(frame.background)
      ? normalizeHex(frame.background)
      : palette[0];

  const orderedTextCandidates = [
    look.ink,
    frame.headingColor,
    tj.colors?.white,
    tj.colors?.bone,
    tj.colors?.paper,
    tj.colors?.ink,
    ...palette,
  ].filter(isHex);

  const titlePick = pickBestContrast(paper, orderedTextCandidates, 4.5);
  const accent3 = titlePick.hex;

  // Pick ink for caption box background so caption text has >= 4.5:1 contrast
  const darkFirst = [...palette].sort((a, b) => contrastRatio(a, accent3) - contrastRatio(b, accent3));
  let ink = isHex(look.ink) ? normalizeHex(look.ink) : darkFirst[0];
  let capColor = accent3;

  // Ensure caption text on ink has >= 4.5:1 contrast using palette colors
  if (contrastRatio(capColor, ink) < 4.5) {
    let bestPair = { ink, cap: capColor, ratio: contrastRatio(capColor, ink) };
    for (const bgCand of palette) {
      const fgPick = pickBestContrast(bgCand, orderedTextCandidates, 4.5);
      if (fgPick.ratio > bestPair.ratio) {
        bestPair = { ink: bgCand, cap: fgPick.hex, ratio: fgPick.ratio };
      }
      if (fgPick.ratio >= 4.5) break;
    }
    ink = bestPair.ink;
    capColor = bestPair.cap;
  }

  const accent = isHex(look.accent) ? normalizeHex(look.accent) : palette.find((c) => c !== paper) || accent3;
  const accent2 = isHex(look.accent2) ? normalizeHex(look.accent2) : palette.find((c) => c !== paper && c !== accent) || accent;

  const text = readCatalogIds(themeDir, 'text');
  const d3 = readCatalogIds(themeDir, 'd3');
  const three = readCatalogIds(themeDir, 'three');
  const lottie = readCatalogIds(themeDir, 'lottie');
  const rawOverlays = [
    ...readCatalogIds(themeDir, 'overlays'),
    ...readCatalogIds(themeDir, 'panels'),
    ...readCatalogIds(themeDir, 'hud'),
    ...readCatalogIds(themeDir, 'scenes'),
  ];
  const overlays = [...new Set(rawOverlays)];
  const effects = readCatalogIds(themeDir, 'effects');
  const transitions = readCatalogIds(themeDir, 'transitions');
  const captions = readCatalogIds(themeDir, 'captions');

  const displayFont = look.head || frame.headingFont || 'Inter';
  const bodyFont = look.body || displayFont;
  const weight = Math.max(700, Number(look.headWeight) || 800);

  const profile = {
    style_id: `theme:${themeId}`,
    theme: themeId,
    colors: {
      accent,
      accent2,
      accent3,
      ink,
      paper,
    },
    fonts: {
      display: String(displayFont).replace(/['"]/g, ''),
      text: String(bodyFont).replace(/['"]/g, ''),
    },
    captions: {
      style: captions[0] || 'word_highlight',
      font: String(displayFont).replace(/['"]/g, ''),
      weight,
      color: capColor,
      highlight_color: accent,
      background_box: true,
    },
    grade: {
      contrast: 1.08,
      saturation: 1.08,
    },
    logo_asset_id: null,
    safe_zones: {
      top_px: 140,
      bottom_px: 260,
      left_px: 60,
      right_px: 60,
      cover_center_4x5: true,
    },
    cover_style: {
      frame_style: 'hook_card',
      title_position: 'center',
      badge_style: look.card === 'paper' ? 'clean_bar' : 'bold_pill',
    },
  };

  const schemaErrors = validateStyleProfileContract(profile);
  if (schemaErrors.length > 0) {
    throw new Error(`Theme '${themeId}' failed profile schema: ${schemaErrors.join('; ')}`);
  }
  const titleRatio = contrastRatio(profile.colors.accent3, profile.colors.paper);
  if (titleRatio < 4.5) {
    throw new Error(`Theme '${themeId}' failed title WCAG 4.5:1 (${titleRatio.toFixed(2)}:1)`);
  }
  const capRatio = contrastRatio(profile.captions.color, profile.colors.ink);
  if (capRatio < 4.5) {
    throw new Error(`Theme '${themeId}' failed caption WCAG 4.5:1 (${capRatio.toFixed(2)}:1)`);
  }

  return {
    style_id: `theme:${themeId}`,
    id: themeId,
    name: tj.title || themeId,
    group: 'github_theme',
    summary: tj.summary || '',
    is_preset: true,
    version: 1,
    theme: themeId,
    look: {
      card: look.card || 'flat',
      radius: Number(look.radius) || 24,
      head: profile.fonts.display,
      body: profile.fonts.text,
      mono: look.mono || profile.fonts.text,
    },
    frame: {
      background: frame.background || paper,
      headingFont: profile.fonts.display,
      headingColor: isHex(frame.headingColor) ? normalizeHex(frame.headingColor) : accent3,
    },
    profile,
    pieces: {
      text,
      d3,
      three,
      lottie,
      overlays,
      effects,
      transitions,
      captions,
    },
  };
}

function readSharedLibrary() {
  const uiDir = join(REPO_ROOT, 'engine', 'library', 'ui');
  const ui = existsSync(uiDir)
    ? readdirSync(uiDir).filter((d) => statSync(join(uiDir, d)).isDirectory())
    : [];

  const sfxPath = join(REPO_ROOT, 'engine', 'library', '_shared', 'sfx', 'catalog.json');
  const sfx = existsSync(sfxPath) ? (readJson(sfxPath).items || []).map((i) => i.id || i.name).filter(Boolean) : [];

  const musicPath = join(REPO_ROOT, 'engine', 'library', '_shared', 'music', 'catalog.json');
  const music = existsSync(musicPath) ? (readJson(musicPath).items || []).map((i) => i.id || i.name).filter(Boolean) : [];

  const tplDir = join(REPO_ROOT, 'engine', 'templates');
  const templates = existsSync(tplDir)
    ? readdirSync(tplDir).filter((d) => statSync(join(tplDir, d)).isDirectory())
    : [];

  return { ui, sfx, music, templates };
}

export function buildFullCatalog() {
  const themeIds = readJson(join(THEMES_ROOT, 'index.json'));
  const themeEntries = themeIds.map(buildThemeEntry);
  const themeById = new Map(themeEntries.map((t) => [t.id, t]));

  const presetsIndex = readJson(join(__dirname, 'index.json'));
  const presetEntries = presetsIndex.presets.map((meta) => {
    const profile = readJson(join(__dirname, meta.file));
    const baseTheme = themeById.get(profile.theme) || themeById.get('modern') || themeEntries[0];
    return {
      style_id: meta.style_id,
      id: meta.id,
      name: meta.name,
      group: 'business_preset',
      summary: meta.description || baseTheme.summary,
      is_preset: true,
      version: 1,
      theme: profile.theme,
      look: {
        ...baseTheme.look,
        head: profile.fonts.display,
        body: profile.fonts.text,
      },
      frame: {
        background: profile.colors.paper,
        headingFont: profile.fonts.display,
        headingColor: profile.colors.accent3,
      },
      profile,
      pieces: baseTheme.pieces,
    };
  });

  const shared = readSharedLibrary();
  const totalPieces = themeEntries.reduce(
    (sum, t) => sum + t.pieces.text.length + t.pieces.d3.length + t.pieces.three.length + t.pieces.lottie.length + t.pieces.overlays.length,
    0,
  );
  const totalEffects = themeEntries.reduce((sum, t) => sum + t.pieces.effects.length, 0);
  const totalTransitions = themeEntries.reduce((sum, t) => sum + t.pieces.transitions.length, 0);
  const totalCaptions = themeEntries.reduce((sum, t) => sum + t.pieces.captions.length, 0);

  return {
    schema_version: '1.0',
    default_style_id: presetsIndex.default_style_id || 'preset:clean-modern',
    engine_breadth: {
      total_styles: presetEntries.length + themeEntries.length,
      business_presets: presetEntries.length,
      github_themes: themeEntries.length,
      total_pieces: totalPieces,
      total_effects: totalEffects,
      total_transitions: totalTransitions,
      total_captions: totalCaptions,
      shared_ui: shared.ui,
      sfx_count: shared.sfx.length,
      music_count: shared.music.length,
      templates: shared.templates,
    },
    styles: [...presetEntries, ...themeEntries],
  };
}

function toTsModule(catalog) {
  return `/* Auto-generated by zara-video-engine/presets/sync-catalog.mjs — do not edit by hand. */
import type { VideoStyleProfile } from "./video-engine";

export interface VideoThemeLook {
  card: string;
  radius: number;
  head: string;
  body: string;
  mono: string;
}

export interface VideoThemeFrame {
  background: string;
  headingFont: string;
  headingColor: string;
}

export interface VideoThemePieces {
  text: string[];
  d3: string[];
  three: string[];
  lottie: string[];
  overlays: string[];
  effects: string[];
  transitions: string[];
  captions: string[];
}

export interface VideoThemeCatalogEntry {
  style_id: string;
  id: string;
  name: string;
  group: "business_preset" | "github_theme";
  summary: string;
  is_preset: boolean;
  version: number;
  theme: string;
  look: VideoThemeLook;
  frame: VideoThemeFrame;
  profile: VideoStyleProfile;
  pieces: VideoThemePieces;
}

export interface VideoEngineBreadth {
  total_styles: number;
  business_presets: number;
  github_themes: number;
  total_pieces: number;
  total_effects: number;
  total_transitions: number;
  total_captions: number;
  shared_ui: string[];
  sfx_count: number;
  music_count: number;
  templates: string[];
}

export interface VideoThemeCatalog {
  schema_version: string;
  default_style_id: string;
  engine_breadth: VideoEngineBreadth;
  styles: VideoThemeCatalogEntry[];
}

export const VIDEO_THEME_CATALOG: VideoThemeCatalog = ${JSON.stringify(catalog, null, 2)};
`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const catalog = buildFullCatalog();
  const outJson = join(REPO_ROOT, 'contracts', 'theme-catalog.json');
  writeFileSync(outJson, JSON.stringify(catalog, null, 2) + '\n', 'utf8');
  console.log(
    `Generated ${outJson}: ${catalog.engine_breadth.total_styles} styles (${catalog.engine_breadth.business_presets} presets + ${catalog.engine_breadth.github_themes} GitHub themes), ${catalog.engine_breadth.total_pieces} pieces, ${catalog.engine_breadth.total_effects} effects, ${catalog.engine_breadth.total_transitions} transitions.`,
  );

  const exportIdx = process.argv.indexOf('--export-ts');
  if (exportIdx !== -1 && process.argv[exportIdx + 1]) {
    const tsPath = resolve(process.argv[exportIdx + 1]);
    mkdirSync(dirname(tsPath), { recursive: true });
    writeFileSync(tsPath, toTsModule(catalog), 'utf8');
    console.log(`Exported TypeScript catalog to ${tsPath}`);
  }
}
