/*
 * Voice synthesis, silence detection/trimming, and scene overlay timeline builder.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ENGINE_ROOT, runOrThrow, probeDuration } from './layout-and-constants.mjs';
import {
  resolveCaptionPreset,
  resolveCaptionChunking,
  parseWordTimingsFromAlignment,
  distributeWordTimings,
  groupWordsIntoChunks,
} from './caption-presets.mjs';
import { buildCaptionOverlayHtml } from './html-builders.mjs';

/*
 * Silence trimming (footage / Combine Clips): detect dead air in the scene voiceover with
 * silencedetect, cut it with aselect, and remap word timings so captions stay in sync.
 */
export function resolveTrimSilence(storyboard) {
  const flag = storyboard?.trimSilence === true || storyboard?.trim_silence === true;
  return flag && storyboard?.mode === 'footage';
}

export function parseSilenceDetect(stderr) {
  const silences = [];
  let open = null;
  for (const line of String(stderr || '').split(/\r?\n/)) {
    const s = /silence_start:\s*(-?[0-9.]+)/.exec(line);
    if (s) {
      open = Math.max(0, Number(s[1]));
      continue;
    }
    const e = /silence_end:\s*(-?[0-9.]+)/.exec(line);
    if (e && open !== null) {
      silences.push({ start: open, end: Number(e[1]) });
      open = null;
    }
  }
  return { silences, openStart: open };
}

export function planSilenceTrim({ silences = [], durationS, minGapS = 0.45, keepPadS = 0.12 }) {
  const dur = Number(durationS) || 0;
  const removed = [];
  const sorted = [...silences]
    .map((s) => ({ start: Math.max(0, Number(s.start) || 0), end: Math.min(dur, Number(s.end ?? dur)) }))
    .filter((s) => s.end > s.start)
    .sort((a, b) => a.start - b.start);
  for (const sil of sorted) {
    const isLead = sil.start <= 0.001;
    const isTail = sil.end >= dur - 0.001;
    if (isLead && isTail) continue; // whole clip silent: nothing to trim safely
    let rs;
    let re;
    if (isLead) {
      rs = 0;
      re = sil.end - keepPadS;
    } else if (isTail) {
      rs = sil.start + keepPadS;
      re = dur;
    } else {
      if (sil.end - sil.start < minGapS) continue;
      rs = sil.start + keepPadS;
      re = sil.end - keepPadS;
    }
    if (re - rs >= 0.05) removed.push({ start: Number(rs.toFixed(3)), end: Number(re.toFixed(3)) });
  }
  const keep = [];
  let cursor = 0;
  for (const r of removed) {
    if (r.start - cursor > 0.001) keep.push({ start: cursor, end: r.start });
    cursor = r.end;
  }
  if (dur - cursor > 0.001) keep.push({ start: cursor, end: dur });
  const removedS = Number(removed.reduce((s, r) => s + (r.end - r.start), 0).toFixed(3));
  const mapTime = (t) => {
    const x = Math.max(0, Math.min(dur, Number(t) || 0));
    let shift = 0;
    for (const r of removed) {
      if (x >= r.end) shift += r.end - r.start;
      else if (x > r.start) shift += x - r.start;
      else break;
    }
    return Number((x - shift).toFixed(3));
  };
  return { removed, keep, removedS, trimmedDurationS: Number((dur - removedS).toFixed(3)), mapTime };
}

export function buildSilenceTrimFilter(keep, padS = 0.15) {
  const expr = keep.map((k) => `between(t,${k.start.toFixed(3)},${k.end.toFixed(3)})`).join('+');
  return `aselect='${expr}',asetpts=N/SR/TB,apad=pad_dur=${padS.toFixed(2)}`;
}

export function trimSilenceWav({ ffmpegBin, ffprobeBin, wavPath, words = [], thresholdDb = -40, minSilenceS = 0.25 }) {
  const durationS = probeDuration(ffprobeBin, wavPath);
  if (durationS <= 0.4) return { applied: false, duration: durationS, words, removedS: 0 };
  const detect = spawnSync(ffmpegBin, [
    '-hide_banner', '-i', wavPath,
    '-af', `silencedetect=noise=${thresholdDb}dB:d=${minSilenceS}`,
    '-f', 'null', '-',
  ], { encoding: 'utf8' });
  const { silences, openStart } = parseSilenceDetect(detect.stderr);
  if (openStart !== null) silences.push({ start: openStart, end: durationS });
  const plan = planSilenceTrim({ silences, durationS });
  if (plan.removed.length === 0 || plan.trimmedDurationS < 0.3) {
    return { applied: false, duration: durationS, words, removedS: 0 };
  }
  const tmpPath = wavPath.replace(/\.wav$/, '.trim.wav');
  runOrThrow(ffmpegBin, [
    '-y', '-i', wavPath,
    '-af', buildSilenceTrimFilter(plan.keep),
    '-ar', '48000', '-ac', '2',
    tmpPath,
  ], `Trim silence ${wavPath}`);
  renameSync(tmpPath, wavPath);
  const newDur = probeDuration(ffprobeBin, wavPath);
  const mappedWords = words.map((w) => {
    const start = plan.mapTime(w.start);
    const end = Math.max(start + 0.05, plan.mapTime(w.end));
    return { text: w.text, start, end };
  });
  return { applied: true, duration: Math.max(newDur, plan.trimmedDurationS), words: mappedWords, removedS: plan.removedS };
}

export async function synthesizeElevenLabsAudio({
  text,
  voiceId,
  apiKey,
  outWav,
  workDir,
  sceneN,
  ffmpegBin,
  ffprobeBin,
  model = 'eleven_multilingual_v2',
  voiceSettings = {},
  apiBase = process.env.ELEVENLABS_API_BASE || 'https://api.elevenlabs.io/v1',
}) {
  const base = apiBase.replace(/\/$/, '');
  const tsUrl = `${base}/text-to-speech/${encodeURIComponent(voiceId)}/with-timestamps?output_format=mp3_44100_192`;
  const stability = typeof voiceSettings.stability === 'number' ? voiceSettings.stability : 0.45;
  const similarityBoost = typeof voiceSettings.similarity_boost === 'number' ? voiceSettings.similarity_boost : 0.8;
  const style = typeof voiceSettings.style === 'number' ? voiceSettings.style : 0.2;
  const speed = typeof voiceSettings.speed === 'number'
    ? Math.min(1.3, Math.max(0.7, voiceSettings.speed))
    : 1.0;

  let modelUsed = model || 'eleven_multilingual_v2';
  const makePayload = (m) => JSON.stringify({
    text,
    model_id: m,
    voice_settings: {
      stability,
      similarity_boost: similarityBoost,
      style,
      use_speaker_boost: true,
    },
  });

  let res = await fetch(tsUrl, {
    method: 'POST',
    headers: {
      'xi-api-key': apiKey,
      'content-type': 'application/json',
      accept: 'application/json',
    },
    body: makePayload(modelUsed),
  });

  // Fallback from eleven_v3 to eleven_multilingual_v2 on 400/422 (matches audio_elevenlabs.py)
  if (!res.ok && modelUsed === 'eleven_v3' && (res.status === 400 || res.status === 422)) {
    modelUsed = 'eleven_multilingual_v2';
    res = await fetch(tsUrl, {
      method: 'POST',
      headers: {
        'xi-api-key': apiKey,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: makePayload(modelUsed),
    });
  }

  const mp3Path = join(workDir, `scene-${sceneN}.mp3`);
  let words = [];

  if (res.ok && (res.headers.get('content-type') || '').includes('application/json')) {
    const json = await res.json();
    if (!json.audio_base64) {
      throw new Error('ElevenLabs with-timestamps response missing audio_base64');
    }
    writeFileSync(mp3Path, Buffer.from(json.audio_base64, 'base64'));
    words = parseWordTimingsFromAlignment(json.alignment || json.normalized_alignment);
  } else {
    if (!res.ok) {
      if (res.status === 404 || res.status === 405) {
        res = await fetch(`${base}/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_192`, {
          method: 'POST',
          headers: {
            'xi-api-key': apiKey,
            'content-type': 'application/json',
            accept: 'audio/mpeg',
          },
          body: makePayload(modelUsed),
        });
      }
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`ElevenLabs TTS failed (HTTP ${res.status}): ${errText.slice(0, 200)}`);
      }
    }
    const audioBuf = Buffer.from(await res.arrayBuffer());
    writeFileSync(mp3Path, audioBuf);
  }

  const speedArgs = Math.abs(speed - 1.0) > 0.005 ? ['-af', `atempo=${speed.toFixed(3)}`] : [];
  runOrThrow(ffmpegBin, ['-y', '-i', mp3Path, ...speedArgs, '-ar', '48000', '-ac', '2', outWav], `Convert ElevenLabs audio scene ${sceneN}`);
  const dur = probeDuration(ffprobeBin, outWav);
  if (words.length > 0 && Math.abs(speed - 1.0) > 0.005) {
    words = words.map((w) => ({
      text: w.text,
      start: Number((w.start / speed).toFixed(3)),
      end: Number((w.end / speed).toFixed(3)),
    }));
  }
  if (words.length === 0) {
    words = distributeWordTimings(text, Math.max(dur, 1));
  }
  return { backend: 'elevenlabs', model_used: modelUsed, duration: Math.max(dur, 1), words };
}

export function synthesizeKokoroAudio({ scene, storyboard, outWav, workDir, ffmpegBin, ffprobeBin, caps }) {
  const voiceScript = join(ENGINE_ROOT, 'pipeline', 'voice.py');
  if (!existsSync(voiceScript) || !caps.tools.python?.available || !caps.modes.voice_kokoro) {
    return null;
  }
  const projDir = join(workDir, `kokoro-scene-${scene.n}`);
  mkdirSync(projDir, { recursive: true });
  const shotId = `scene_${scene.n}`;
  const miniBoard = {
    voice: {
      provider: 'kokoro',
      voice: storyboard.voice?.voice_id || 'af_heart',
      speed: typeof storyboard.voice?.settings?.speed === 'number' ? storyboard.voice.settings.speed : 1.0,
    },
    shots: [{ id: shotId, narration: scene.script }],
  };
  writeFileSync(join(projDir, 'storyboard.json'), JSON.stringify(miniBoard, null, 2), 'utf8');
  const res = spawnSync(
    caps.tools.python.path || 'python3',
    [voiceScript, projDir, caps.tools.kokoro.models_dir],
    { encoding: 'utf8', timeout: 60_000 },
  );
  const rawWav = join(projDir, 'voice', `${shotId}.wav`);
  if (res.status !== 0 || !existsSync(rawWav)) {
    return null;
  }
  runOrThrow(ffmpegBin, ['-y', '-i', rawWav, '-ar', '48000', '-ac', '2', outWav], `Convert Kokoro audio scene ${scene.n}`);
  const dur = probeDuration(ffprobeBin, outWav);
  let words = [];
  const voiceJsonPath = join(projDir, 'voice', 'voice.json');
  if (existsSync(voiceJsonPath)) {
    try {
      const parsed = JSON.parse(readFileSync(voiceJsonPath, 'utf8'));
      words = parsed?.shots?.[shotId]?.words || [];
    } catch {}
  }
  const finalDur = Math.max(dur, scene.seconds);
  if (words.length === 0) words = distributeWordTimings(scene.script, finalDur);
  return { backend: 'kokoro', model_used: 'kokoro-v1.1', duration: finalDur, words };
}

export async function synthesizeSceneAudio({ scene, storyboard, outWav, workDir, ffmpegBin, ffprobeBin, caps }) {
  if (storyboard.voice?.provider === 'elevenlabs') {
    const voiceId = storyboard.voice.voice_id;
    const apiKey = process.env.ELEVENLABS_API_KEY;
    if (!voiceId) {
      throw new Error('ElevenLabs voice_id is required when voice.provider is elevenlabs');
    }
    if (!apiKey) {
      throw new Error('KEY_MISSING: ELEVENLABS_API_KEY is required when voice.provider is elevenlabs');
    }
    const el = await synthesizeElevenLabsAudio({
      text: scene.script,
      voiceId,
      apiKey,
      outWav,
      workDir,
      sceneN: scene.n,
      ffmpegBin,
      ffprobeBin,
      model: storyboard.voice.model_id || 'eleven_multilingual_v2',
      voiceSettings: storyboard.voice.settings || {},
    });
    const dur = el.duration >= 1.5 ? Number((el.duration + 0.35).toFixed(2)) : Math.max(el.duration, scene.seconds);
    return { backend: 'elevenlabs', model_used: el.model_used, duration: dur, words: el.words };
  }
  if (storyboard.voice?.provider === 'kokoro' && caps.modes.voice_kokoro) {
    const kokoroRes = synthesizeKokoroAudio({ scene, storyboard, outWav, workDir, ffmpegBin, ffprobeBin, caps });
    if (kokoroRes) return kokoroRes;
  }
  if (caps.tools.macos_say?.available) {
    const aiffPath = outWav.replace(/\.wav$/, '.aiff');
    runOrThrow('/usr/bin/say', ['-o', aiffPath, scene.script], `macOS say scene ${scene.n}`);
    runOrThrow(ffmpegBin, ['-y', '-i', aiffPath, '-ar', '48000', '-ac', '2', outWav], `Convert audio scene ${scene.n}`);
    const dur = probeDuration(ffprobeBin, outWav);
    const finalDur = Math.max(dur, scene.seconds);
    return { backend: 'macos_say_draft', model_used: null, duration: finalDur, words: distributeWordTimings(scene.script, finalDur) };
  }
  runOrThrow(ffmpegBin, [
    '-y', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo',
    '-t', String(scene.seconds),
    outWav,
  ], `Silent audio scene ${scene.n}`);
  return { backend: 'ffmpeg_silence_fallback', model_used: null, duration: scene.seconds, words: distributeWordTimings(scene.script, scene.seconds) };
}

export function buildSceneOverlayTimeline({ scene, totalScenes, storyboard = {}, styleProfile, words, totalDur, workDir, hasPip = false, showHeadline = true }) {
  const chunking = resolveCaptionChunking(resolveCaptionPreset(storyboard, styleProfile));
  const chunks = groupWordsIntoChunks(words, chunking.maxWords, chunking.maxChars);
  const events = [];
  const tasks = [];

  const basePng = join(workDir, `scene-${scene.n}-ov-base.png`);
  tasks.push({
    pngPath: basePng,
    html: buildCaptionOverlayHtml({ scene, totalScenes, storyboard, styleProfile, chunkWords: [], activeWordIndex: -1, hasPip, showHeadline }),
  });

  let cursor = 0;
  let frameIdx = 0;
  for (const chunk of chunks) {
    for (let wi = 0; wi < chunk.length; wi++) {
      const w = chunk[wi];
      const nextWord = chunk[wi + 1];
      const wStart = Math.max(cursor, Number(w.start) || cursor);
      const rawEnd = nextWord ? Math.max(wStart + 0.05, Number(nextWord.start) || w.end) : Math.max(wStart + 0.08, Number(w.end) || wStart + 0.2);
      const wEnd = Math.min(totalDur, rawEnd);

      if (wStart - cursor > 0.04) {
        events.push({ pngPath: basePng, duration: Number((wStart - cursor).toFixed(3)) });
        cursor = wStart;
      }
      const dur = Math.max(0.04, wEnd - cursor);
      const pngPath = join(workDir, `scene-${scene.n}-ov-${frameIdx++}.png`);
      tasks.push({
        pngPath,
        html: buildCaptionOverlayHtml({ scene, totalScenes, storyboard, styleProfile, chunkWords: chunk, activeWordIndex: wi, hasPip, showHeadline }),
      });
      events.push({ pngPath, duration: Number(dur.toFixed(3)) });
      cursor += dur;
    }
  }

  if (totalDur - cursor > 0.02 || events.length === 0) {
    events.push({ pngPath: basePng, duration: Number(Math.max(0.05, totalDur - cursor).toFixed(3)) });
  }

  const concatPath = join(workDir, `scene-${scene.n}-captions.txt`);
  const lines = [];
  for (const ev of events) {
    const safePath = ev.pngPath.replace(/'/g, "'\\''");
    lines.push(`file '${safePath}'`);
    lines.push(`duration ${ev.duration.toFixed(3)}`);
  }
  lines.push(`file '${events[events.length - 1].pngPath.replace(/'/g, "'\\''")}'`);
  writeFileSync(concatPath, lines.join('\n') + '\n', 'utf8');

  return { concatPath, tasks };
}
