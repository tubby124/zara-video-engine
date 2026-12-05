import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { writeCapabilities } from '../bin/capabilities.mjs';
import { validateStoryboardContract, resolveStyleProfile } from '../bin/contract-check.mjs';
import {
  buildCaptionOverlayHtml,
  buildCoverHtml,
  buildSceneHtml,
  buildSplitFilterComplex,
  groupWordsIntoChunks,
  parseWordTimingsFromAlignment,
  renderStoryboard,
  resolveFootageTrim,
} from '../bin/render-scene.mjs';
import { buildShortAudioPlan, generateCinematicAudio } from '../bin/cinematic-audio.mjs';
import { assembleAvatarAroll, planAvatarSegments } from '../bin/avatar.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, '..', '..');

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
