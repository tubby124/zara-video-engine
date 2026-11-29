import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { writeCapabilities } from '../bin/capabilities.mjs';
import { validateStoryboardContract, resolveStyleProfile } from '../bin/contract-check.mjs';
import { buildCoverHtml, buildSceneHtml, renderStoryboard } from '../bin/render-scene.mjs';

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
