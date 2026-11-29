#!/usr/bin/env node
/*
 * Zara Video Engine — Video Director SHOTPACK -> Zara Storyboard Converter
 * Bridges GrokBot/Flow SHOTPACK JSONs into contract-valid Zara Studio storyboards.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DEFAULT_BANNED_PHRASES, validateStoryboardContract } from '../engine/bin/contract-check.mjs';

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function slugify(str) {
  return String(str || 'eda-short')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'eda_short';
}

export function convertShotpackToStoryboard(shotpack, options = {}) {
  if (!shotpack || typeof shotpack !== 'object') {
    throw new Error('shotpack must be a JSON object');
  }
  const shots = Array.isArray(shotpack.shots) ? shotpack.shots : [];
  if (shots.length === 0) {
    throw new Error('shotpack.shots must be a non-empty array');
  }

  const businessId = options.businessId || shotpack.business_id || 'a9f33c31-19e9-49f2-8481-8f78509f0a06';
  const isDraft = Boolean(options.draft);
  const voiceId = options.voiceId || shotpack.voice_id || (isDraft ? 'bm_george' : 'TBD_ELEVENLABS_VOICE');
  const voice = isDraft
    ? { provider: 'kokoro', voice_id: voiceId, draft: true }
    : { provider: 'elevenlabs', voice_id: voiceId, draft: false };

  const voList = Array.isArray(shotpack.story?.vo) ? shotpack.story.vo : [];
  const textTrack = Array.isArray(shotpack.text_track) ? shotpack.text_track : [];

  const scenes = shots.map((shot, idx) => {
    const n = idx + 1;
    const matchedVo = voList[idx];
    const matchedText = textTrack.find((t) => t.shot === shot.id);
    const script = String(shot.script || matchedVo?.text || shot.narration || shot.body_action || `Beat ${n}.`).trim();
    const onScreenText = String(shot.on_screen_text || matchedText?.text || '').trim();
    const seconds = Number(shot.seconds || (Array.isArray(shot.slot) && shot.slot.length === 2 ? Number(shot.slot[1]) - Number(shot.slot[0]) : 0) || shot.source_len || 5);

    let visual = shot.visual;
    if (!visual) {
      if (shot.render_clip || shot.video_clip) visual = 'flow_hero';
      else if (shot.motion_card) visual = 'herk_hud_card';
      else if (shot.proof_still || shot.background_image) visual = 'nasa_proof_still';
      else visual = 'eda_telemetry_card';
    }

    const scene = {
      n,
      script,
      on_screen_text: onScreenText,
      visual,
      seconds: Number(Math.max(0.5, seconds).toFixed(2)),
      note: null,
      status: 'ok',
    };

    const videoClip = shot.render_clip || shot.video_clip;
    if (videoClip) scene.video_clip = videoClip;
    if (shot.trim_in_s !== undefined) scene.video_start_s = Number(shot.trim_in_s) || 0;
    const bgImg = shot.proof_still || shot.background_image;
    if (!videoClip && bgImg) scene.background_image = bgImg;
    if (shot.source_badge) scene.source_badge = String(shot.source_badge);
    if (shot.hud_metric) scene.hud_metric = shot.hud_metric;
    if (shot.motion_card) scene.motion_card = shot.motion_card;

    return scene;
  });

  const totalSeconds = Math.round(scenes.reduce((sum, s) => sum + s.seconds, 0));
  const seriesSlug = slugify(shotpack.series || shotpack.title || 'eda');
  const partSuffix = shotpack.part ? `_p${shotpack.part}` : '';
  const version = Number.isInteger(shotpack.version) && shotpack.version >= 1 ? shotpack.version : 1;

  const baseStoryboard = {
    storyboard_id: options.storyboardId || shotpack.storyboard_id || `sb_${seriesSlug}${partSuffix}_v${version}`,
    business_id: businessId,
    version,
    mode: options.mode || 'story',
    platform: options.platform || 'youtube_short',
    target_platforms: options.targetPlatforms || shotpack.target_platforms || ['youtube', 'facebook', 'tiktok', 'instagram'],
    aspect: options.aspect || '9:16',
    target_seconds: Math.max(5, Math.min(180, totalSeconds)),
    style_id: options.styleId || shotpack.style_id || 'preset:eda-cosmos',
    voice,
    footage_ids: Array.isArray(shotpack.footage_ids) ? shotpack.footage_ids : [],
    cover: {
      title: shotpack.cover?.title || shotpack.story?.rule_card?.text || shotpack.series || 'Earth Doesnt Apply',
      ...(shotpack.cover?.subtitle ? { subtitle: shotpack.cover.subtitle } : {}),
      frame_style: shotpack.cover?.frame_style || 'hook_card',
      safe_zone: 'center_4x5_in_9x16',
      timestamp_ms: Number.isInteger(shotpack.cover?.timestamp_ms) ? shotpack.cover.timestamp_ms : 1500,
    },
    caption: shotpack.caption || shotpack.story?.logline || 'Physics-true space hypothetical.',
    hashtags: Array.isArray(shotpack.hashtags) && shotpack.hashtags.length > 0
      ? shotpack.hashtags
      : ['#space', '#physics', '#earthdoesntapply', '#astronomy'],
    cta: shotpack.cta || 'Follow @EarthDoesntApply for the next simulation.',
    caption_rules: {
      ban_phrases: DEFAULT_BANNED_PHRASES,
      allow_compliance_disclaimer: true,
    },
    scenes,
    compliance: {
      claims_sourced: shotpack.claims_sourced !== false,
      disclaimer: shotpack.disclaimer || 'Physics simulation based on published NASA/ESA planetary data.',
    },
    hud_mode: options.hudMode || 'cinematic',
    audio_master: options.audioMaster || 'audio_v3',
    watermark: options.watermark || shotpack.watermark || '@EarthDoesntApply',
    ...(shotpack.music_path ? { music_path: shotpack.music_path } : {}),
  };

  const hash = `sha256:${createHash('sha256').update(canonicalJson(baseStoryboard)).digest('hex')}`;
  const storyboard = { ...baseStoryboard, hash };

  const errs = validateStoryboardContract(storyboard);
  if (errs.length > 0) {
    throw new Error(`Invalid converted storyboard: ${errs.join('; ')}`);
  }
  return storyboard;
}

function main() {
  const args = process.argv.slice(2);
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) {
      const k = args[i].slice(2);
      flags[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : 'true';
    }
  }
  if (!flags.in) {
    console.error('Usage: node director/shotpack-to-storyboard.mjs --in <shotpack.json> [--out <storyboard.json>] [--draft] [--voice-id <id>] [--business <id>]');
    process.exit(1);
  }
  const shotpack = JSON.parse(readFileSync(resolve(flags.in), 'utf8'));
  const sb = convertShotpackToStoryboard(shotpack, {
    draft: flags.draft === 'true',
    voiceId: flags['voice-id'],
    businessId: flags.business,
  });
  const json = JSON.stringify(sb, null, 2) + '\n';
  if (flags.out) {
    writeFileSync(resolve(flags.out), json, 'utf8');
    console.log(`Wrote ${flags.out} (${sb.scenes.length} scenes, ${sb.target_seconds}s, ${sb.hash})`);
  } else {
    process.stdout.write(json);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
