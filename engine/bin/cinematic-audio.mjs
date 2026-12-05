/*
 * Zara Video Engine: Cinematic Audio Bridge (eleven_v3 + SFX + music_v1)
 * Bridges contracts/storyboard.schema.json v1.1 `audio` + `voice` blocks into
 * engine/templates/cinematic-short/audio_elevenlabs.py (derived from
 * tubby124/contentskills@bb05037, AGPL-3.0-only).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const AUDIO_SCRIPT = join(__dirname, '..', 'templates', 'cinematic-short', 'audio_elevenlabs.py');

export function buildShortAudioPlan(storyboard, {
  includeVo = false,
  sceneStartTimes = {},
  totalDurationS = null,
} = {}) {
  const scenes = Array.isArray(storyboard?.scenes) ? storyboard.scenes : [];
  let cursor = 0;
  const computedStarts = {};
  for (const s of scenes) {
    computedStarts[s.n] = Number.isFinite(sceneStartTimes[s.n]) ? sceneStartTimes[s.n] : cursor;
    cursor += Number(s.seconds) || 0;
  }
  const runtime = Number.isFinite(totalDurationS) && totalDurationS > 0
    ? totalDurationS
    : Math.max(1, cursor || Number(storyboard?.target_seconds) || 30);

  const voice = storyboard?.voice || {};
  const settings = voice.settings || {};
  const modelId = voice.model_id || 'eleven_v3';

  const voices = {};
  if (voice.voice_id) {
    voices.narrator = {
      voice_id: voice.voice_id,
      model_id: modelId,
      stability: typeof settings.stability === 'number' ? settings.stability : 0.45,
      similarity: typeof settings.similarity_boost === 'number' ? settings.similarity_boost : 0.8,
      style: typeof settings.style === 'number' ? settings.style : 0.2,
    };
  }

  const frames = includeVo
    ? scenes.map((s) => ({
        id: `scene_${s.n}`,
        speaker: 'Narrator',
        line: s.script,
        t: Number((computedStarts[s.n] ?? 0).toFixed(3)),
      }))
    : [];

  const sfxItems = Array.isArray(storyboard?.audio?.sfx)
    ? storyboard.audio.sfx
        .filter((item) => item && typeof item.prompt === 'string' && item.prompt.trim())
        .map((item) => ({
          cue: item.prompt.trim(),
          t: Number((computedStarts[item.scene_n] ?? 0).toFixed(3)),
          scene_n: item.scene_n,
        }))
    : [];

  const musicSpec = storyboard?.audio?.music;
  const music = musicSpec && typeof musicSpec === 'object' && musicSpec.prompt
    ? {
        prompt: String(musicSpec.prompt).trim(),
        length_ms: Number.isInteger(musicSpec.length_ms)
          ? musicSpec.length_ms
          : Math.round(runtime * 1000),
        duck_db: typeof musicSpec.duck_db === 'number' ? musicSpec.duck_db : -8,
      }
    : null;

  return {
    approvals: {
      script: {
        by: String(storyboard?.business_id || 'zara-owner'),
        at: new Date().toISOString(),
        ref: String(storyboard?.hash || storyboard?.storyboard_id || 'approved'),
      },
    },
    storyboard: {
      runtime,
      frames,
    },
    audio_plan: {
      model_id: modelId,
      voices,
      sfx: sfxItems,
      ...(music ? { music } : {}),
    },
  };
}

export function generateCinematicAudio({
  storyboard,
  workDir,
  pythonBin = process.env.CONTENTSKILLS_VOICE_PYTHON || 'python3',
  includeVo = false,
  sceneStartTimes = {},
  totalDurationS = null,
  dryRun = false,
  spawnSyncFn = spawnSync,
} = {}) {
  const hasSfx = Array.isArray(storyboard?.audio?.sfx) && storyboard.audio.sfx.length > 0;
  const hasMusic = Boolean(storyboard?.audio?.music && storyboard.audio.music.prompt);
  if (!includeVo && !hasSfx && !hasMusic) {
    return { generated: false, manifest: null, outDir: null };
  }
  if (!existsSync(AUDIO_SCRIPT)) {
    throw new Error(`Cinematic audio script missing at ${AUDIO_SCRIPT}`);
  }

  const audioDir = join(workDir, 'cinematic-audio');
  mkdirSync(audioDir, { recursive: true });
  const planDoc = buildShortAudioPlan(storyboard, { includeVo, sceneStartTimes, totalDurationS });
  const shortPath = join(audioDir, 'short.json');
  writeFileSync(shortPath, JSON.stringify(planDoc, null, 2) + '\n', 'utf8');

  const args = [AUDIO_SCRIPT, shortPath, '--out', audioDir];
  if (hasSfx) args.push('--sfx');
  if (hasMusic) args.push('--music');
  if (dryRun) args.push('--dry-run');

  const res = spawnSyncFn(pythonBin, args, {
    encoding: 'utf8',
    env: process.env,
    timeout: 180_000,
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`cinematic-audio failed (exit ${res.status}): ${(res.stderr || res.stdout || '').slice(0, 400)}`);
  }

  if (dryRun) {
    return { generated: false, dryRun: true, stdout: res.stdout || '', outDir: audioDir, manifest: null };
  }

  const manifestPath = join(audioDir, 'audio_manifest.json');
  const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : null;
  if (manifest?.music?.file) {
    manifest.music.path = join(audioDir, manifest.music.file);
  }
  return { generated: true, manifest, outDir: audioDir };
}
