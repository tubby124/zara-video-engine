#!/usr/bin/env node
/*
 * Zara Video Engine — Preset & Style Lint
 * 1. Validates presets/*.json against contracts/style-profile.schema.json
 * 2. Enforces WCAG AA (>= 4.5:1) contrast for captions & cover titles
 * 3. Fails if any renderer/wrapper code in engine/bin/, presets/, runner/ hard-codes hex colors or font-family literals
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateStyleProfileContract } from '../engine/bin/contract-check.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, '..');

function srgbToLinear(c) {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function luminance(hex) {
  const clean = hex.replace('#', '');
  const r = srgbToLinear(parseInt(clean.slice(0, 2), 16));
  const g = srgbToLinear(parseInt(clean.slice(2, 4), 16));
  const b = srgbToLinear(parseInt(clean.slice(4, 6), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(hex1, hex2) {
  const l1 = luminance(hex1);
  const l2 = luminance(hex2);
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (bright + 0.05) / (dark + 0.05);
}

export function lintPresets() {
  const errors = [];
  const files = readdirSync(__dirname).filter((f) => f.endsWith('.json') && f !== 'index.json');
  if (files.length < 6) {
    errors.push(`Expected at least 6 presets in presets/, found ${files.length}`);
  }
  for (const file of files) {
    const sp = JSON.parse(readFileSync(join(__dirname, file), 'utf8'));
    const schemaErrs = validateStyleProfileContract(sp);
    if (schemaErrs.length) {
      errors.push(`${file}: ${schemaErrs.join('; ')}`);
      continue;
    }
    const captionBg = sp.captions.background_box ? sp.colors.ink : sp.colors.paper;
    const capContrast = contrastRatio(sp.captions.color, captionBg);
    if (capContrast < 4.5) {
      errors.push(`${file}: caption contrast ${capContrast.toFixed(2)}:1 < 4.5:1 (${sp.captions.color} on ${captionBg})`);
    }
    const titleContrast = contrastRatio(sp.colors.accent3, sp.colors.paper);
    if (titleContrast < 4.5) {
      errors.push(`${file}: title contrast ${titleContrast.toFixed(2)}:1 < 4.5:1 (${sp.colors.accent3} on ${sp.colors.paper})`);
    }
  }
  return { files, errors };
}

export function lintNoHardcodedTokens() {
  const errors = [];
  const scanDirs = [
    join(REPO_ROOT, 'engine', 'bin'),
    join(REPO_ROOT, 'presets'),
    join(REPO_ROOT, 'runner'),
  ];
  const hexRegex = /#[0-9A-Fa-f]{6}\b/g;
  const fontRegex = /font-family\s*:\s*['"][A-Za-z][^'"]*['"]/g;

  for (const dir of scanDirs) {
    for (const entry of readdirSync(dir)) {
      if (!entry.endsWith('.mjs') && !entry.endsWith('.js')) continue;
      if (entry === 'lint-style.mjs' || entry === 'teach-style.mjs') continue;
      const full = join(dir, entry);
      const src = readFileSync(full, 'utf8');
      const hexMatches = src.match(hexRegex);
      if (hexMatches) {
        errors.push(`${full}: hard-coded hex color(s) found: ${hexMatches.join(', ')}`);
      }
      const fontMatches = src.match(fontRegex);
      if (fontMatches) {
        errors.push(`${full}: hard-coded font-family found: ${fontMatches.join(', ')}`);
      }
    }
  }
  return errors;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const presetRes = lintPresets();
  const codeErrs = lintNoHardcodedTokens();
  const allErrs = [...presetRes.errors, ...codeErrs];
  if (allErrs.length > 0) {
    console.error('Style lint FAILED:\n' + allErrs.map((e) => `  - ${e}`).join('\n'));
    process.exit(1);
  }
  console.log(`PASS: ${presetRes.files.length} presets validated (schema + WCAG >= 4.5:1 + safe_zones) and 0 hard-coded colors/fonts in engine/bin, presets, runner.`);
}
