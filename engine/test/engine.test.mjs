import test from 'node:test';
import assert from 'node:assert/strict';
import './render-scene-modular.test.mjs';
import './review-modular.test.mjs';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { writeCapabilities } from '../bin/capabilities.mjs';
import { validateStoryboardContract, resolveStyleProfile } from '../bin/contract-check.mjs';
import {
  ASPECT_DIMENSIONS,
  CAPTION_PRESETS,
  HOOK_PUNCH_IN,
  buildCaptionOverlayHtml,
  buildCoverHtml,
  buildSceneHtml,
  buildSilenceTrimFilter,
  buildSplitFilterComplex,
  buildTransitionFilterComplex,
  groupWordsIntoChunks,
  kenBurnsExpr,
  parseSilenceDetect,
  parseWordTimingsFromAlignment,
  planSilenceTrim,
  renderStoryboard,
  resolveAspectDimensions,
  resolveCaptionChunking,
  resolveCaptionPosition,
  resolveCaptionPreset,
  resolveFootageTrim,
  resolveHighlightColor,
  resolvePipGeometry,
  resolveTransition,
  resolveTrimSilence,
} from '../bin/render-scene.mjs';
import { buildShortAudioPlan, generateCinematicAudio } from '../bin/cinematic-audio.mjs';
import { assembleAvatarAroll, planAvatarSegments, resolveLipsyncFrameSize } from '../bin/avatar.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, '..', '..');

function probeVideo(path) {
  const res = spawnSync('ffprobe', [
    '-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=width,height',
    '-show_entries', 'format=duration',
    '-of', 'json', path,
  ], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  const parsed = JSON.parse(res.stdout);
  return {
    width: parsed.streams[0].width,
    height: parsed.streams[0].height,
    duration: Number(parsed.format.duration),
  };
}

test('engine doctor writes capabilities.json with expected tool & mode keys', () => {
  const out = join(tmpdir(), `caps-${Date.now()}.json`);
  try {
    const { caps } = writeCapabilities(out);
    assert.equal(existsSync(out), true);
    assert.equal(caps.tools.node.available, true);
    assert.equal(typeof caps.modes.faceless, 'boolean');
    assert.equal(typeof caps.modes.footage_effects, 'boolean');
    assert.equal(typeof caps.modes.voice_kokoro, 'boolean');
  } finally {
    rmSync(out, { force: true });
  }
});

test('validateStoryboardContract accepts valid Saskatoon & AISA storyboards', () => {
  const sask = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-saskatoon-faceless.json'), 'utf8'));
  const aisa = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-aisa-footage.json'), 'utf8'));
  assert.deepEqual(validateStoryboardContract(sask), []);
  assert.deepEqual(validateStoryboardContract(aisa), []);
});

test('validateStoryboardContract rejects banned phrases and missing cover', () => {
  const banned = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/invalid-banned-caption.json'), 'utf8'));
  const noCover = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/invalid-missing-cover.json'), 'utf8'));
  const bannedErrs = validateStoryboardContract(banned);
  assert.ok(bannedErrs.some((e) => e.includes('shared for fun')));
  assert.ok(bannedErrs.some((e) => e.includes('ai-written lines')));
  assert.ok(bannedErrs.some((e) => e.includes('claude opus 5.5')));

  const noCoverErrs = validateStoryboardContract(noCover);
  assert.ok(noCoverErrs.length > 0);
});

test('resolveStyleProfile resolves preset:realtor-trust and preset:autoglass-bold', () => {
  const re = resolveStyleProfile('preset:realtor-trust');
  assert.equal(re.style_id, 'preset:realtor-trust');
  const ag = resolveStyleProfile('preset:autoglass-bold');
  assert.equal(ag.style_id, 'preset:autoglass-bold');
});

test('resolveStyleProfile resolves all 14 GitHub themes and buildCoverHtml renders theme-specific cards', () => {
  const sask = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-saskatoon-faceless.json'), 'utf8'));
  for (const id of ['theme:gta6', 'theme:editorial', 'theme:comic', 'theme:glass', 'theme:lines-of-light']) {
    const sp = resolveStyleProfile(id);
    assert.equal(sp.style_id, id);
    const html = buildCoverHtml({ storyboard: sask, styleProfile: sp });
    assert.ok(html.includes(sask.cover.title));
    if (id === 'theme:gta6') {
      assert.ok(html.includes('linear-gradient(180deg'));
    }
    if (id === 'theme:comic') {
      assert.ok(html.includes('12px 12px 0'));
    }
  }
});

test('buildCoverHtml and buildSceneHtml pick high-contrast colors on server-style realtor-trust preset', () => {
  const sask = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-saskatoon-faceless.json'), 'utf8'));
  const serverStyle = {
    style_id: 'preset:realtor-trust',
    theme: 'modern',
    colors: { accent: '#1D4ED8', accent2: '#D97706', accent3: '#1E293B', ink: '#FFFFFF', paper: '#0F172A' },
    fonts: { display: 'Barlow Condensed', text: 'Manrope' },
    captions: { style: 'word_highlight', font: 'Manrope', weight: 800, color: '#FFFFFF', highlight_color: '#FBBF24', background_box: true },
    grade: { contrast: 1.08, saturation: 1.05 },
    logo_asset_id: null,
    safe_zones: { top_px: 140, bottom_px: 260, left_px: 60, right_px: 60, cover_center_4x5: true },
    cover_style: { frame_style: 'hook_card', title_position: 'center', badge_style: 'clean_bar' },
  };
  const coverHtml = buildCoverHtml({ storyboard: sask, styleProfile: serverStyle });
  assert.ok(coverHtml.includes('color: #FFFFFF;'));
  assert.ok(!coverHtml.includes('rgba(255, 255, 255, 0.72)'));

  const sceneHtml = buildSceneHtml({ scene: sask.scenes[0], totalScenes: sask.scenes.length, storyboard: sask, styleProfile: serverStyle });
  assert.ok(sceneHtml.includes('color: #FFFFFF;'));
  assert.ok(sceneHtml.includes('background: rgba(15, 23, 42, 0.85);'));
});

test('renderStoryboard calls ElevenLabs TTS endpoint when voice.provider is elevenlabs', async () => {
  const outDir = join(tmpdir(), `el-test-${Date.now()}`);
  const sampleMp3 = join(outDir, 'sample.mp3');
  mkdirSync(outDir, { recursive: true });
  const gen = spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-t', '1', '-q:a', '9', sampleMp3], { encoding: 'utf8' });
  assert.equal(gen.status, 0);
  const mp3Bytes = readFileSync(sampleMp3);

  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push({ method: req.method, url: req.url, apiKey: req.headers['xi-api-key'] });
    res.writeHead(200, { 'content-type': 'audio/mpeg' });
    res.end(mp3Bytes);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));

  const prevBase = process.env.ELEVENLABS_API_BASE;
  const prevKey = process.env.ELEVENLABS_API_KEY;
  try {
    process.env.ELEVENLABS_API_BASE = `http://127.0.0.1:${server.address().port}/v1`;
    process.env.ELEVENLABS_API_KEY = 'xi-mock-test-key-12345';

    const baseSb = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-saskatoon-faceless.json'), 'utf8'));
    const sb = {
      ...baseSb,
      scenes: [baseSb.scenes[0]],
      target_seconds: 6,
      voice: { provider: 'elevenlabs', voice_id: 'voice_clone_abc', draft: false },
    };
    const styleProfile = resolveStyleProfile('preset:realtor-trust');
    const manifest = await renderStoryboard({ storyboard: sb, styleProfile, outDir: join(outDir, 'render') });

    assert.equal(manifest.voice_provider, 'elevenlabs');
    assert.equal(manifest.voice_backend, 'elevenlabs');
    assert.equal(requests.length, 1);
    assert.equal(requests[0].method, 'POST');
    assert.ok(requests[0].url.startsWith('/v1/text-to-speech/voice_clone_abc'));
    assert.equal(requests[0].apiKey, 'xi-mock-test-key-12345');
  } finally {
    if (prevBase === undefined) delete process.env.ELEVENLABS_API_BASE;
    else process.env.ELEVENLABS_API_BASE = prevBase;
    if (prevKey === undefined) delete process.env.ELEVENLABS_API_KEY;
    else process.env.ELEVENLABS_API_KEY = prevKey;
    server.close();
    rmSync(outDir, { recursive: true, force: true });
  }
});

test('parseWordTimingsFromAlignment and groupWordsIntoChunks produce <=3-word pop chunks', () => {
  const alignment = {
    characters: ['H', 'i', ' ', 'S', 'a', 's', 'k', 'a', 't', 'o', 'o', 'n', '!', ' ', 'B', 'u', 'y', ' ', 'n', 'o', 'w'],
    character_start_times_seconds: [0.0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2.0],
    character_end_times_seconds:   [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2.0, 2.1],
  };
  const words = parseWordTimingsFromAlignment(alignment);
  assert.equal(words.length, 4);
  assert.deepEqual(words.map((w) => w.text), ['Hi', 'Saskatoon!', 'Buy', 'now']);
  const chunks = groupWordsIntoChunks(words, 3, 22);
  assert.equal(chunks.length, 2);
  assert.deepEqual(chunks[0].map((w) => w.text), ['Hi', 'Saskatoon!']);
  assert.deepEqual(chunks[1].map((w) => w.text), ['Buy', 'now']);
});

test('renderStoryboard renders B-roll Ken Burns + ElevenLabs with-timestamps animated captions', async () => {
  const outDir = join(tmpdir(), `broll-test-${Date.now()}`);
  const sampleMp3 = join(outDir, 'sample.mp3');
  const bgJpg = join(outDir, 'bg.jpg');
  mkdirSync(outDir, { recursive: true });
  const genAudio = spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-t', '1.8', '-q:a', '9', sampleMp3], { encoding: 'utf8' });
  assert.equal(genAudio.status, 0);
  const genImg = spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=purple:s=540x960', '-frames:v', '1', bgJpg], { encoding: 'utf8' });
  assert.equal(genImg.status, 0);
  const mp3Base64 = readFileSync(sampleMp3).toString('base64');

  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      audio_base64: mp3Base64,
      alignment: {
        characters: ['H', 'e', 'l', 'l', 'o', ' ', 'Y', 'X', 'E'],
        character_start_times_seconds: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9],
        character_end_times_seconds:   [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.1],
      },
    }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));

  const prevBase = process.env.ELEVENLABS_API_BASE;
  const prevKey = process.env.ELEVENLABS_API_KEY;
  try {
    process.env.ELEVENLABS_API_BASE = `http://127.0.0.1:${server.address().port}/v1`;
    process.env.ELEVENLABS_API_KEY = 'xi-mock-test-key-12345';

    const baseSb = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-saskatoon-faceless.json'), 'utf8'));
    const sb = {
      ...baseSb,
      cover: { ...baseSb.cover, background_image: bgJpg },
      scenes: [{ ...baseSb.scenes[0], script: 'Hello YXE', background_image: bgJpg, seconds: 2 }],
      target_seconds: 2,
      voice: { provider: 'elevenlabs', voice_id: 'voice_clone_abc', draft: false },
    };
    const styleProfile = resolveStyleProfile('preset:comic-pop');
    const manifest = await renderStoryboard({ storyboard: sb, styleProfile, outDir: join(outDir, 'render') });

    assert.equal(manifest.frame0_clean, true);
    assert.equal(manifest.voice_backend, 'elevenlabs');
    assert.equal(existsSync(manifest.video_path), true);
    assert.equal(existsSync(manifest.cover_path), true);
    assert.equal(existsSync(manifest.contact_sheet_path), true);
    assert.ok(manifest.bytes > 10_000);
  } finally {
    if (prevBase === undefined) delete process.env.ELEVENLABS_API_BASE;
    else process.env.ELEVENLABS_API_BASE = prevBase;
    if (prevKey === undefined) delete process.env.ELEVENLABS_API_KEY;
    else process.env.ELEVENLABS_API_KEY = prevKey;
    server.close();
    rmSync(outDir, { recursive: true, force: true });
  }
});

test('renderStoryboard renders real video_clip + ducked music_path with animated captions', async () => {
  const outDir = join(tmpdir(), `clip-test-${Date.now()}`);
  const sampleClip = join(outDir, 'clip.mp4');
  const sampleMusic = join(outDir, 'music.mp3');
  mkdirSync(outDir, { recursive: true });
  const genClip = spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=teal:s=540x960:r=30', '-t', '1.5', '-pix_fmt', 'yuv420p', sampleClip], { encoding: 'utf8' });
  assert.equal(genClip.status, 0);
  const genMusic = spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-t', '2.0', '-q:a', '9', sampleMusic], { encoding: 'utf8' });
  assert.equal(genMusic.status, 0);

  try {
    const baseSb = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-saskatoon-faceless.json'), 'utf8'));
    const sb = {
      ...baseSb,
      music_path: sampleMusic,
      music_volume: 0.1,
      scenes: [{ ...baseSb.scenes[0], script: 'Real Saskatoon tour', video_clip: sampleClip, seconds: 2 }],
      target_seconds: 2,
      voice: { provider: 'kokoro', voice_id: 'af_heart', draft: true },
    };
    const styleProfile = resolveStyleProfile('preset:comic-pop');
    const manifest = await renderStoryboard({ storyboard: sb, styleProfile, outDir: join(outDir, 'render') });

    assert.equal(manifest.frame0_clean, true);
    assert.equal(existsSync(manifest.video_path), true);
    assert.ok(manifest.bytes > 10_000);
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
});

test('renderStoryboard renders circular pip_video bubble over background_image', async () => {
  const outDir = join(tmpdir(), `pip-test-${Date.now()}`);
  const bgJpg = join(outDir, 'bg.jpg');
  const pipClip = join(outDir, 'pip.mp4');
  mkdirSync(outDir, { recursive: true });
  const genImg = spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=navy:s=540x960', '-frames:v', '1', bgJpg], { encoding: 'utf8' });
  assert.equal(genImg.status, 0);
  const genPip = spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=orange:s=320x320:r=30', '-t', '1.5', '-pix_fmt', 'yuv420p', pipClip], { encoding: 'utf8' });
  assert.equal(genPip.status, 0);

  try {
    const baseSb = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-saskatoon-faceless.json'), 'utf8'));
    const sb = {
      ...baseSb,
      scenes: [{ ...baseSb.scenes[0], script: 'Me in a bubble', background_image: bgJpg, pip_video: pipClip, seconds: 2 }],
      target_seconds: 2,
      voice: { provider: 'kokoro', voice_id: 'af_heart', draft: true },
    };
    const styleProfile = resolveStyleProfile('preset:comic-pop');
    const manifest = await renderStoryboard({ storyboard: sb, styleProfile, outDir: join(outDir, 'render') });

    assert.equal(manifest.frame0_clean, true);
    assert.equal(existsSync(manifest.video_path), true);
    assert.ok(manifest.bytes > 10_000);
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
});

test('renderStoryboard fails fast with KEY_MISSING when pip_lipsync is true and FAL_KEY is unset', async () => {
  const outDir = join(tmpdir(), `pip-lipsync-missing-key-${Date.now()}`);
  const prevFalKey = process.env.FAL_KEY;
  delete process.env.FAL_KEY;
  try {
    const baseSb = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-saskatoon-faceless.json'), 'utf8'));
    const sb = {
      ...baseSb,
      pip_lipsync: true,
      scenes: [{ ...baseSb.scenes[0], script: 'Hello', seconds: 2 }],
      target_seconds: 2,
      voice: { provider: 'kokoro', voice_id: 'af_heart', draft: true },
    };
    const styleProfile = resolveStyleProfile('preset:comic-pop');
    await assert.rejects(
      () => renderStoryboard({ storyboard: sb, styleProfile, outDir }),
      /KEY_MISSING: FAL_KEY is required when pip_lipsync is enabled/,
    );
  } finally {
    if (prevFalKey === undefined) delete process.env.FAL_KEY;
    else process.env.FAL_KEY = prevFalKey;
    rmSync(outDir, { recursive: true, force: true });
  }
});

test('renderStoryboard runs batched fal.ai LatentSync lip-sync for pip_video when pip_lipsync is true', async () => {
  const outDir = join(tmpdir(), `pip-lipsync-mock-${Date.now()}`);
  const bgJpg = join(outDir, 'bg.jpg');
  const pipClip = join(outDir, 'pip.mp4');
  const syncedClip = join(outDir, 'synced.mp4');
  mkdirSync(outDir, { recursive: true });
  assert.equal(spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=navy:s=540x960', '-frames:v', '1', bgJpg], { encoding: 'utf8' }).status, 0);
  assert.equal(spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=orange:s=320x320:r=25', '-t', '1.5', '-pix_fmt', 'yuv420p', pipClip], { encoding: 'utf8' }).status, 0);
  assert.equal(spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=green:s=512x512:r=25', '-t', '4.5', '-pix_fmt', 'yuv420p', syncedClip], { encoding: 'utf8' }).status, 0);
  const syncedBytes = readFileSync(syncedClip);

  let uploadCount = 0;
  let queueSubmitCount = 0;

  const server = http.createServer((req, res) => {
    const url = req.url || '';
    if (req.method === 'POST' && url.startsWith('/storage/upload/initiate')) {
      uploadCount += 1;
      const base = `http://127.0.0.1:${server.address().port}`;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        upload_url: `${base}/upload/${uploadCount}`,
        file_url: `${base}/cdn/${uploadCount}`,
      }));
      return;
    }
    if (req.method === 'PUT' && url.startsWith('/upload/')) {
      req.resume();
      req.on('end', () => {
        res.writeHead(200);
        res.end('ok');
      });
      return;
    }
    if (req.method === 'POST' && url === '/fal-ai/latentsync') {
      queueSubmitCount += 1;
      const base = `http://127.0.0.1:${server.address().port}`;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        request_id: 'req_test_123',
        status_url: `${base}/fal-ai/latentsync/requests/req_test_123/status`,
        response_url: `${base}/fal-ai/latentsync/requests/req_test_123`,
      }));
      return;
    }
    if (req.method === 'GET' && url === '/fal-ai/latentsync/requests/req_test_123/status') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ status: 'COMPLETED' }));
      return;
    }
    if (req.method === 'GET' && url === '/fal-ai/latentsync/requests/req_test_123') {
      const base = `http://127.0.0.1:${server.address().port}`;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ video: { url: `${base}/result.mp4` } }));
      return;
    }
    if (req.method === 'GET' && url === '/result.mp4') {
      res.writeHead(200, { 'content-type': 'video/mp4' });
      res.end(syncedBytes);
      return;
    }
    res.writeHead(404);
    res.end('not found');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));

  const prevKey = process.env.FAL_KEY;
  const prevStorage = process.env.FAL_STORAGE_BASE;
  const prevQueue = process.env.FAL_QUEUE_BASE;
  try {
    const port = server.address().port;
    process.env.FAL_KEY = 'fal-test-key-123';
    process.env.FAL_STORAGE_BASE = `http://127.0.0.1:${port}/storage/upload/initiate`;
    process.env.FAL_QUEUE_BASE = `http://127.0.0.1:${port}`;

    const baseSb = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-saskatoon-faceless.json'), 'utf8'));
    const sb = {
      ...baseSb,
      pip_lipsync: true,
      scenes: [
        { ...baseSb.scenes[0], n: 1, script: 'Scene one', background_image: bgJpg, pip_video: pipClip, seconds: 2 },
        { ...baseSb.scenes[0], n: 2, script: 'Scene two', background_image: bgJpg, pip_video: pipClip, seconds: 2 },
      ],
      target_seconds: 4,
      voice: { provider: 'kokoro', voice_id: 'af_heart', draft: true },
    };
    const styleProfile = resolveStyleProfile('preset:comic-pop');
    const manifest = await renderStoryboard({ storyboard: sb, styleProfile, outDir: join(outDir, 'render') });

    assert.equal(uploadCount, 2);
    assert.equal(queueSubmitCount, 1);
    assert.equal(manifest.pip_lipsync.enabled, true);
    assert.equal(manifest.pip_lipsync.provider, 'fal-latentsync');
    assert.equal(manifest.frame0_clean, true);
    assert.equal(existsSync(manifest.video_path), true);
    assert.ok(manifest.bytes > 10_000);
  } finally {
    if (prevKey === undefined) delete process.env.FAL_KEY;
    else process.env.FAL_KEY = prevKey;
    if (prevStorage === undefined) delete process.env.FAL_STORAGE_BASE;
    else process.env.FAL_STORAGE_BASE = prevStorage;
    if (prevQueue === undefined) delete process.env.FAL_QUEUE_BASE;
    else process.env.FAL_QUEUE_BASE = prevQueue;
    server.close();
    rmSync(outDir, { recursive: true, force: true });
  }
});

test('preset:eda-cosmos renders cinematic HUD without SCENE N / M pill', () => {
  const sp = resolveStyleProfile('preset:eda-cosmos');
  assert.equal(sp.style_id, 'preset:eda-cosmos');
  const sb = {
    hud_mode: 'cinematic',
    watermark: '@EarthDoesntApply',
    cover: { title: 'What if we nuked Mars?' },
  };
  const scene = {
    n: 1,
    script: 'Mars holds barely fifteen millibars of CO2.',
    on_screen_text: '15 MBAR LIMIT',
    visual: 'nasa_proof_still',
    source_badge: 'NASA / JPL · REAL PHOTO',
    hud_metric: { label: 'SURFACE PRESSURE', value: '15 mbar', status: 'UNBREATHABLE' },
    motion_card: {
      type: 'checklist',
      title: 'HELMET CHECKLIST',
      items: [
        { label: 'Gas supply', value: '15 mbar', checked: false },
        { label: 'Oxygen', value: '0%', checked: false },
      ],
    },
  };
  const overlayHtml = buildCaptionOverlayHtml({
    scene,
    totalScenes: 3,
    storyboard: sb,
    styleProfile: sp,
    chunkWords: [{ text: 'MARS' }, { text: 'HOLDS' }],
    activeWordIndex: 0,
  });
  assert.equal(overlayHtml.includes('SCENE 1 / 3'), false);
  assert.ok(overlayHtml.includes('NASA / JPL · REAL PHOTO'));
  assert.ok(overlayHtml.includes('SURFACE PRESSURE'));
  assert.ok(overlayHtml.includes('HELMET CHECKLIST'));
  assert.ok(overlayHtml.includes('@EarthDoesntApply'));
});

test('EDA 3-scene Short smoke render (Flow video_clip + NASA proof + Herk motion_card + Audio V3)', async () => {
  const outDir = join(tmpdir(), `eda-smoke-${Date.now()}`);
  mkdirSync(outDir, { recursive: true });
  const flowClip = join(outDir, 'flow-hero.mp4');
  const nasaJpg = join(outDir, 'nasa-proof.jpg');
  const musicMp3 = join(outDir, 'music.mp3');
  const voiceMp3 = join(outDir, 'voice.mp3');

  assert.equal(spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=0x0b1a2e:s=720x1280:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', flowClip]).status, 0);
  assert.equal(spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=0x552211:s=1080x1920:d=1', '-frames:v', '1', nasaJpg]).status, 0);
  assert.equal(spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=4', '-q:a', '9', musicMp3]).status, 0);
  assert.equal(spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1.2', '-q:a', '9', voiceMp3]).status, 0);

  const voiceB64 = readFileSync(voiceMp3).toString('base64');
  const server = http.createServer((req, res) => {
    const chars = ['T', 'e', 's', 't', ' ', 'b', 'e', 'a', 't'];
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      audio_base64: voiceB64,
      alignment: {
        characters: chars,
        character_start_times_seconds: chars.map((_, i) => i * 0.1),
        character_end_times_seconds: chars.map((_, i) => (i + 1) * 0.1),
      },
    }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));

  const prevBase = process.env.ELEVENLABS_API_BASE;
  const prevKey = process.env.ELEVENLABS_API_KEY;
  try {
    process.env.ELEVENLABS_API_BASE = `http://127.0.0.1:${server.address().port}/v1`;
    process.env.ELEVENLABS_API_KEY = 'xi-eda-smoke-key';

    const baseSb = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-saskatoon-faceless.json'), 'utf8'));
    const sb = {
      ...baseSb,
      storyboard_id: 'sb_eda_mars_smoke',
      style_id: 'preset:eda-cosmos',
      hud_mode: 'cinematic',
      audio_master: 'audio_v3',
      watermark: '@EarthDoesntApply',
      music_path: musicMp3,
      voice: { provider: 'elevenlabs', voice_id: 'voice_eda_test', draft: false },
      cover: { title: 'What if we nuked Mars?', frame_style: 'hook_card', safe_zone: 'center_4x5_in_9x16', timestamp_ms: 500 },
      scenes: [
        {
          n: 1,
          script: 'Test beat one',
          on_screen_text: 'MARS POLES',
          visual: 'flow_hero',
          video_clip: flowClip,
          source_badge: 'PHYSICS SIMULATION',
          seconds: 1.5,
          note: null,
          status: 'ok',
        },
        {
          n: 2,
          script: 'Test beat two',
          on_screen_text: 'NASA PROOF',
          visual: 'nasa_proof_still',
          background_image: nasaJpg,
          source_badge: 'NASA / JPL · REAL PHOTO',
          hud_metric: { label: 'PRESSURE', value: '15 mbar', status: 'FAIL' },
          seconds: 1.5,
          note: null,
          status: 'ok',
        },
        {
          n: 3,
          script: 'Test beat three',
          on_screen_text: 'HELMET STAYS ON',
          visual: 'herk_hud_card',
          motion_card: {
            type: 'checklist',
            title: 'HELMET CHECKLIST',
            items: [{ label: 'Oxygen', value: '0%', checked: false }],
          },
          seconds: 1.5,
          note: null,
          status: 'ok',
        },
      ],
      target_seconds: 5,
    };

    const sp = resolveStyleProfile('preset:eda-cosmos');
    const manifest = await renderStoryboard({ storyboard: sb, styleProfile: sp, outDir: join(outDir, 'render') });
    assert.equal(manifest.frame0_clean, true);
    assert.equal(existsSync(manifest.video_path), true);
    assert.equal(existsSync(manifest.cover_path), true);
    assert.equal(existsSync(manifest.contact_sheet_path), true);
    assert.ok(manifest.cover_bytes <= 2 * 1024 * 1024);
    assert.equal(manifest.voice_backend, 'elevenlabs');
  } finally {
    if (prevBase === undefined) delete process.env.ELEVENLABS_API_BASE;
    else process.env.ELEVENLABS_API_BASE = prevBase;
    if (prevKey === undefined) delete process.env.ELEVENLABS_API_KEY;
    else process.env.ELEVENLABS_API_KEY = prevKey;
    server.close();
    rmSync(outDir, { recursive: true, force: true });
  }
});

test('validateStoryboardContract accepts v1.1 eleven_v3 + avatar storyboards and rejects invalid v1.1 fields', () => {
  const v3 = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-elevenlabs-v3.json'), 'utf8'));
  assert.deepEqual(validateStoryboardContract(v3), []);

  const avatarSb = {
    ...v3,
    mode: 'avatar',
    character: { name: 'Hasan', provider: 'heygen', heygen_avatar_id: 'av_123', likeness_confirmed: true },
  };
  assert.deepEqual(validateStoryboardContract(avatarSb), []);

  const badModel = { ...v3, voice: { ...v3.voice, model_id: 'unknown_model' } };
  assert.ok(validateStoryboardContract(badModel).some((e) => e.includes('voice.model_id')));

  const badHash = { ...v3, media_approved_hash: 'not-a-hash' };
  assert.ok(validateStoryboardContract(badHash).some((e) => e.includes('media_approved_hash')));

  const badTrim = {
    ...v3,
    scenes: [{ ...v3.scenes[0], media: { kind: 'footage', layout: 'split_top', footage_in_ms: 5000, footage_out_ms: 3000 } }],
  };
  assert.ok(validateStoryboardContract(badTrim).some((e) => e.includes('footage trim')));
});

test('renderStoryboard falls back from eleven_v3 to eleven_multilingual_v2 on 422 and reports honest voice_model_used', async () => {
  const outDir = join(tmpdir(), `el-v3-fb-${Date.now()}`);
  const sampleMp3 = join(outDir, 'sample.mp3');
  mkdirSync(outDir, { recursive: true });
  const gen = spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-t', '1', '-q:a', '9', sampleMp3], { encoding: 'utf8' });
  assert.equal(gen.status, 0);
  const mp3B64 = readFileSync(sampleMp3).toString('base64');

  const seenModels = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    seenModels.push(body.model_id);
    if (body.model_id === 'eleven_v3') {
      res.writeHead(422, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ detail: 'eleven_v3 unavailable for voice' }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      audio_base64: mp3B64,
      alignment: {
        characters: ['H', 'i'],
        character_start_times_seconds: [0.0, 0.1],
        character_end_times_seconds: [0.1, 0.2],
      },
    }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));

  const prevBase = process.env.ELEVENLABS_API_BASE;
  const prevKey = process.env.ELEVENLABS_API_KEY;
  try {
    process.env.ELEVENLABS_API_BASE = `http://127.0.0.1:${server.address().port}/v1`;
    process.env.ELEVENLABS_API_KEY = 'xi-test-v3-fallback-key';
    const base = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-saskatoon-faceless.json'), 'utf8'));
    const sb = {
      ...base,
      voice: { provider: 'elevenlabs', voice_id: 'v_clone', draft: false, model_id: 'eleven_v3', settings: { speed: 1.05 } },
      scenes: [{ ...base.scenes[0], script: 'Hi', seconds: 1.5 }],
      target_seconds: 5,
    };
    const sp = resolveStyleProfile('preset:realtor-trust');
    const manifest = await renderStoryboard({ storyboard: sb, styleProfile: sp, outDir: join(outDir, 'render') });
    assert.deepEqual(seenModels, ['eleven_v3', 'eleven_multilingual_v2']);
    assert.equal(manifest.voice_backend, 'elevenlabs');
    assert.equal(manifest.voice_model_used, 'eleven_multilingual_v2');
  } finally {
    if (prevBase === undefined) delete process.env.ELEVENLABS_API_BASE;
    else process.env.ELEVENLABS_API_BASE = prevBase;
    if (prevKey === undefined) delete process.env.ELEVENLABS_API_KEY;
    else process.env.ELEVENLABS_API_KEY = prevKey;
    server.close();
    rmSync(outDir, { recursive: true, force: true });
  }
});

test('buildSplitFilterComplex, resolveFootageTrim, and split_top render produce a valid 1080x1920 MP4', async () => {
  assert.deepEqual(resolveFootageTrim({ media: { footage_in_ms: 1500, footage_out_ms: 4500 } }), {
    startS: 1.5,
    clipDurS: 3,
  });
  const topGraph = buildSplitFilterComplex({ layout: 'split_top', hasPip: false });
  assert.ok(topGraph.includes('[p][s]vstack=inputs=2'));
  const bottomGraph = buildSplitFilterComplex({ layout: 'split_bottom', hasPip: false });
  assert.ok(bottomGraph.includes('[s][p]vstack=inputs=2'));

  const outDir = join(tmpdir(), `split-test-${Date.now()}`);
  mkdirSync(outDir, { recursive: true });
  try {
    const clipPath = join(outDir, 'clip.mp4');
    const gen = spawnSync('ffmpeg', [
      '-y', '-f', 'lavfi', '-i', 'color=c=0x1D4ED8:s=720x720:d=3',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', clipPath,
    ], { encoding: 'utf8' });
    assert.equal(gen.status, 0);

    const base = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-saskatoon-faceless.json'), 'utf8'));
    const sb = {
      ...base,
      mode: 'footage',
      scenes: [{
        ...base.scenes[0],
        script: 'Split test',
        seconds: 1.5,
        video_clip: clipPath,
        media: { kind: 'footage', layout: 'split_top', footage_in_ms: 500, footage_out_ms: 2000 },
      }],
      target_seconds: 5,
    };
    const sp = resolveStyleProfile('preset:clean-modern');
    const manifest = await renderStoryboard({ storyboard: sb, styleProfile: sp, outDir: join(outDir, 'render') });
    assert.equal(manifest.frame0_clean, true);
    assert.equal(existsSync(manifest.video_path), true);
    assert.ok(['kokoro', 'macos_say_draft', 'ffmpeg_silence_fallback'].includes(manifest.voice_backend));
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
});

test('cinematic-audio bridge builds valid short.json plan and passes audio_elevenlabs.py --dry-run with 0 spend', () => {
  const v3 = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-elevenlabs-v3.json'), 'utf8'));
  const planDoc = buildShortAudioPlan(v3, { includeVo: true });
  assert.equal(planDoc.audio_plan.model_id, 'eleven_v3');
  assert.equal(planDoc.audio_plan.sfx.length, 1);
  assert.equal(planDoc.audio_plan.music.length_ms, 30000);
  assert.equal(planDoc.approvals.script.ref, v3.hash);

  const outDir = join(tmpdir(), `cin-dry-${Date.now()}`);
  mkdirSync(outDir, { recursive: true });
  try {
    const res = generateCinematicAudio({ storyboard: v3, workDir: outDir, includeVo: true, dryRun: true });
    assert.equal(res.dryRun, true);
    assert.ok(res.stdout.includes('VO characters'));
    assert.ok(res.stdout.includes('SFX:'));
    assert.ok(res.stdout.includes('Music (30000 ms)'));
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
});

test('avatar helper plans segments and assembles both HeyGen and mocked fal LatentSync A-roll', async () => {
  const v3 = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-elevenlabs-v3.json'), 'utf8'));
  const outDir = join(tmpdir(), `av-test-${Date.now()}`);
  mkdirSync(outDir, { recursive: true });
  try {
    const fakeClip = join(outDir, 'avatar.mp4');
    const fakeWav = join(outDir, 's1.wav');
    spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=0x223344:s=360x640:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', fakeClip]);
    spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '2', fakeWav]);

    const heygenSb = {
      ...v3,
      mode: 'avatar',
      avatar_video_path: fakeClip,
      character: { name: 'Hasan', provider: 'heygen', heygen_avatar_id: 'av_twin', likeness_confirmed: true },
      scenes: [
        { ...v3.scenes[0], media: { kind: 'avatar', layout: 'full' } },
        { ...v3.scenes[1], media: { kind: 'still', layout: 'full' } },
      ],
    };
    const plan = planAvatarSegments(heygenSb);
    assert.equal(plan.enabled, true);
    assert.equal(plan.avatarScenes.length, 1);
    assert.equal(plan.brollScenes.length, 1);

    const hgRes = await assembleAvatarAroll({
      storyboard: heygenSb,
      preparedScenes: [{ scene: heygenSb.scenes[0], wavPath: fakeWav, dur: 2 }],
      workDir: join(outDir, 'hg'),
    });
    assert.equal(hgRes.assembled, true);
    assert.equal(hgRes.segments.get(1).provider, 'heygen');

    const prevFal = process.env.FAL_KEY;
    process.env.FAL_KEY = 'fal_mock_key_1234';
    try {
      const falSb = {
        ...heygenSb,
        character: { name: 'Hasan', provider: 'fal', ref_asset_ids: ['ast_selfie_1'], likeness_confirmed: true },
      };
      let lipsyncCalled = false;
      const falRes = await assembleAvatarAroll({
        storyboard: falSb,
        preparedScenes: [{ scene: falSb.scenes[0], wavPath: fakeWav, dur: 2 }],
        workDir: join(outDir, 'fal'),
        lipsyncFn: async ({ outPath }) => {
          lipsyncCalled = true;
          writeFileSync(outPath, readFileSync(fakeClip));
          return { outPath };
        },
      });
      assert.equal(lipsyncCalled, true);
      assert.equal(falRes.assembled, true);
      assert.equal(falRes.segments.get(1).provider, 'fal-latentsync');
    } finally {
      if (prevFal === undefined) delete process.env.FAL_KEY;
      else process.env.FAL_KEY = prevFal;
    }
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
});

test('resolveAspectDimensions drives cover/scene/overlay canvases, split halves, Ken Burns, and PiP geometry', () => {
  assert.deepEqual(resolveAspectDimensions('9:16'), { aspect: '9:16', width: 1080, height: 1920 });
  assert.deepEqual(resolveAspectDimensions('16:9'), { aspect: '16:9', width: 1920, height: 1080 });
  assert.deepEqual(resolveAspectDimensions('1:1'), { aspect: '1:1', width: 1080, height: 1080 });
  assert.deepEqual(resolveAspectDimensions('4:5'), { aspect: '4:5', width: 1080, height: 1350 });
  assert.deepEqual(resolveAspectDimensions({ aspect: 'bogus' }), { aspect: '9:16', width: 1080, height: 1920 });
  assert.deepEqual(Object.keys(ASPECT_DIMENSIONS).sort(), ['16:9', '1:1', '4:5', '9:16']);

  const base = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-saskatoon-faceless.json'), 'utf8'));
  const sp = resolveStyleProfile('preset:realtor-trust');

  const coverWide = buildCoverHtml({ storyboard: { ...base, aspect: '16:9' }, styleProfile: sp });
  assert.ok(coverWide.includes('width: 1920px;'));
  assert.ok(coverWide.includes('height: 1080px;'));
  // On 16:9 the 4:5 safe box is the full 1080 height, top-aligned at 0.
  assert.ok(coverWide.includes('top: 0px;'));
  assert.ok(coverWide.includes('height: 1080px;'));
  const coverTall = buildCoverHtml({ storyboard: base, styleProfile: sp });
  assert.ok(coverTall.includes('top: 285px;'));
  assert.ok(coverTall.includes('height: 1350px;'));

  const sceneSquare = buildSceneHtml({ scene: base.scenes[0], totalScenes: 3, storyboard: { ...base, aspect: '1:1' }, styleProfile: sp });
  assert.ok(sceneSquare.includes('width: 1080px;\n    height: 1080px;'));
  const overlay45 = buildCaptionOverlayHtml({
    scene: base.scenes[0], totalScenes: 3, storyboard: { ...base, aspect: '4:5' }, styleProfile: sp,
    chunkWords: [{ text: 'HI' }], activeWordIndex: 0, hasPip: true,
  });
  assert.ok(overlay45.includes('width: 1080px;\n    height: 1350px;'));
  assert.ok(overlay45.includes(`top: ${resolvePipGeometry(ASPECT_DIMENSIONS['4:5']).top}px;`));
  assert.equal(resolvePipGeometry(ASPECT_DIMENSIONS['16:9']).top, 242);
  assert.equal(resolvePipGeometry(ASPECT_DIMENSIONS['9:16']).top, 430);

  const split45 = buildSplitFilterComplex({ layout: 'split_top', dims: ASPECT_DIMENSIONS['4:5'] });
  assert.ok(split45.includes('scale=1080:676:force_original_aspect_ratio=increase,crop=1080:676'));
  assert.ok(split45.includes('scale=1080:674:force_original_aspect_ratio=increase,crop=1080:674'));
  const splitWide = buildSplitFilterComplex({ layout: 'split_bottom', dims: ASPECT_DIMENSIONS['16:9'], hasPip: true });
  assert.ok(splitWide.includes('scale=1920:540'));
  assert.ok(splitWide.includes('overlay=W-w-44:242:shortest=1'));
  const legacy = buildSplitFilterComplex({ layout: 'split_top' });
  assert.ok(legacy.includes('scale=1080:960'));

  assert.ok(kenBurnsExpr(1, 60, ASPECT_DIMENSIONS['16:9']).includes('s=1920x1080'));
  assert.ok(kenBurnsExpr(2, 60).includes('s=1080x1920'));

  assert.deepEqual(resolveLipsyncFrameSize(ASPECT_DIMENSIONS['9:16']), { width: 720, height: 1280 });
  assert.deepEqual(resolveLipsyncFrameSize(ASPECT_DIMENSIONS['16:9']), { width: 1280, height: 720 });
  assert.deepEqual(resolveLipsyncFrameSize(ASPECT_DIMENSIONS['1:1']), { width: 720, height: 720 });
  assert.deepEqual(resolveLipsyncFrameSize(ASPECT_DIMENSIONS['4:5']), { width: 720, height: 900 });
});

test('renderStoryboard outputs 16:9, 1:1 and 4:5 MP4s at the contract dimensions with faceless word-pop captions', async () => {
  const base = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-saskatoon-faceless.json'), 'utf8'));
  const sp = resolveStyleProfile('preset:minimal-light');
  const cases = [
    { aspect: '16:9', platform: 'youtube_short', extra: {} },
    { aspect: '1:1', platform: 'instagram_reel', extra: { captionPosition: 'center', highlightColor: '#12AB34' } },
    { aspect: '4:5', platform: 'facebook_reel', extra: { captionPosition: 'top' } },
  ];
  for (const c of cases) {
    const outDir = join(tmpdir(), `aspect-${c.aspect.replace(':', 'x')}-${Date.now()}`);
    mkdirSync(outDir, { recursive: true });
    try {
      const sb = {
        ...base,
        ...c.extra,
        aspect: c.aspect,
        platform: c.platform,
        scenes: [{ ...base.scenes[0], script: 'Aspect check scene one', seconds: 1.5 }],
        target_seconds: 5,
        voice: { provider: 'kokoro', voice_id: 'af_heart', draft: true },
      };
      const manifest = await renderStoryboard({ storyboard: sb, styleProfile: sp, outDir });
      const expected = ASPECT_DIMENSIONS[c.aspect];
      assert.equal(manifest.aspect, c.aspect);
      assert.equal(manifest.width, expected.width);
      assert.equal(manifest.height, expected.height);
      const probed = probeVideo(manifest.video_path);
      assert.equal(probed.width, expected.width, `${c.aspect} width`);
      assert.equal(probed.height, expected.height, `${c.aspect} height`);
      const cover = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', manifest.cover_path], { encoding: 'utf8' });
      assert.equal(cover.stdout.trim(), `${expected.width},${expected.height}`);
      assert.equal(manifest.frame0_clean, true);
      // Faceless scenes now get the animated caption overlay frames instead of a static script card.
      assert.equal(existsSync(join(outDir, '_work', 'scene-1-ov-base.png')), true);
      assert.equal(existsSync(join(outDir, '_work', 'scene-1-ov-0.png')), true);
      assert.equal(manifest.captions.word_pop, true);
      assert.equal(manifest.captions.position, c.extra.captionPosition || 'bottom');
      if (c.extra.highlightColor) assert.equal(manifest.captions.highlight_color, c.extra.highlightColor);
      const backdropHtml = readFileSync(join(outDir, '_work', 'scene-1.html'), 'utf8');
      assert.equal(backdropHtml.includes('visual-tag'), false);
      assert.equal(backdropHtml.includes('class="caption-box"'), false);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  }
});

test('faceless backdrop card drops raw visual prompt text; caption overlay honors captionPosition and highlightColor', () => {
  const base = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-saskatoon-faceless.json'), 'utf8'));
  const sp = resolveStyleProfile('preset:comic-pop');
  const scene = { ...base.scenes[0], visual: 'raw_prompt_slug_should_not_show', on_screen_text: 'Big Headline' };

  const backdrop = buildSceneHtml({ scene, totalScenes: 2, storyboard: base, styleProfile: sp, variant: 'backdrop' });
  assert.equal(backdrop.includes('visual-tag'), false);
  assert.equal(backdrop.includes('raw prompt slug'), false);
  assert.equal(backdrop.includes('class="caption-box"'), false);
  assert.equal(backdrop.includes('SCENE 1 / 2'), false);
  assert.ok(backdrop.includes('Big Headline'));
  const card = buildSceneHtml({ scene, totalScenes: 2, storyboard: base, styleProfile: sp });
  assert.equal(card.includes('visual-tag'), false);
  assert.ok(card.includes('class="caption-box"'));
  assert.ok(card.includes('SCENE 1 / 2'));

  assert.equal(resolveCaptionPosition({}, sp), 'bottom');
  assert.equal(resolveCaptionPosition({ captionPosition: 'TOP' }, sp), 'top');
  assert.equal(resolveCaptionPosition({ caption_position: 'center' }, sp), 'center');
  assert.equal(resolveCaptionPosition({ captionPosition: 'sideways' }, sp), 'bottom');
  assert.deepEqual(resolveHighlightColor({ highlightColor: '#12AB34' }, sp), { color: '#12AB34', explicit: true });
  assert.deepEqual(resolveHighlightColor({ highlightColor: 'red' }, sp), { color: sp.captions.highlight_color, explicit: false });

  const words = [{ text: 'HELLO' }, { text: 'YXE' }];
  const top = buildCaptionOverlayHtml({ scene, totalScenes: 2, storyboard: { ...base, captionPosition: 'top' }, styleProfile: sp, chunkWords: words, activeWordIndex: 0 });
  assert.ok(top.includes('data-position="top"'));
  assert.ok(/\.caption-stage \{[^}]*top: \d+px;/.test(top));
  const center = buildCaptionOverlayHtml({ scene, totalScenes: 2, storyboard: { ...base, captionPosition: 'center' }, styleProfile: sp, chunkWords: words, activeWordIndex: 1 });
  assert.ok(center.includes('data-position="center"'));
  assert.ok(center.includes('translateY(-50%)'));
  const bottom = buildCaptionOverlayHtml({ scene, totalScenes: 2, storyboard: base, styleProfile: sp, chunkWords: words, activeWordIndex: 0 });
  assert.ok(bottom.includes('data-position="bottom"'));
  assert.ok(/\.caption-stage \{[^}]*bottom: \d+px;/.test(bottom));

  const highlighted = buildCaptionOverlayHtml({ scene, totalScenes: 2, storyboard: { ...base, highlightColor: '#12AB34' }, styleProfile: sp, chunkWords: words, activeWordIndex: 0 });
  assert.ok(/\.word\.active \{[^}]*color: #12AB34;/.test(highlighted));
  assert.ok(/\.word\.active \{[^}]*transform: scale\(1\.08\);/.test(highlighted));
  assert.ok(highlighted.includes('<span class="word active">HELLO</span>'));
  const noHeadline = buildCaptionOverlayHtml({ scene, totalScenes: 2, storyboard: base, styleProfile: sp, chunkWords: words, activeWordIndex: 0, showHeadline: false });
  assert.equal(noHeadline.includes('class="headline-pill"'), false);
  assert.ok(bottom.includes('class="headline-pill"'));
});

test('buildTransitionFilterComplex chains xfade + acrossfade and falls back safely for none/single-scene', () => {
  assert.deepEqual(resolveTransition({}), { kind: 'none', xfade: null, durationS: 0.35 });
  assert.deepEqual(resolveTransition({ transition: 'crossfade' }), { kind: 'crossfade', xfade: 'dissolve', durationS: 0.35 });
  assert.deepEqual(resolveTransition({ transition: 'zoom', transition_seconds: 0.5 }), { kind: 'zoom', xfade: 'zoomin', durationS: 0.5 });
  assert.equal(resolveTransition({ transition: 'wipe-sparkle' }).kind, 'none');
  assert.equal(resolveTransition({ transition: 'slide' }).xfade, 'slideleft');
  assert.equal(resolveTransition({ transition: 'fade' }).xfade, 'fade');

  const plan = buildTransitionFilterComplex({ transition: 'fade', segmentDurations: [2, 3, 2.5], transitionS: 0.35 });
  assert.equal(plan.xfade, 'fade');
  assert.equal(plan.transitionS, 0.35);
  assert.equal(plan.totalDurationS, 6.8);
  assert.ok(plan.filterComplex.includes('[0:v][1:v]xfade=transition=fade:duration=0.350:offset=1.650[vx1]'));
  assert.ok(plan.filterComplex.includes('[vx1][2:v]xfade=transition=fade:duration=0.350:offset=4.300[vout]'));
  assert.ok(plan.filterComplex.includes('[0:a][1:a]acrossfade=d=0.350:c1=tri:c2=tri[ax1]'));
  assert.ok(plan.filterComplex.includes('[ax1][2:a]acrossfade=d=0.350:c1=tri:c2=tri[aout]'));
  assert.equal(plan.videoLabel, '[vout]');
  assert.equal(plan.audioLabel, '[aout]');

  // Short scenes clamp the blend to 40% of the shortest segment.
  const clamped = buildTransitionFilterComplex({ transition: 'crossfade', segmentDurations: [0.5, 4], transitionS: 0.35 });
  assert.equal(clamped.transitionS, 0.2);
  assert.ok(clamped.filterComplex.includes('xfade=transition=dissolve'));

  assert.equal(buildTransitionFilterComplex({ transition: 'none', segmentDurations: [2, 3] }), null);
  assert.equal(buildTransitionFilterComplex({ transition: 'fade', segmentDurations: [4] }), null);
  assert.equal(buildTransitionFilterComplex({ transition: 'fade', segmentDurations: [0.2, 3] }), null);
  assert.equal(buildTransitionFilterComplex({ transition: 'unknown', segmentDurations: [2, 3] }), null);
});

test('renderStoryboard applies a crossfade xfade between two faceless scenes and shortens the join accordingly', async () => {
  const base = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-saskatoon-faceless.json'), 'utf8'));
  const sp = resolveStyleProfile('preset:clean-modern');
  const outDir = join(tmpdir(), `xfade-${Date.now()}`);
  mkdirSync(outDir, { recursive: true });
  try {
    const sb = {
      ...base,
      transition: 'crossfade',
      scenes: [
        { ...base.scenes[0], n: 1, script: 'First beat', seconds: 1.5 },
        { ...base.scenes[0], n: 2, script: 'Second beat', seconds: 1.5 },
      ],
      target_seconds: 5,
      voice: { provider: 'kokoro', voice_id: 'af_heart', draft: true },
    };
    const manifest = await renderStoryboard({ storyboard: sb, styleProfile: sp, outDir });
    assert.equal(manifest.transition.requested, 'crossfade');
    assert.equal(manifest.transition.applied, true);
    assert.equal(manifest.transition.xfade, 'dissolve');
    assert.ok(manifest.transition.duration_s > 0.1 && manifest.transition.duration_s <= 0.35);
    assert.equal(manifest.frame0_clean, true);
    const segs = [1, 2].map((n) => probeVideo(join(outDir, '_work', `scene-${n}.mp4`)).duration);
    const total = segs[0] + segs[1];
    const final = probeVideo(manifest.video_path).duration;
    assert.ok(final < total - manifest.transition.duration_s + 0.15, `xfade should overlap scenes: ${final} vs ${total}`);
    assert.ok(final > total - manifest.transition.duration_s - 0.4);

    // Single-scene storyboards fall back to a plain concat without erroring.
    const single = { ...sb, scenes: [sb.scenes[0]] };
    const singleOut = join(outDir, 'single');
    const m2 = await renderStoryboard({ storyboard: single, styleProfile: sp, outDir: singleOut });
    assert.equal(m2.transition.requested, 'crossfade');
    assert.equal(m2.transition.applied, false);
    assert.equal(existsSync(m2.video_path), true);
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
});

test('silence trim planner cuts lead/mid/tail dead air and remaps word timings', () => {
  const parsed = parseSilenceDetect([
    '[silencedetect @ 0x1] silence_start: 0',
    '[silencedetect @ 0x1] silence_end: 0.5 | silence_duration: 0.5',
    '[silencedetect @ 0x1] silence_start: 1.2',
    '[silencedetect @ 0x1] silence_end: 2.2 | silence_duration: 1.0',
    '[silencedetect @ 0x1] silence_start: 3.0',
  ].join('\n'));
  assert.deepEqual(parsed.silences, [{ start: 0, end: 0.5 }, { start: 1.2, end: 2.2 }]);
  assert.equal(parsed.openStart, 3.0);

  const plan = planSilenceTrim({
    silences: [...parsed.silences, { start: parsed.openStart, end: 4 }],
    durationS: 4,
  });
  assert.deepEqual(plan.removed, [{ start: 0, end: 0.38 }, { start: 1.32, end: 2.08 }, { start: 3.12, end: 4 }]);
  assert.deepEqual(plan.keep, [{ start: 0.38, end: 1.32 }, { start: 2.08, end: 3.12 }]);
  assert.equal(plan.removedS, 2.02);
  assert.equal(plan.trimmedDurationS, 1.98);
  assert.equal(plan.mapTime(0.5), 0.12);
  assert.equal(plan.mapTime(1.0), 0.62);
  assert.equal(plan.mapTime(1.5), 0.94); // inside a removed gap -> collapses to the cut point
  assert.equal(plan.mapTime(2.5), 1.36);
  assert.equal(plan.mapTime(4), 1.98);

  const shortGap = planSilenceTrim({ silences: [{ start: 1.0, end: 1.3 }], durationS: 3 });
  assert.deepEqual(shortGap.removed, []);
  const allSilent = planSilenceTrim({ silences: [{ start: 0, end: 3 }], durationS: 3 });
  assert.deepEqual(allSilent.removed, []);
  assert.equal(allSilent.mapTime(1.5), 1.5);

  assert.equal(buildSilenceTrimFilter(plan.keep), "aselect='between(t,0.380,1.320)+between(t,2.080,3.120)',asetpts=N/SR/TB,apad=pad_dur=0.15");

  assert.equal(resolveTrimSilence({ mode: 'footage', trimSilence: true }), true);
  assert.equal(resolveTrimSilence({ mode: 'footage', trim_silence: true }), true);
  assert.equal(resolveTrimSilence({ mode: 'faceless', trimSilence: true }), false);
  assert.equal(resolveTrimSilence({ mode: 'footage' }), false);
});

test('renderStoryboard trimSilence removes trailing dead air from footage voiceover and keeps captions in sync', async () => {
  const outDir = join(tmpdir(), `trim-silence-${Date.now()}`);
  mkdirSync(outDir, { recursive: true });
  const voiceMp3 = join(outDir, 'voice.mp3');
  const clipPath = join(outDir, 'clip.mp4');
  // 0.8 s of tone followed by 1.6 s of silence = 2.4 s of "voiceover".
  assert.equal(spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.8', '-af', 'apad=pad_dur=1.6', '-q:a', '4', voiceMp3], { encoding: 'utf8' }).status, 0);
  assert.equal(spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=0x225533:s=540x960:r=30', '-t', '3', '-pix_fmt', 'yuv420p', clipPath], { encoding: 'utf8' }).status, 0);
  const voiceB64 = readFileSync(voiceMp3).toString('base64');
  const chars = ['H', 'e', 'l', 'l', 'o', ' ', 'Y', 'X', 'E'];
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      audio_base64: voiceB64,
      alignment: {
        characters: chars,
        character_start_times_seconds: chars.map((_, i) => 0.05 + i * 0.08),
        character_end_times_seconds: chars.map((_, i) => 0.13 + i * 0.08),
      },
    }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const prevBase = process.env.ELEVENLABS_API_BASE;
  const prevKey = process.env.ELEVENLABS_API_KEY;
  try {
    process.env.ELEVENLABS_API_BASE = `http://127.0.0.1:${server.address().port}/v1`;
    process.env.ELEVENLABS_API_KEY = 'xi-trim-test-key';
    const base = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-saskatoon-faceless.json'), 'utf8'));
    const sb = {
      ...base,
      mode: 'footage',
      trimSilence: true,
      scenes: [{ ...base.scenes[0], script: 'Hello YXE', video_clip: clipPath, seconds: 2, media: { kind: 'footage', layout: 'full' } }],
      target_seconds: 5,
      voice: { provider: 'elevenlabs', voice_id: 'v_trim', draft: false },
    };
    const sp = resolveStyleProfile('preset:aisa-tech');
    const manifest = await renderStoryboard({ storyboard: sb, styleProfile: sp, outDir: join(outDir, 'render') });
    assert.equal(manifest.silence_trim.enabled, true);
    assert.equal(manifest.silence_trim.scenes_trimmed, 1);
    assert.ok(manifest.silence_trim.removed_s > 1.0, `removed ${manifest.silence_trim.removed_s}s`);
    assert.ok(manifest.duration_s < 1.8, `trimmed duration ${manifest.duration_s}s`);
    assert.ok(manifest.duration_s > 0.7);
    // Captions still render against the trimmed timeline.
    assert.equal(existsSync(join(outDir, 'render', '_work', 'scene-1-ov-0.png')), true);
    const concat = readFileSync(join(outDir, 'render', '_work', 'scene-1-captions.txt'), 'utf8');
    const total = [...concat.matchAll(/duration ([0-9.]+)/g)].reduce((s, m) => s + Number(m[1]), 0);
    assert.ok(total < 1.8, `caption timeline ${total}s should match trimmed audio`);
  } finally {
    if (prevBase === undefined) delete process.env.ELEVENLABS_API_BASE;
    else process.env.ELEVENLABS_API_BASE = prevBase;
    if (prevKey === undefined) delete process.env.ELEVENLABS_API_KEY;
    else process.env.ELEVENLABS_API_KEY = prevKey;
    server.close();
    rmSync(outDir, { recursive: true, force: true });
  }
});

test('renderStoryboard composites HeyGen avatar A-roll (full) and avatar PiP bubble over a B-roll still with ducked music', async () => {
  const outDir = join(tmpdir(), `avatar-render-${Date.now()}`);
  mkdirSync(outDir, { recursive: true });
  const avatarClip = join(outDir, 'heygen-master.mp4');
  const brollJpg = join(outDir, 'broll.jpg');
  const musicMp3 = join(outDir, 'music.mp3');
  assert.equal(spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=0x8844aa:s=360x640:r=25', '-t', '5', '-pix_fmt', 'yuv420p', avatarClip], { encoding: 'utf8' }).status, 0);
  assert.equal(spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=0x114422:s=540x960', '-frames:v', '1', brollJpg], { encoding: 'utf8' }).status, 0);
  assert.equal(spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=6', '-q:a', '9', musicMp3], { encoding: 'utf8' }).status, 0);
  try {
    const base = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-saskatoon-faceless.json'), 'utf8'));
    const sb = {
      ...base,
      mode: 'avatar',
      avatar_video_path: avatarClip,
      music_path: musicMp3,
      character: { name: 'Hasan', provider: 'heygen', heygen_avatar_id: 'av_twin', likeness_confirmed: true },
      scenes: [
        { ...base.scenes[0], n: 1, script: 'Avatar on camera', seconds: 1.5, media: { kind: 'avatar', layout: 'full' } },
        { ...base.scenes[0], n: 2, script: 'Cutaway with bubble', seconds: 1.5, background_image: brollJpg, media: { kind: 'still', layout: 'pip' } },
      ],
      target_seconds: 5,
      voice: { provider: 'kokoro', voice_id: 'af_heart', draft: true },
    };
    assert.deepEqual(validateStoryboardContract(sb), []);
    const sp = resolveStyleProfile('preset:realtor-trust');
    const manifest = await renderStoryboard({ storyboard: sb, styleProfile: sp, outDir: join(outDir, 'render') });
    assert.equal(manifest.avatar.enabled, true);
    assert.equal(manifest.avatar.provider, 'heygen');
    assert.equal(manifest.avatar.character, 'Hasan');
    assert.equal(manifest.avatar.likeness_confirmed, true);
    assert.equal(manifest.avatar.synthetic_disclosure, true);
    assert.deepEqual(manifest.avatar.scenes, [1, 2]);
    assert.equal(manifest.frame0_clean, true);
    assert.equal(existsSync(manifest.video_path), true);
    const probed = probeVideo(manifest.video_path);
    assert.equal(probed.width, 1080);
    assert.equal(probed.height, 1920);
    assert.ok(probed.duration > 2);
    assert.equal(existsSync(join(outDir, 'render', '_work', 'pip-mask.png')), true);
    assert.equal(existsSync(join(outDir, 'render', '_work', 'scene-1.mp4')), true);
    assert.equal(existsSync(join(outDir, 'render', '_work', 'scene-2.mp4')), true);
    // Scene 2 overlay carries the PiP ring because the avatar bubble was wired in.
    const ov2 = readFileSync(join(outDir, 'render', '_work', 'scene-2-captions.txt'), 'utf8');
    assert.ok(ov2.includes('scene-2-ov-base.png'));
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
});

test('renderStoryboard avatar mode fails with AVATAR_MEDIA_MISSING (heygen, no master) and KEY_MISSING (fal, no FAL_KEY)', async () => {
  const base = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-saskatoon-faceless.json'), 'utf8'));
  const sp = resolveStyleProfile('preset:realtor-trust');
  const outDir = join(tmpdir(), `avatar-missing-${Date.now()}`);
  mkdirSync(outDir, { recursive: true });
  const prevFal = process.env.FAL_KEY;
  delete process.env.FAL_KEY;
  try {
    const heygenNoMaster = {
      ...base,
      mode: 'avatar',
      character: { name: 'Hasan', provider: 'heygen', heygen_avatar_id: 'av_twin', likeness_confirmed: true },
      scenes: [{ ...base.scenes[0], script: 'No master', seconds: 1.5, media: { kind: 'avatar', layout: 'full' } }],
      voice: { provider: 'kokoro', voice_id: 'af_heart', draft: true },
    };
    await assert.rejects(
      () => renderStoryboard({ storyboard: heygenNoMaster, styleProfile: sp, outDir: join(outDir, 'hg') }),
      (err) => err?.code === 'AVATAR_MEDIA_MISSING' && /avatar_video_path/.test(err.message),
    );
    const falNoKey = {
      ...heygenNoMaster,
      character: { name: 'Hasan', provider: 'fal', ref_asset_ids: ['ast_selfie'], likeness_confirmed: true },
    };
    await assert.rejects(
      () => renderStoryboard({ storyboard: falNoKey, styleProfile: sp, outDir: join(outDir, 'fal') }),
      (err) => err?.code === 'KEY_MISSING' && /FAL_KEY/.test(err.message),
    );
    // Fails before any cover/voice work is spent.
    assert.equal(existsSync(join(outDir, 'fal', 'cover.jpg')), false);
  } finally {
    if (prevFal === undefined) delete process.env.FAL_KEY;
    else process.env.FAL_KEY = prevFal;
    rmSync(outDir, { recursive: true, force: true });
  }
});

test('resolveCaptionPreset follows storyboard -> style -> styleProfile -> clean_outline and sizes chunks per preset', () => {
  const sp = resolveStyleProfile('preset:comic-pop');
  assert.deepEqual([...CAPTION_PRESETS], ['hormozi_pill', 'clean_outline', 'glass_bar', 'minimal']);
  assert.equal(resolveCaptionPreset({}, sp), 'clean_outline');
  assert.equal(resolveCaptionPreset({ captionPreset: 'hormozi_pill' }, sp), 'hormozi_pill');
  assert.equal(resolveCaptionPreset({ caption_preset: 'Glass-Bar' }, sp), 'glass_bar');
  assert.equal(resolveCaptionPreset({ style: { captionPreset: 'minimal' } }, sp), 'minimal');
  assert.equal(resolveCaptionPreset({}, { ...sp, captions: { ...sp.captions, preset: 'glass_bar' } }), 'glass_bar');
  // storyboard wins over the style profile; unknown values fall back safely.
  assert.equal(resolveCaptionPreset({ captionPreset: 'hormozi_pill' }, { ...sp, captions: { ...sp.captions, preset: 'minimal' } }), 'hormozi_pill');
  assert.equal(resolveCaptionPreset({ captionPreset: 'karaoke_rainbow' }, sp), 'clean_outline');
  assert.equal(resolveCaptionPreset(null, null), 'clean_outline');

  assert.deepEqual(resolveCaptionChunking('hormozi_pill'), { maxWords: 3, maxChars: 16 });
  assert.deepEqual(resolveCaptionChunking('clean_outline'), { maxWords: 3, maxChars: 22 });
  assert.deepEqual(resolveCaptionChunking('glass_bar'), { maxWords: 3, maxChars: 22 });
  assert.deepEqual(resolveCaptionChunking('minimal'), { maxWords: 5, maxChars: 34 });
  const words = 'Stop scrolling this changes how you sell homes forever'.split(' ').map((text, i) => ({ text, start: i * 0.3, end: i * 0.3 + 0.28 }));
  const hormozi = resolveCaptionChunking('hormozi_pill');
  for (const chunk of groupWordsIntoChunks(words, hormozi.maxWords, hormozi.maxChars)) {
    assert.ok(chunk.length >= 1 && chunk.length <= 3, `hormozi chunk has ${chunk.length} words`);
  }
});

test('buildCaptionOverlayHtml renders 4 distinct viral caption presets and honors position + aspect per preset', () => {
  const base = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-saskatoon-faceless.json'), 'utf8'));
  const sp = resolveStyleProfile('preset:comic-pop');
  const scene = { ...base.scenes[0], on_screen_text: 'Hook Line' };
  const words = [{ text: 'STOP' }, { text: 'SCROLLING' }];
  const render = (extra, activeWordIndex = 0) => buildCaptionOverlayHtml({
    scene, totalScenes: 3, storyboard: { ...base, ...extra }, styleProfile: sp, chunkWords: words, activeWordIndex,
  });
  const activeBlock = (html) => {
    const m = /\.word\.active \{[^}]*\}/.exec(html);
    assert.ok(m, 'missing .word.active block');
    return m[0];
  };
  const wordBlock = (html) => {
    const m = /\n  \.word \{[^}]*\}/.exec(html);
    assert.ok(m, 'missing .word block');
    return m[0];
  };
  const lineBlock = (html) => {
    const m = /\.caption-line \{[^}]*\}/.exec(html);
    assert.ok(m, 'missing .caption-line block');
    return m[0];
  };

  // hormozi_pill: uppercase words, active word in a tilted neon pill with dark/light contrast text.
  const hormozi = render({ captionPreset: 'hormozi_pill' });
  assert.ok(hormozi.includes('data-preset="hormozi_pill"'));
  assert.ok(lineBlock(hormozi).includes('text-transform: uppercase;'));
  const hormoziActive = activeBlock(hormozi);
  assert.ok(hormoziActive.includes(`background: ${sp.captions.highlight_color};`));
  assert.ok(hormoziActive.includes('transform: scale(1.10) rotate(-1.5deg);'));
  assert.ok(hormoziActive.includes('border-radius: 14px;'));
  assert.ok(hormoziActive.includes('padding: 4px 14px;'));
  assert.ok(/color: (#0b0b0e|#ffffff);/.test(hormoziActive), 'pill text is a high-contrast neutral');
  assert.ok(hormoziActive.includes('box-shadow:'));
  assert.ok(hormozi.includes('<span class="word active">STOP</span>'));

  // clean_outline: white uppercase with a 4px black stroke, colored active word scaled 1.08.
  const clean = render({ captionPreset: 'clean_outline' });
  assert.ok(clean.includes('data-preset="clean_outline"'));
  const cleanWord = wordBlock(clean);
  assert.ok(cleanWord.includes('color: #ffffff;'));
  assert.ok(cleanWord.includes('-webkit-text-stroke: 4px #000000;'));
  assert.ok((cleanWord.match(/rgba\(0, 0, 0/g) || []).length >= 2, 'multi-layer drop shadow');
  const cleanActive = activeBlock(clean);
  assert.ok(cleanActive.includes(`color: ${sp.captions.highlight_color};`), 'legible preset highlight colors the active word');
  assert.ok(cleanActive.includes('transform: scale(1.08);'));
  assert.equal(render({}).includes('data-preset="clean_outline"'), true, 'clean_outline is the default preset');
  const explicit = render({ captionPreset: 'clean_outline', highlightColor: '#12AB34' });
  assert.ok(activeBlock(explicit).includes('color: #12AB34;'));

  // glass_bar: frosted dark rounded bar with a crisp highlight-colored active word.
  const glass = render({ captionPreset: 'glass_bar' }, 1);
  assert.ok(glass.includes('data-preset="glass_bar"'));
  const glassLine = lineBlock(glass);
  assert.ok(glassLine.includes('background: rgba(12, 12, 16, 0.78);'));
  assert.ok(glassLine.includes('border: 1px solid rgba(255,255,255,0.16);'));
  assert.ok(glassLine.includes('border-radius: 18px;'));
  assert.ok(glassLine.includes('padding: 12px 24px;'));
  assert.ok(activeBlock(glass).includes(`color: ${sp.captions.highlight_color};`));
  assert.ok(glass.includes('<span class="word active">SCROLLING</span>'));

  // minimal: editorial sentence case, subtle shadow, active word only shifts color.
  const minimal = render({ captionPreset: 'minimal' });
  assert.ok(minimal.includes('data-preset="minimal"'));
  assert.ok(lineBlock(minimal).includes('text-transform: none;'));
  assert.ok(lineBlock(minimal).includes(`font-family: "${sp.fonts.text}"`));
  assert.ok(wordBlock(minimal).includes('text-shadow:'));
  const minimalActive = activeBlock(minimal);
  assert.ok(minimalActive.includes('transform: none;'));
  assert.ok(minimalActive.includes(`color: ${sp.captions.highlight_color};`));
  assert.ok(/\.caption-stage \{[^}]*bottom: \d+px;/.test(minimal), 'minimal defaults to the bottom safe zone');

  // Every preset produces different caption CSS and respects top / center / bottom plus all 4 aspects.
  const signatures = new Set(CAPTION_PRESETS.map((p) => lineBlock(render({ captionPreset: p })) + activeBlock(render({ captionPreset: p }))));
  assert.equal(signatures.size, 4);
  for (const preset of CAPTION_PRESETS) {
    const top = render({ captionPreset: preset, captionPosition: 'top' });
    assert.ok(top.includes('data-position="top"'));
    assert.ok(/\.caption-stage \{[^}]*top: \d+px;/.test(top));
    const center = render({ captionPreset: preset, captionPosition: 'center' });
    assert.ok(center.includes('data-position="center"'));
    assert.ok(center.includes('translateY(-50%)'));
    const bottom = render({ captionPreset: preset, captionPosition: 'bottom' });
    assert.ok(bottom.includes('data-position="bottom"'));
    assert.ok(/\.caption-stage \{[^}]*bottom: \d+px;/.test(bottom));
    for (const [aspect, dims] of Object.entries(ASPECT_DIMENSIONS)) {
      const html = render({ captionPreset: preset, aspect });
      assert.ok(html.includes(`width: ${dims.width}px;\n    height: ${dims.height}px;`), `${preset} ${aspect} canvas`);
      assert.ok(html.includes(`data-aspect="${aspect}"`));
    }
  }
});

test('kenBurnsExpr gives scene 1 a hook punch-in (1.0 -> 1.12 inside 2 s, then hold) at every aspect', () => {
  assert.deepEqual({ ...HOOK_PUNCH_IN }, { zoomFrom: 1.0, zoomTo: 1.12, seconds: 2, fps: 30 });
  for (const [aspect, dims] of Object.entries(ASPECT_DIMENSIONS)) {
    const expr = kenBurnsExpr(1, 150, dims);
    assert.ok(expr.startsWith("zoompan=z='1.0+0.12*(1-pow(1-min(on/60\\,1)\\,3))'"), `${aspect} hook expr: ${expr}`);
    assert.ok(expr.includes(`:d=150:s=${dims.width}x${dims.height}:fps=30`), `${aspect} dims`);
    assert.ok(expr.includes("x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'"), 'punch-in stays centered');
  }
  // Scenes shorter than 2 s finish the punch-in by their last frame instead of being cut mid-zoom.
  assert.ok(kenBurnsExpr(1, 36).includes('min(on/36\\,1)'));
  assert.ok(kenBurnsExpr(1, 1).includes('min(on/2\\,1)'));
  // Later scenes keep the slower Ken Burns drift; only the opening scene punches in.
  assert.ok(kenBurnsExpr(2, 60).startsWith("zoompan=z='1.12-0.10*on/60'"));
  assert.ok(kenBurnsExpr(3, 60).includes("x='(iw-iw/zoom)*on/60'"));
  assert.ok(kenBurnsExpr(4, 60).includes("x='(iw-iw/zoom)*(1-on/60)'"));
  assert.ok(kenBurnsExpr(5, 60).startsWith("zoompan=z='1.0+0.12*on/60'"));
  assert.equal(kenBurnsExpr(5, 60).includes('pow('), false);
});

test('renderStoryboard renders hormozi_pill captions over a scene-1 hook punch-in B-roll still and reports preset + motion', async () => {
  const outDir = join(tmpdir(), `hormozi-hook-${Date.now()}`);
  const bgJpg = join(outDir, 'bg.jpg');
  mkdirSync(outDir, { recursive: true });
  assert.equal(spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=teal:s=540x960', '-frames:v', '1', bgJpg], { encoding: 'utf8' }).status, 0);
  try {
    const base = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-saskatoon-faceless.json'), 'utf8'));
    const sb = {
      ...base,
      captionPreset: 'hormozi_pill',
      scenes: [{ ...base.scenes[0], script: 'Stop scrolling right now', background_image: bgJpg, seconds: 2 }],
      target_seconds: 5,
      voice: { provider: 'kokoro', voice_id: 'af_heart', draft: true },
    };
    const sp = resolveStyleProfile('preset:comic-pop');
    const manifest = await renderStoryboard({ storyboard: sb, styleProfile: sp, outDir: join(outDir, 'render') });
    assert.equal(manifest.captions.preset, 'hormozi_pill');
    assert.equal(manifest.captions.word_pop, true);
    assert.deepEqual(manifest.motion, { scene_1: 'hook_punch_in', punch_in_zoom: 1.12, punch_in_seconds: 2 });
    assert.equal(existsSync(manifest.video_path), true);
    assert.equal(existsSync(join(outDir, 'render', '_work', 'scene-1-ov-0.png')), true);
    const probed = probeVideo(manifest.video_path);
    assert.equal(probed.width, 1080);
    assert.equal(probed.height, 1920);
    assert.ok(probed.duration > 0.5);
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
});
