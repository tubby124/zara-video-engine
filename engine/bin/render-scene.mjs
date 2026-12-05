/*
 * Zara Video Engine — Style-driven scene, cover, B-roll, footage, and animated-caption renderer
 * Derived from ContentSkills (AGPL-3.0-only, commit 6b43068).
 * All colors and fonts are read exclusively from styleProfile (no hard-coded tokens).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { detectCapabilities } from './capabilities.mjs';
import { lipsyncWithFal } from './lipsync-fal.mjs';
import { generateCinematicAudio } from './cinematic-audio.mjs';
import { assembleAvatarAroll } from './avatar.mjs';

import {
  ASPECT_DIMENSIONS,
  HOOK_PUNCH_IN,
  probeDuration,
  resolveAspectDimensions,
  resolvePipGeometry,
  runOrThrow,
} from './render-scene/layout-and-constants.mjs';
import {
  CAPTION_PRESETS,
  distributeWordTimings,
  groupWordsIntoChunks,
  parseWordTimingsFromAlignment,
  resolveCaptionChunking,
  resolveCaptionPosition,
  resolveCaptionPreset,
  resolveHighlightColor,
} from './render-scene/caption-presets.mjs';
import {
  buildCaptionOverlayHtml,
  buildCoverHtml,
  buildSceneHtml,
} from './render-scene/html-builders.mjs';
import {
  renderHtmlToPng,
  renderOverlayPngsWithCdp,
} from './render-scene/cdp-renderer.mjs';
import {
  buildSceneOverlayTimeline,
  buildSilenceTrimFilter,
  parseSilenceDetect,
  planSilenceTrim,
  resolveTrimSilence,
  synthesizeSceneAudio,
  trimSilenceWav,
} from './render-scene/media-audio.mjs';
import {
  buildPipCompositeTail,
  buildSplitFilterComplex,
  buildTransitionFilterComplex,
  kenBurnsExpr,
  resolveFootageTrim,
  resolveTransition,
} from './render-scene/ffmpeg-builders.mjs';

export {
  ASPECT_DIMENSIONS,
  CAPTION_PRESETS,
  HOOK_PUNCH_IN,
  resolveAspectDimensions,
  resolvePipGeometry,
  resolveCaptionPosition,
  resolveHighlightColor,
  resolveCaptionPreset,
  resolveCaptionChunking,
  resolveTransition,
  buildTransitionFilterComplex,
  resolveTrimSilence,
  parseSilenceDetect,
  planSilenceTrim,
  buildSilenceTrimFilter,
  parseWordTimingsFromAlignment,
  distributeWordTimings,
  groupWordsIntoChunks,
  buildCoverHtml,
  buildSceneHtml,
  buildCaptionOverlayHtml,
  resolveFootageTrim,
  buildSplitFilterComplex,
  kenBurnsExpr,
};

export async function renderStoryboard({ storyboard, styleProfile, outDir }) {
  const caps = detectCapabilities();
  if (!caps.tools.ffmpeg.available) {
    throw new Error('ffmpeg is required for engine make');
  }
  if (!caps.tools.chrome.available) {
    throw new Error('Headless Chrome is required for engine make (set CHROME_PATH if installed elsewhere)');
  }
  if (storyboard.voice?.provider === 'elevenlabs' && !process.env.ELEVENLABS_API_KEY) {
    throw new Error('KEY_MISSING: ELEVENLABS_API_KEY is required when voice.provider is elevenlabs');
  }
  const wantsPipLipsync = Boolean(storyboard.pip_lipsync || storyboard.scenes.some((s) => s.pip_lipsync));
  if (wantsPipLipsync && !process.env.FAL_KEY) {
    throw new Error('KEY_MISSING: FAL_KEY is required when pip_lipsync is enabled');
  }
  const isAvatarMode = storyboard.mode === 'avatar';
  if (isAvatarMode && storyboard.character?.provider === 'fal' && !process.env.FAL_KEY) {
    throw Object.assign(new Error('KEY_MISSING: FAL_KEY is required for fal avatar lipsync'), { code: 'KEY_MISSING' });
  }

  const ffmpegBin = caps.tools.ffmpeg.path || 'ffmpeg';
  const ffprobeBin = caps.tools.ffprobe.path || 'ffprobe';
  const chromeBin = caps.tools.chrome.path;
  const dims = resolveAspectDimensions(storyboard);
  const transition = resolveTransition(storyboard);
  const wantsSilenceTrim = resolveTrimSilence(storyboard);
  const captionPosition = resolveCaptionPosition(storyboard, styleProfile);
  const highlight = resolveHighlightColor(storyboard, styleProfile);
  const captionPreset = resolveCaptionPreset(storyboard, styleProfile);

  const workDir = join(outDir, '_work');
  mkdirSync(workDir, { recursive: true });

  // 1. Render cover.jpg (aspect canvas, <= 2 MiB, centered 4:5 safe zone)
  const coverHtml = join(workDir, 'cover.html');
  const coverPng = join(workDir, 'cover.png');
  const coverJpg = join(outDir, 'cover.jpg');
  writeFileSync(coverHtml, buildCoverHtml({ storyboard, styleProfile }), 'utf8');
  renderHtmlToPng(chromeBin, coverHtml, coverPng, dims);
  runOrThrow(ffmpegBin, ['-y', '-i', coverPng, '-q:v', '3', coverJpg], 'Convert cover.jpg');
  const coverBytes = statSync(coverJpg).size;
  if (coverBytes > 2 * 1024 * 1024) {
    throw new Error(`cover.jpg exceeds 2 MiB limit (${coverBytes} bytes)`);
  }

  // 2. Synthesize audio for all scenes first (gives exact durations & word timings)
  let voiceBackend = 'ffmpeg_silence_fallback';
  let voiceModelUsed = null;
  const totalScenes = storyboard.scenes.length;
  const preparedScenes = [];
  const allOverlayTasks = [];
  const sceneStartTimes = {};
  let timelineCursor = 0;

  const silenceTrim = { enabled: wantsSilenceTrim, scenes_trimmed: 0, removed_s: 0 };

  // 2a. Voice pass: synthesize (and optionally silence-trim) every scene so durations are final.
  for (const scene of storyboard.scenes) {
    const wavPath = join(workDir, `scene-${scene.n}.wav`);
    const audioInfo = await synthesizeSceneAudio({
      scene,
      storyboard,
      outWav: wavPath,
      workDir,
      ffmpegBin,
      ffprobeBin,
      caps,
    });
    voiceBackend = audioInfo.backend;
    voiceModelUsed = audioInfo.model_used ?? null;
    let dur = audioInfo.duration;
    let words = audioInfo.words || [];
    if (wantsSilenceTrim) {
      const trimmed = trimSilenceWav({ ffmpegBin, ffprobeBin, wavPath, words });
      if (trimmed.applied) {
        dur = Math.max(0.8, Number((trimmed.duration + 0.25).toFixed(2)));
        words = trimmed.words;
        silenceTrim.scenes_trimmed += 1;
        silenceTrim.removed_s = Number((silenceTrim.removed_s + trimmed.removedS).toFixed(3));
      }
    }
    sceneStartTimes[scene.n] = Number(timelineCursor.toFixed(3));
    timelineCursor += dur;
    const hasVideoClip = Boolean(scene.video_clip && existsSync(scene.video_clip));
    const hasBgImage = !hasVideoClip && Boolean(scene.background_image && existsSync(scene.background_image));
    const hasPip = Boolean(scene.pip_video && existsSync(scene.pip_video));
    preparedScenes.push({ scene, wavPath, dur, words, hasVideoClip, hasBgImage, hasPip, overlayConcatPath: null, avatarPrimary: null });
  }

  // 2b. Avatar A-roll: slice the HeyGen master (or fal LatentSync result) into per-scene segments.
  //     layout 'pip' puts the avatar in the bubble over B-roll; any other layout makes it the primary clip.
  let avatarAssembly = null;
  if (isAvatarMode) {
    avatarAssembly = await assembleAvatarAroll({
      storyboard,
      preparedScenes,
      workDir,
      ffmpegBin,
      dims,
      lipsyncFn: lipsyncWithFal,
    });
    if (avatarAssembly.assembled) {
      for (const item of preparedScenes) {
        const seg = avatarAssembly.segments.get(item.scene.n);
        if (!seg) continue;
        const layout = item.scene.media?.layout || 'full';
        if (layout === 'pip') {
          item.effectivePipVideo = seg.videoPath;
          item.effectivePipStartS = seg.startS;
          item.hasPip = true;
        } else {
          item.avatarPrimary = { path: seg.videoPath, startS: seg.startS, provider: seg.provider };
          item.hasVideoClip = true;
          item.hasBgImage = false;
        }
      }
    }
  }

  // 2c. Caption pass: every scene (footage, B-roll, avatar, and faceless cards) gets synced word-pop captions.
  for (const item of preparedScenes) {
    const isCard = !item.hasVideoClip && !item.hasBgImage;
    const timeline = buildSceneOverlayTimeline({
      scene: item.scene,
      totalScenes,
      storyboard,
      styleProfile,
      words: item.words,
      totalDur: item.dur,
      workDir,
      hasPip: item.hasPip,
      // The faceless backdrop card already shows on_screen_text large; skip the duplicate headline pill.
      showHeadline: !isCard,
    });
    item.overlayConcatPath = timeline.concatPath;
    allOverlayTasks.push(...timeline.tasks);
  }

  // 2d. Optional ElevenLabs cinematic SFX + music_v1 generation (approved storyboard only)
  let cinematicAudio = null;
  if (
    (storyboard.audio?.sfx?.length || storyboard.audio?.music) &&
    process.env.ELEVENLABS_API_KEY
  ) {
    cinematicAudio = generateCinematicAudio({
      storyboard,
      workDir,
      includeVo: false,
      sceneStartTimes,
      totalDurationS: timelineCursor,
    });
  }

  // 3. Batch-render all transparent animated-caption PNGs via a single Chrome CDP session
  if (allOverlayTasks.length > 0) {
    await renderOverlayPngsWithCdp(chromeBin, allOverlayTasks, dims);
  }

  const anyPip = preparedScenes.some((item) => item.hasPip);
  if (wantsPipLipsync && anyPip) {
    const pipGroups = new Map();
    for (const item of preparedScenes) {
      // Avatar bubbles are already lip-synced upstream; only group raw pip_video scenes.
      if (!item.hasPip || item.effectivePipVideo || !item.scene.pip_video) continue;
      const key = item.scene.pip_video;
      if (!pipGroups.has(key)) pipGroups.set(key, []);
      pipGroups.get(key).push(item);
    }

    let groupIdx = 0;
    for (const [pipVideoPath, groupItems] of pipGroups.entries()) {
      const idx = groupIdx++;
      const audioListPath = join(workDir, `pip-group-${idx}-audio.txt`);
      writeFileSync(
        audioListPath,
        groupItems.map((it) => `file '${it.wavPath.replace(/'/g, "'\\''")}'`).join('\n') + '\n',
        'utf8',
      );
      const audioMp3Path = join(workDir, `pip-group-${idx}-audio.mp3`);
      runOrThrow(ffmpegBin, [
        '-y', '-f', 'concat', '-safe', '0', '-i', audioListPath,
        '-c:a', 'libmp3lame', '-b:a', '192k',
        audioMp3Path,
      ], `Concatenate PiP group ${idx} audio`);

      const groupDur = groupItems.reduce((sum, it) => sum + it.dur, 0);
      const initialStartS = Number(groupItems[0].scene.pip_start_s) || 0;
      const srcPath = join(workDir, `pip-group-${idx}-src.mp4`);
      const startArgs = initialStartS > 0 ? ['-ss', String(initialStartS)] : [];
      runOrThrow(ffmpegBin, [
        '-y', '-stream_loop', '-1', ...startArgs, '-i', pipVideoPath,
        '-t', groupDur.toFixed(2),
        '-vf', 'scale=512:512:force_original_aspect_ratio=increase,crop=512:512,setsar=1,fps=25,format=yuv420p',
        '-an', '-c:v', 'libx264', '-preset', 'fast', '-crf', '18',
        srcPath,
      ], `Prepare PiP group ${idx} base video`);

      const syncedPath = join(workDir, `pip-group-${idx}-synced.mp4`);
      await lipsyncWithFal({
        videoPath: srcPath,
        audioPath: audioMp3Path,
        outPath: syncedPath,
      });

      let groupCursor = 0;
      for (const it of groupItems) {
        it.effectivePipVideo = syncedPath;
        it.effectivePipStartS = Number(groupCursor.toFixed(3));
        groupCursor += it.dur;
      }
    }
  }

  const pipMaskPath = join(workDir, 'pip-mask.png');
  const pipGeo = resolvePipGeometry(dims);
  if (anyPip) {
    const half = pipGeo.size / 2;
    const r = half - 4;
    runOrThrow(ffmpegBin, [
      '-y', '-f', 'lavfi', '-i', `color=c=black:s=${pipGeo.size}x${pipGeo.size}:d=1`,
      '-vf', `format=gray,geq=lum='if(lte(pow(X-${half},2)+pow(Y-${half},2),${r}*${r}),255,0)'`,
      '-frames:v', '1', pipMaskPath,
    ], 'Generate circular PiP mask');
  }

  // 4. Encode each scene MP4 segment (avatar A-roll, real video_clip, Ken Burns B-roll, or faceless card + captions)
  const segmentPaths = [];
  const eqFilter = `eq=contrast=${styleProfile.grade.contrast}:saturation=${styleProfile.grade.saturation}`;
  const W = dims.width;
  const H = dims.height;
  // xfade blends neighbouring scenes; a per-scene fade-from-black would flash inside the blend.
  const useSceneFadeIn = transition.kind === 'none' || preparedScenes.length < 2;

  for (const item of preparedScenes) {
    const { scene, wavPath, dur, hasVideoClip, hasBgImage, hasPip, overlayConcatPath } = item;
    const segPath = join(workDir, `scene-${scene.n}.mp4`);
    const fadeIn = useSceneFadeIn && scene.n > 1 ? ',fade=t=in:st=0:d=0.14' : '';
    const pipPath = item.effectivePipVideo || scene.pip_video;
    const pipStartS = item.effectivePipVideo ? item.effectivePipStartS : (Number(scene.pip_start_s) || 0);
    const pipStartArgs = pipStartS > 0 ? ['-ss', pipStartS.toFixed(3)] : [];
    const pipInputs = hasPip ? ['-stream_loop', '-1', ...pipStartArgs, '-i', pipPath, '-loop', '1', '-i', pipMaskPath] : [];
    const compositeTail = hasPip
      ? buildPipCompositeTail({ pipInputIndex: 3, maskInputIndex: 4, overlayInputIndex: 1, dims })
      : `[bg][1:v]overlay=0:0:shortest=1,format=yuv420p[v]`;
    const primaryClipPath = item.avatarPrimary?.path || scene.video_clip;
    const primaryTrim = item.avatarPrimary
      ? { startS: item.avatarPrimary.startS, clipDurS: null }
      : resolveFootageTrim(scene);

    const layout = scene.media?.layout || 'full';
    const isSplit = (layout === 'split_top' || layout === 'split_bottom') && (hasVideoClip || hasBgImage);

    if (isSplit) {
      const { startS, clipDurS } = primaryTrim;
      const startArgs = hasVideoClip && startS > 0 ? ['-ss', startS.toFixed(3)] : [];
      const trimFilter = hasVideoClip && clipDurS !== null
        ? `trim=duration=${clipDurS.toFixed(3)},setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=${Math.max(0, dur - clipDurS + 0.5).toFixed(2)}`
        : '';
      let secondaryPath = scene.secondary_media_path && existsSync(scene.secondary_media_path)
        ? scene.secondary_media_path
        : null;
      let secondaryIsVideo = Boolean(secondaryPath && /\.(mp4|mov|webm|mkv)$/i.test(secondaryPath));
      if (!secondaryPath) {
        const cardHtml = join(workDir, `scene-${scene.n}-split-card.html`);
        const cardPng = join(workDir, `scene-${scene.n}-split-card.png`);
        writeFileSync(cardHtml, buildSceneHtml({ scene, totalScenes, storyboard, styleProfile }), 'utf8');
        renderHtmlToPng(chromeBin, cardHtml, cardPng, dims);
        secondaryPath = cardPng;
        secondaryIsVideo = false;
      }
      const primaryInputs = hasVideoClip
        ? ['-stream_loop', '-1', ...startArgs, '-i', primaryClipPath]
        : ['-loop', '1', '-i', scene.background_image];
      const secondaryInputs = secondaryIsVideo
        ? ['-stream_loop', '-1', '-i', secondaryPath]
        : ['-loop', '1', '-i', secondaryPath];
      const filterComplex = buildSplitFilterComplex({ layout, eqFilter, fadeIn, hasPip, trimFilter, dims });
      runOrThrow(ffmpegBin, [
        '-y',
        ...primaryInputs,
        ...secondaryInputs,
        '-f', 'concat', '-safe', '0', '-i', overlayConcatPath,
        '-i', wavPath,
        ...pipInputs,
        '-filter_complex', filterComplex,
        '-map', '[v]',
        '-map', '3:a',
        '-t', dur.toFixed(2),
        '-r', '30',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21',
        '-c:a', 'aac', '-b:a', '128k',
        '-shortest',
        segPath,
      ], `Encode split (${layout}) segment ${scene.n}`);
    } else if (hasVideoClip) {
      const { startS, clipDurS } = primaryTrim;
      const startArgs = startS > 0 ? ['-ss', startS.toFixed(3)] : [];
      const trimPrefix = clipDurS !== null
        ? `trim=duration=${clipDurS.toFixed(3)},setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=${Math.max(0, dur - clipDurS + 0.5).toFixed(2)},`
        : '';
      const filterComplex = `[0:v]${trimPrefix}scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,${eqFilter}${fadeIn}[bg];${compositeTail}`;
      runOrThrow(ffmpegBin, [
        '-y',
        '-stream_loop', '-1', ...startArgs, '-i', primaryClipPath,
        '-f', 'concat', '-safe', '0', '-i', overlayConcatPath,
        '-i', wavPath,
        ...pipInputs,
        '-filter_complex', filterComplex,
        '-map', '[v]',
        '-map', '2:a',
        '-t', dur.toFixed(2),
        '-r', '30',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21',
        '-c:a', 'aac', '-b:a', '128k',
        '-shortest',
        segPath,
      ], item.avatarPrimary ? `Encode avatar A-roll segment ${scene.n}` : `Encode video_clip segment ${scene.n}`);
    } else if (hasBgImage) {
      const frames = Math.max(2, Math.ceil(dur * 30));
      const kb = kenBurnsExpr(scene.n, frames, dims);
      const filterComplex = `[0:v]scale=${W * 2}:${H * 2}:force_original_aspect_ratio=increase,crop=${W * 2}:${H * 2},${kb},${eqFilter}${fadeIn}[bg];${compositeTail}`;
      runOrThrow(ffmpegBin, [
        '-y',
        '-i', scene.background_image,
        '-f', 'concat', '-safe', '0', '-i', overlayConcatPath,
        '-i', wavPath,
        ...pipInputs,
        '-filter_complex', filterComplex,
        '-map', '[v]',
        '-map', '2:a',
        '-t', dur.toFixed(2),
        '-r', '30',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21',
        '-c:a', 'aac', '-b:a', '128k',
        '-shortest',
        segPath,
      ], `Encode B-roll segment ${scene.n}`);
    } else {
      // Faceless: styled backdrop card + synced word-pop caption overlay (same HUD/caption system as footage).
      const htmlPath = join(workDir, `scene-${scene.n}.html`);
      const pngPath = join(workDir, `scene-${scene.n}.png`);
      writeFileSync(htmlPath, buildSceneHtml({ scene, totalScenes, storyboard, styleProfile, variant: 'backdrop' }), 'utf8');
      renderHtmlToPng(chromeBin, htmlPath, pngPath, dims);
      const filterComplex = `[0:v]scale=${W}:${H},setsar=1,${eqFilter}${fadeIn}[bg];${compositeTail}`;
      runOrThrow(ffmpegBin, [
        '-y',
        '-loop', '1', '-i', pngPath,
        '-f', 'concat', '-safe', '0', '-i', overlayConcatPath,
        '-i', wavPath,
        ...pipInputs,
        '-filter_complex', filterComplex,
        '-map', '[v]',
        '-map', '2:a',
        '-t', dur.toFixed(2),
        '-r', '30',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22',
        '-c:a', 'aac', '-b:a', '128k',
        '-shortest',
        segPath,
      ], `Encode faceless caption segment ${scene.n}`);
    }
    segmentPaths.push(segPath);
  }

  // 5. Join segments into video-raw.mp4: xfade transitions when requested (>= 2 scenes), else stream-copy concat.
  const videoPath = join(outDir, 'video.mp4');
  const rawVideoPath = join(workDir, 'video-raw.mp4');
  const segmentDurations = segmentPaths.map((p) => probeDuration(ffprobeBin, p));
  const xfadePlan = buildTransitionFilterComplex({
    transition: transition.kind,
    segmentDurations,
    transitionS: transition.durationS,
  });
  let transitionApplied = false;
  if (xfadePlan) {
    const xfadeRes = spawnSync(ffmpegBin, [
      '-y',
      ...segmentPaths.flatMap((p) => ['-i', p]),
      '-filter_complex', xfadePlan.filterComplex,
      '-map', xfadePlan.videoLabel,
      '-map', xfadePlan.audioLabel,
      '-r', '30',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '128k',
      '-movflags', '+faststart',
      rawVideoPath,
    ], { encoding: 'utf8' });
    if (xfadeRes.status === 0 && existsSync(rawVideoPath)) {
      transitionApplied = true;
    } else {
      process.stderr.write(`[engine] xfade '${transition.kind}' failed; falling back to hard cuts: ${(xfadeRes.stderr || '').slice(-300)}\n`);
      rmSync(rawVideoPath, { force: true });
    }
  }
  if (!transitionApplied) {
    const concatFile = join(workDir, 'concat.txt');
    writeFileSync(concatFile, segmentPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n') + '\n', 'utf8');
    runOrThrow(ffmpegBin, [
      '-y', '-f', 'concat', '-safe', '0', '-i', concatFile,
      '-c', 'copy',
      '-movflags', '+faststart',
      rawVideoPath,
    ], 'Concatenate video-raw.mp4');
  }

  const isAudioV3 = storyboard.audio_master === 'audio_v3';
  const cinematicMusicPath = cinematicAudio?.manifest?.music?.path && existsSync(cinematicAudio.manifest.music.path)
    ? cinematicAudio.manifest.music.path
    : null;
  const effectiveMusicPath = storyboard.music_path && existsSync(storyboard.music_path)
    ? storyboard.music_path
    : cinematicMusicPath;
  const effectiveSfx = (cinematicAudio?.manifest?.sfx || []).filter((s) => s?.file && existsSync(s.file));

  let audioStageVideoPath = rawVideoPath;
  if (effectiveSfx.length > 0) {
    const sfxVideoPath = join(workDir, 'video-sfx.mp4');
    const sfxInputs = [];
    const sfxFilters = ['[0:a]volume=1.0[base_a]'];
    const mixLabels = ['[base_a]'];
    for (let i = 0; i < effectiveSfx.length; i++) {
      const sfx = effectiveSfx[i];
      const delayMs = Math.max(0, Math.round((Number(sfx.t) || 0) * 1000));
      sfxInputs.push('-i', sfx.file);
      const inIdx = i + 1;
      sfxFilters.push(`[${inIdx}:a]adelay=${delayMs}|${delayMs},volume=0.65[sfx_${i}]`);
      mixLabels.push(`[sfx_${i}]`);
    }
    sfxFilters.push(`${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=first:dropout_transition=2[sfx_out]`);
    runOrThrow(ffmpegBin, [
      '-y',
      '-i', rawVideoPath,
      ...sfxInputs,
      '-filter_complex', sfxFilters.join(';'),
      '-map', '0:v',
      '-map', '[sfx_out]',
      '-c:v', 'copy',
      '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k',
      sfxVideoPath,
    ], 'Mix ElevenLabs SFX cues');
    rmSync(rawVideoPath, { force: true });
    audioStageVideoPath = sfxVideoPath;
  }

  if (effectiveMusicPath) {
    const rawDur = Math.max(1, probeDuration(ffprobeBin, audioStageVideoPath));
    const duckDb = cinematicAudio?.manifest?.music?.duck_db;
    const duckVol = typeof duckDb === 'number' ? Number(Math.pow(10, duckDb / 20).toFixed(3)) : null;
    const musicVol = typeof storyboard.music_volume === 'number'
      ? storyboard.music_volume
      : (duckVol ?? (isAudioV3 ? 0.20 : 0.10));
    const fadeOutAt = Math.max(0, rawDur - 1.2).toFixed(2);
    // Avatar A-roll always ducks the music bed under the talking head.
    const useSidechain = isAudioV3 || Boolean(cinematicMusicPath) || Boolean(avatarAssembly?.assembled);
    const filterComplex = useSidechain
      ? `[0:a]asplit=2[vo_mix][vo_sc];[1:a]volume=${musicVol},afade=t=in:st=0:d=0.4,afade=t=out:st=${fadeOutAt}:d=1.2[music_pre];[music_pre][vo_sc]sidechaincompress=threshold=0.02:ratio=4:attack=20:release=320[music_duck];[vo_mix][music_duck]amix=inputs=2:duration=first:dropout_transition=2,loudnorm=I=-14.5:TP=-1.5:LRA=7[aout]`
      : `[0:a]volume=1.0[va];[1:a]volume=${musicVol},afade=t=in:st=0:d=0.4,afade=t=out:st=${fadeOutAt}:d=1.2[ma];[va][ma]amix=inputs=2:duration=first:dropout_transition=2[aout]`;
    runOrThrow(ffmpegBin, [
      '-y',
      '-i', audioStageVideoPath,
      '-stream_loop', '-1', '-i', effectiveMusicPath,
      '-filter_complex', filterComplex,
      '-map', '0:v',
      '-map', '[aout]',
      '-c:v', 'copy',
      '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k',
      '-movflags', '+faststart',
      videoPath,
    ], useSidechain ? 'Mix Audio V3 sidechain music bed' : 'Mix background music bed');
    rmSync(audioStageVideoPath, { force: true });
  } else if (isAudioV3) {
    runOrThrow(ffmpegBin, [
      '-y',
      '-i', audioStageVideoPath,
      '-af', 'loudnorm=I=-14.5:TP=-1.5:LRA=7',
      '-c:v', 'copy',
      '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k',
      '-movflags', '+faststart',
      videoPath,
    ], 'Master Audio V3 loudness');
    rmSync(audioStageVideoPath, { force: true });
  } else {
    renameSync(audioStageVideoPath, videoPath);
  }

  // 6. Verify Frame 0 is clean (non-black)
  const blackCheck = spawnSync(ffmpegBin, [
    '-i', videoPath, '-t', '0.5', '-vf', 'blackdetect=d=0.05:pix_th=0.10', '-f', 'null', '-',
  ], { encoding: 'utf8' });
  const frame0Black = /black_start:0(\.0+)?\b/.test(blackCheck.stderr || '');
  if (frame0Black) {
    throw new Error('Frame 0 failed non-black check (frame0_clean violation)');
  }

  // 7. Generate contact-sheet.jpg (2x2 grid across scenes)
  const contactSheetPath = join(outDir, 'contact-sheet.jpg');
  const durationS = probeDuration(ffprobeBin, videoPath);
  const fpsSample = Math.max(0.1, 4 / Math.max(durationS, 1));
  runOrThrow(ffmpegBin, [
    '-y', '-i', videoPath,
    '-vf', `fps=${fpsSample.toFixed(4)},scale=${W / 2}:-2,tile=2x2`,
    '-frames:v', '1', '-q:v', '4',
    contactSheetPath,
  ], 'Generate contact-sheet.jpg');

  const videoBytes = statSync(videoPath).size;
  const coverTimestampMs = Number.isInteger(storyboard.cover?.timestamp_ms) ? storyboard.cover.timestamp_ms : 0;

  const manifest = {
    storyboard_id: storyboard.storyboard_id,
    style_id: styleProfile.style_id,
    aspect: dims.aspect,
    width: W,
    height: H,
    voice_provider: storyboard.voice.provider,
    voice_backend: voiceBackend,
    voice_model_used: voiceModelUsed,
    captions: { position: captionPosition, highlight_color: highlight.color, preset: captionPreset, word_pop: true },
    motion: {
      scene_1: 'hook_punch_in',
      punch_in_zoom: HOOK_PUNCH_IN.zoomTo,
      punch_in_seconds: HOOK_PUNCH_IN.seconds,
    },
    transition: {
      requested: transition.kind,
      applied: transitionApplied,
      xfade: transitionApplied ? xfadePlan.xfade : null,
      duration_s: transitionApplied ? xfadePlan.transitionS : 0,
    },
    silence_trim: silenceTrim,
    avatar: avatarAssembly?.assembled
      ? {
          enabled: true,
          provider: avatarAssembly.plan.provider || avatarAssembly.segments.values().next().value?.provider || null,
          character: avatarAssembly.plan.characterName,
          likeness_confirmed: avatarAssembly.plan.likenessConfirmed,
          synthetic_disclosure: true,
          scenes: [...avatarAssembly.segments.keys()],
        }
      : { enabled: false, provider: null, scenes: [] },
    cinematic_audio: {
      sfx_count: effectiveSfx.length,
      music_generated: Boolean(cinematicMusicPath),
    },
    pip_lipsync: wantsPipLipsync && anyPip
      ? { enabled: true, provider: 'fal-latentsync', model: process.env.FAL_LIPSYNC_MODEL || 'fal-ai/latentsync' }
      : { enabled: false, provider: null, model: null },
    video_path: videoPath,
    cover_path: coverJpg,
    contact_sheet_path: contactSheetPath,
    cover_timestamp_ms: coverTimestampMs,
    frame0_clean: true,
    duration_s: Number(durationS.toFixed(2)),
    bytes: videoBytes,
    cover_bytes: coverBytes,
  };
  writeFileSync(join(outDir, 'render-manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  return manifest;
}
