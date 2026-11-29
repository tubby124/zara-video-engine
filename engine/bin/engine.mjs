#!/usr/bin/env node
/*
 * Zara Video Engine CLI
 * Derived from ContentSkills (AGPL-3.0-only, commit 6b43068).
 *
 * Usage:
 *   engine doctor [--out capabilities.json]
 *   engine make --storyboard <file.json> --out <dir> [--style <file.json>]
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { writeCapabilities } from './capabilities.mjs';
import { loadThemeCatalog, validateStoryboardContract, resolveStyleProfile } from './contract-check.mjs';
import { renderStoryboard } from './render-scene.mjs';

function parseFlags(args) {
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const val = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : 'true';
      flags[key] = val;
    }
  }
  return flags;
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const flags = parseFlags(rest);

  if (!cmd || cmd === '--help' || cmd === '-h') {
    console.log('Usage:\n  engine doctor [--out capabilities.json]\n  engine catalog\n  engine make --storyboard <file.json> --out <dir> [--style <file.json>]');
    process.exit(0);
  }

  if (cmd === 'catalog') {
    const catalog = loadThemeCatalog();
    if (!catalog) {
      console.error('Theme catalog not found. Run: npm run sync:catalog');
      process.exit(1);
    }
    console.log(JSON.stringify({
      engine_breadth: catalog.engine_breadth,
      style_ids: catalog.styles.map((s) => s.style_id),
    }, null, 2));
    return;
  }

  if (cmd === 'doctor') {
    const outPath = resolve(flags.out || 'capabilities.json');
    const { caps } = writeCapabilities(outPath);
    console.log(`Wrote ${outPath}`);
    console.log(JSON.stringify(caps.modes, null, 2));
    return;
  }

  if (cmd === 'make') {
    if (!flags.storyboard || !flags.out) {
      console.error('Missing required flags: --storyboard <file.json> --out <dir>');
      process.exit(1);
    }
    const sbPath = resolve(flags.storyboard);
    const outDir = resolve(flags.out);
    const storyboard = JSON.parse(readFileSync(sbPath, 'utf8'));

    const sbErrors = validateStoryboardContract(storyboard);
    if (sbErrors.length > 0) {
      console.error('Storyboard rejected:\n' + sbErrors.map((e) => `  - ${e}`).join('\n'));
      process.exit(1);
    }

    const styleProfile = resolveStyleProfile(storyboard.style_id, flags.style ? resolve(flags.style) : null);
    mkdirSync(outDir, { recursive: true });
    const manifest = await renderStoryboard({ storyboard, styleProfile, outDir });
    console.log(JSON.stringify(manifest, null, 2));
    return;
  }

  console.error(`Unknown command: ${cmd}`);
  process.exit(1);
}

main().catch((err) => {
  console.error(err?.message || String(err));
  process.exit(1);
});
