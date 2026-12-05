/*
 * Zara Video Engine: Avatar A-roll Assembly Helper (AGPL-3.0-only)
 * Supports mode="avatar" with either:
 *   1. HeyGen pre-rendered twin/photo avatar MP4 downloaded via claim.media (scene_n=0, role="avatar"), or
 *   2. fal.ai LatentSync lip-sync over a base avatar video clip synced to scene audio.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { lipsyncWithFal } from './lipsync-fal.mjs';

function runFfmpeg(ffmpegBin, args, label) {
  const res = spawnSync(ffmpegBin, args, { encoding: 'utf8', timeout: 120_000 });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`${label} failed (exit ${res.status}): ${(res.stderr || '').slice(0, 300)}`);
  }
}

export function planAvatarSegments(storyboard) {
  const character = storyboard?.character || null;
  const provider = character?.provider || null;
  const scenes = Array.isArray(storyboard?.scenes) ? storyboard.scenes : [];
  const avatarScenes = [];
  const brollScenes = [];

  for (const scene of scenes) {
    const media = scene.media || {};
    const layout = media.layout || 'full';
    const isAvatar =
      media.kind === 'avatar' ||
      layout === 'pip' ||
      (storyboard?.mode === 'avatar' && (!media.kind || media.kind === 'theme') && scene.n === 1);
    if (isAvatar) {
      avatarScenes.push({
        scene_n: scene.n,
        layout,
        seconds: Number(scene.seconds) || 4,
      });
    } else {
      brollScenes.push({
        scene_n: scene.n,
        kind: media.kind || 'theme',
        layout,
      });
    }
  }

  return {
    enabled: storyboard?.mode === 'avatar' || avatarScenes.length > 0,
    provider,
    characterName: character?.name || null,
    likenessConfirmed: character?.likeness_confirmed === true,
    syntheticDisclosure: true,
    avatarScenes,
    brollScenes,
  };
}

/*
 * LatentSync base clip size: 720 on the short side, matching the storyboard aspect
 * (9:16 -> 720x1280, 16:9 -> 1280x720, 1:1 -> 720x720, 4:5 -> 720x900).
 */
export function resolveLipsyncFrameSize(dims) {
  const width = Number(dims?.width) || 1080;
  const height = Number(dims?.height) || 1920;
  const scale = 720 / Math.min(width, height);
  const even = (v) => Math.max(2, Math.round((v * scale) / 2) * 2);
  return { width: even(width), height: even(height) };
}

export async function assembleAvatarAroll({
  storyboard,
  preparedScenes = [],
  workDir,
  ffmpegBin = process.env.FFMPEG_PATH || 'ffmpeg',
  lipsyncFn = lipsyncWithFal,
  dims = null,
} = {}) {
  const plan = planAvatarSegments(storyboard);
  if (!plan.enabled || plan.avatarScenes.length === 0) {
    return { assembled: false, plan, segments: new Map() };
  }

  const avatarDir = join(workDir, 'avatar');
  mkdirSync(avatarDir, { recursive: true });
  const targetNums = new Set(plan.avatarScenes.map((s) => s.scene_n));
  const items = preparedScenes.filter((p) => targetNums.has(p.scene.n));
  const segments = new Map();

  if (plan.provider === 'heygen') {
    const masterPath = storyboard.avatar_video_path;
    if (!masterPath || !existsSync(masterPath)) {
      throw Object.assign(
        new Error('AVATAR_MEDIA_MISSING: HeyGen avatar_video_path was not provided or does not exist'),
        { code: 'AVATAR_MEDIA_MISSING' },
      );
    }
    let cursor = 0;
    for (const item of items) {
      segments.set(item.scene.n, {
        provider: 'heygen',
        videoPath: masterPath,
        startS: Number(cursor.toFixed(3)),
        durationS: item.dur,
      });
      cursor += item.dur;
    }
    return { assembled: true, plan, segments };
  }

  // fal.ai LatentSync flow over base avatar clip + concatenated avatar audio
  const baseClip = storyboard.avatar_video_path || items.find((i) => i.scene.video_clip && existsSync(i.scene.video_clip))?.scene.video_clip;
  if (!baseClip || !existsSync(baseClip)) {
    throw Object.assign(
      new Error('AVATAR_MEDIA_MISSING: base avatar video clip not found for fal lipsync'),
      { code: 'AVATAR_MEDIA_MISSING' },
    );
  }
  if (!process.env.FAL_KEY) {
    throw Object.assign(new Error('KEY_MISSING: FAL_KEY is required for fal avatar lipsync'), {
      code: 'KEY_MISSING',
    });
  }

  const audioListPath = join(avatarDir, 'avatar-audio.txt');
  writeFileSync(
    audioListPath,
    items.map((it) => `file '${it.wavPath.replace(/'/g, "'\\''")}'`).join('\n') + '\n',
    'utf8',
  );
  const audioMp3Path = join(avatarDir, 'avatar-audio.mp3');
  runFfmpeg(ffmpegBin, [
    '-y', '-f', 'concat', '-safe', '0', '-i', audioListPath,
    '-c:a', 'libmp3lame', '-b:a', '192k',
    audioMp3Path,
  ], 'Concatenate avatar audio');

  const totalDur = items.reduce((sum, it) => sum + (Number(it.dur) || 0), 0);
  const frame = resolveLipsyncFrameSize(dims);
  const srcPath = join(avatarDir, 'avatar-src.mp4');
  runFfmpeg(ffmpegBin, [
    '-y', '-stream_loop', '-1', '-i', baseClip,
    '-t', Math.max(1, totalDur).toFixed(2),
    '-vf', `scale=${frame.width}:${frame.height}:force_original_aspect_ratio=increase,crop=${frame.width}:${frame.height},setsar=1,fps=25,format=yuv420p`,
    '-an', '-c:v', 'libx264', '-preset', 'fast', '-crf', '18',
    srcPath,
  ], 'Prepare avatar base video');

  const syncedPath = join(avatarDir, 'avatar-synced.mp4');
  await lipsyncFn({
    videoPath: srcPath,
    audioPath: audioMp3Path,
    outPath: syncedPath,
  });

  let cursor = 0;
  for (const item of items) {
    segments.set(item.scene.n, {
      provider: 'fal-latentsync',
      videoPath: syncedPath,
      startS: Number(cursor.toFixed(3)),
      durationS: item.dur,
    });
    cursor += item.dur;
  }

  return { assembled: true, plan, segments };
}
