#!/usr/bin/env node
/*
 * Zara Video Engine — teach-style & "make me a video like that" builder
 * Turns a brand kit JSON (or reference preset) into a valid style/profile.json
 * and optionally renders 3 preview frames + contact sheet or builds a matching storyboard.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateStyleProfileContract, validateStoryboardContract } from '../engine/bin/contract-check.mjs';
import { renderStoryboard } from '../engine/bin/render-scene.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));

function slugify(str) {
  return String(str || 'custom')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'custom';
}

export function buildStyleFromBrandKit(brandKit, basePresetId = 'clean-modern') {
  const basePath = join(__dirname, `${basePresetId.replace(/^preset:/, '')}.json`);
  const base = JSON.parse(readFileSync(existsSync(basePath) ? basePath : join(__dirname, 'clean-modern.json'), 'utf8'));

  const idSlug = slugify(brandKit.business_slug || brandKit.business_name || brandKit.style_id || 'taught');
  const colors = {
    accent: brandKit.colors?.accent || brandKit.primary_color || base.colors.accent,
    accent2: brandKit.colors?.accent2 || brandKit.secondary_color || base.colors.accent2,
    accent3: brandKit.colors?.accent3 || brandKit.text_light || base.colors.accent3,
    ink: brandKit.colors?.ink || brandKit.dark_color || base.colors.ink,
    paper: brandKit.colors?.paper || brandKit.background_color || base.colors.paper,
  };
  const fonts = {
    display: brandKit.fonts?.display || brandKit.display_font || base.fonts.display,
    text: brandKit.fonts?.text || brandKit.body_font || base.fonts.text,
  };

  const profile = {
    ...base,
    style_id: `brand:${idSlug}:v1`,
    colors,
    fonts,
    captions: {
      ...base.captions,
      font: fonts.display,
      color: colors.accent3,
      highlight_color: colors.accent,
    },
    logo_asset_id: brandKit.logo_asset_id ?? null,
  };

  const errs = validateStyleProfileContract(profile);
  if (errs.length) {
    throw new Error(`Taught style profile invalid: ${errs.join('; ')}`);
  }
  return profile;
}

export function buildStoryboardLike({ styleId, topic, businessId = 'biz_demo_01', platform = 'instagram_reel', cta = 'Comment INFO for the full guide.' }) {
  const cleanTopic = String(topic || '3 Things To Know Before You Start').trim();
  const draft = {
    storyboard_id: `sb_${slugify(cleanTopic).slice(0, 28)}_01`,
    business_id: businessId,
    version: 1,
    mode: 'faceless',
    platform,
    target_platforms: ['instagram', 'facebook', 'tiktok', 'youtube', 'linkedin'],
    aspect: '9:16',
    target_seconds: 24,
    style_id: styleId,
    voice: {
      provider: 'kokoro',
      voice_id: 'am_onyx',
      draft: true,
    },
    footage_ids: [],
    cover: {
      title: cleanTopic.slice(0, 60),
      subtitle: 'Quick breakdown in under 30 seconds',
      frame_style: 'hook_card',
      safe_zone: 'center_4x5_in_9x16',
      timestamp_ms: 0,
    },
    caption: `${cleanTopic}. Save this quick breakdown so you do not miss the key details.`,
    hashtags: ['#QuickTips', '#LocalBusiness', '#HowTo'],
    cta,
    caption_rules: {
      ban_phrases: ['shared for fun', 'AI-written lines', 'Claude Opus 5.5'],
      allow_compliance_disclaimer: true,
    },
    scenes: [
      {
        n: 1,
        script: `${cleanTopic}. Here is what most people miss right at the start.`,
        on_screen_text: cleanTopic,
        visual: 'hook_title_card',
        seconds: 6.0,
        note: null,
        status: 'ok',
      },
      {
        n: 2,
        script: 'First, lock in the basics early so there are zero surprises later.',
        on_screen_text: '1. Lock In The Basics',
        visual: 'stat_callout',
        seconds: 9.0,
        note: null,
        status: 'ok',
      },
      {
        n: 3,
        script: `${cta}`,
        on_screen_text: cta,
        visual: 'cta_end_card',
        seconds: 9.0,
        note: null,
        status: 'ok',
      },
    ],
    compliance: {
      claims_sourced: true,
      disclaimer: 'General informational guidance.',
    },
  };
  const hash = 'sha256:' + createHash('sha256').update(JSON.stringify(draft)).digest('hex');
  const full = { ...draft, hash };
  const errs = validateStoryboardContract(full);
  if (errs.length) throw new Error(`Generated storyboard invalid: ${errs.join('; ')}`);
  return full;
}

async function main() {
  const args = process.argv.slice(2);
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) {
      const k = args[i].slice(2);
      flags[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : 'true';
    }
  }
  if (!flags['brand-kit'] && !flags.like) {
    console.log('Usage:\n  node presets/teach-style.mjs --brand-kit <kit.json> --out <dir> [--base clean-modern] [--render-previews]\n  node presets/teach-style.mjs --like <preset-id> --topic "..." --out <dir>');
    process.exit(0);
  }
  const outDir = resolve(flags.out || './taught-style-out');
  mkdirSync(outDir, { recursive: true });

  if (flags['brand-kit']) {
    const kit = JSON.parse(readFileSync(resolve(flags['brand-kit']), 'utf8'));
    const profile = buildStyleFromBrandKit(kit, flags.base || 'clean-modern');
    const profilePath = join(outDir, 'profile.json');
    writeFileSync(profilePath, JSON.stringify(profile, null, 2) + '\n', 'utf8');
    console.log(`Wrote ${profilePath} (${profile.style_id})`);

    if (flags['render-previews'] === 'true') {
      const previewSb = buildStoryboardLike({
        styleId: profile.style_id,
        topic: kit.sample_topic || `${kit.business_name || 'Brand'} Style Preview`,
      });
      await renderStoryboard({ storyboard: previewSb, styleProfile: profile, outDir: join(outDir, 'previews') });
      console.log(`Rendered 3-scene preview + cover + contact sheet in ${join(outDir, 'previews')}`);
    }
    return;
  }

  if (flags.like) {
    const styleId = flags.like.startsWith('preset:') ? flags.like : `preset:${flags.like}`;
    const sb = buildStoryboardLike({ styleId, topic: flags.topic || 'Cold Weather Windshield Care' });
    const sbPath = join(outDir, 'storyboard.json');
    writeFileSync(sbPath, JSON.stringify(sb, null, 2) + '\n', 'utf8');
    console.log(`Wrote ${sbPath} (${sb.storyboard_id} using ${sb.style_id})`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err?.message || String(err));
    process.exit(1);
  });
}
