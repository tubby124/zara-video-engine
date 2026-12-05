import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveStyleProfile } from '../bin/contract-check.mjs';
import {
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
  renderStoryboard,
} from '../bin/render-scene.mjs';

test('characterization: constants ASPECT_DIMENSIONS, CAPTION_PRESETS, HOOK_PUNCH_IN', () => {
  assert.deepEqual(ASPECT_DIMENSIONS, {
    '9:16': { width: 1080, height: 1920 },
    '16:9': { width: 1920, height: 1080 },
    '1:1': { width: 1080, height: 1080 },
    '4:5': { width: 1080, height: 1350 },
  });
  assert.equal(Object.isFrozen(ASPECT_DIMENSIONS), true);
  assert.deepEqual(CAPTION_PRESETS, ['hormozi_pill', 'clean_outline', 'glass_bar', 'minimal']);
  assert.equal(Object.isFrozen(CAPTION_PRESETS), true);
  assert.deepEqual(HOOK_PUNCH_IN, { zoomFrom: 1.0, zoomTo: 1.12, seconds: 2, fps: 30 });
  assert.equal(Object.isFrozen(HOOK_PUNCH_IN), true);
});

test('characterization: resolveAspectDimensions & resolvePipGeometry', () => {
  assert.deepEqual(resolveAspectDimensions('16:9'), { aspect: '16:9', width: 1920, height: 1080 });
  assert.deepEqual(resolveAspectDimensions({ aspect: '4:5' }), { aspect: '4:5', width: 1080, height: 1350 });
  assert.deepEqual(resolveAspectDimensions('unknown'), { aspect: '9:16', width: 1080, height: 1920 });
  assert.deepEqual(resolveAspectDimensions(null), { aspect: '9:16', width: 1080, height: 1920 });

  assert.deepEqual(resolvePipGeometry(ASPECT_DIMENSIONS['9:16']), { size: 320, right: 44, top: 430 });
  assert.deepEqual(resolvePipGeometry(ASPECT_DIMENSIONS['16:9']), { size: 320, right: 44, top: Math.round((1080 * 430) / 1920) });
  assert.deepEqual(resolvePipGeometry(), { size: 320, right: 44, top: 430 });
});

test('characterization: caption resolution helpers', () => {
  const sp = resolveStyleProfile('preset:realtor-trust');

  assert.equal(resolveCaptionPosition({ captionPosition: 'TOP' }, sp), 'top');
  assert.equal(resolveCaptionPosition({ caption_position: 'center' }, sp), 'center');
  assert.equal(resolveCaptionPosition({ captionPosition: 'invalid' }, sp), 'bottom');

  assert.deepEqual(resolveHighlightColor({ highlightColor: ' #12ABef ' }, sp), { color: '#12ABef', explicit: true });
  const fallbackHl = resolveHighlightColor({}, sp);
  assert.equal(fallbackHl.explicit, false);
  assert.equal(fallbackHl.color, sp.captions.highlight_color || sp.colors.accent);

  assert.equal(resolveCaptionPreset({ captionPreset: 'hormozi-pill' }, sp), 'hormozi_pill');
  assert.equal(resolveCaptionPreset({ caption_preset: 'GLASS_BAR' }, sp), 'glass_bar');
  assert.equal(resolveCaptionPreset({ style: { captionPreset: 'minimal' } }, sp), 'minimal');
  assert.equal(resolveCaptionPreset({ captionPreset: 'nonexistent' }, sp), 'clean_outline');

  assert.deepEqual(resolveCaptionChunking('hormozi_pill'), { maxWords: 3, maxChars: 16 });
  assert.deepEqual(resolveCaptionChunking('minimal'), { maxWords: 5, maxChars: 34 });
  assert.deepEqual(resolveCaptionChunking('clean_outline'), { maxWords: 3, maxChars: 22 });
  assert.deepEqual(resolveCaptionChunking('glass_bar'), { maxWords: 3, maxChars: 22 });
});

test('characterization: transition helpers resolveTransition & buildTransitionFilterComplex', () => {
  assert.deepEqual(resolveTransition({ transition: 'crossfade', transition_seconds: 0.5 }), {
    kind: 'crossfade',
    xfade: 'dissolve',
    durationS: 0.5,
  });
  assert.deepEqual(resolveTransition({ transition: 'zoom', transitionSeconds: 3.0 }), {
    kind: 'zoom',
    xfade: 'zoomin',
    durationS: 1.5,
  });
  assert.deepEqual(resolveTransition({ transition: 'bogus' }), {
    kind: 'none',
    xfade: null,
    durationS: 0.35,
  });

  assert.equal(buildTransitionFilterComplex({ transition: 'none', segmentDurations: [3, 3] }), null);
  assert.equal(buildTransitionFilterComplex({ transition: 'fade', segmentDurations: [3] }), null);
  assert.equal(buildTransitionFilterComplex({ transition: 'fade', segmentDurations: [0.25, 3] }), null);

  const plan = buildTransitionFilterComplex({
    transition: 'slide',
    segmentDurations: [3, 4, 2.5],
    transitionS: 0.4,
  });
  assert.equal(plan.xfade, 'slideleft');
  assert.equal(plan.transitionS, 0.4);
  assert.equal(plan.totalDurationS, 8.7);
  assert.equal(plan.videoLabel, '[vout]');
  assert.equal(plan.audioLabel, '[aout]');
  assert.match(plan.filterComplex, /xfade=transition=slideleft:duration=0\.400:offset=2\.600\[vx1\]/);
  assert.match(plan.filterComplex, /acrossfade=d=0\.400:c1=tri:c2=tri\[aout\]/);
});

test('characterization: silence trim helpers', () => {
  assert.equal(resolveTrimSilence({ trimSilence: true, mode: 'footage' }), true);
  assert.equal(resolveTrimSilence({ trim_silence: true, mode: 'footage' }), true);
  assert.equal(resolveTrimSilence({ trimSilence: true, mode: 'faceless' }), false);

  const stderr = [
    '[silencedetect @ 0x1] silence_start: 0',
    '[silencedetect @ 0x1] silence_end: 0.85 | silence_duration: 0.85',
    '[silencedetect @ 0x1] silence_start: 2.10',
    '[silencedetect @ 0x1] silence_end: 3.00 | silence_duration: 0.90',
    '[silencedetect @ 0x1] silence_start: 4.50',
  ].join('\n');
  const parsed = parseSilenceDetect(stderr);
  assert.deepEqual(parsed, {
    silences: [
      { start: 0, end: 0.85 },
      { start: 2.1, end: 3.0 },
    ],
    openStart: 4.5,
  });

  const plan = planSilenceTrim({
    silences: [...parsed.silences, { start: 4.5, end: 5.0 }],
    durationS: 5.0,
  });
  assert.equal(plan.removed.length, 3);
  assert.equal(plan.removedS, 1.77);
  assert.equal(plan.trimmedDurationS, 3.23);
  assert.equal(plan.mapTime(0), 0);
  assert.equal(plan.mapTime(1.5), 0.77);
  assert.equal(plan.mapTime(5.0), 3.23);

  const af = buildSilenceTrimFilter(plan.keep, 0.15);
  assert.match(af, /^aselect='between\(t,/);
  assert.match(af, /,asetpts=N\/SR\/TB,apad=pad_dur=0\.15$/);
});

test('characterization: word timing and chunking helpers', () => {
  const words = parseWordTimingsFromAlignment({
    characters: ['H', 'i', ' ', 't', 'h', 'e', 'r', 'e'],
    character_start_times_seconds: [0.0, 0.1, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45],
    character_end_times_seconds: [0.1, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.55],
  });
  assert.deepEqual(words, [
    { text: 'Hi', start: 0.0, end: 0.2 },
    { text: 'there', start: 0.25, end: 0.55 },
  ]);

  const dist = distributeWordTimings('One two three', 1.65);
  assert.equal(dist.length, 3);
  assert.deepEqual(dist[0], { text: 'One', start: 0, end: 0.5 });
  assert.deepEqual(dist[2], { text: 'three', start: 1, end: 1.5 });
  assert.deepEqual(distributeWordTimings('', 2), []);

  const chunks = groupWordsIntoChunks([
    { text: 'First', start: 0, end: 0.2 },
    { text: 'stop.', start: 0.2, end: 0.5 },
    { text: 'Second', start: 0.5, end: 0.8 },
    { text: 'longer', start: 0.8, end: 1.1 },
    { text: 'phrase', start: 1.1, end: 1.4 },
    { text: 'here', start: 1.4, end: 1.7 },
  ], 3, 22);
  assert.deepEqual(chunks.map((c) => c.map((w) => w.text)), [
    ['First', 'stop.'],
    ['Second', 'longer', 'phrase'],
    ['here'],
  ]);
});

test('characterization: HTML builders (buildCoverHtml, buildSceneHtml, buildCaptionOverlayHtml)', () => {
  const sp = resolveStyleProfile('preset:realtor-trust');
  const storyboard = {
    storyboard_id: 'char-test',
    platform: 'instagram_reels',
    aspect: '9:16',
    captionPreset: 'hormozi_pill',
    watermark: '@test',
    cover: { title: 'Test <Cover>', subtitle: 'Sub & Title' },
    scenes: [
      {
        n: 1,
        on_screen_text: 'Hook <1>',
        script: 'Hello world',
        motion_card: { title: 'Checklist', items: [{ label: 'Item A', value: 'OK', checked: true }] },
        hud_metric: { label: 'Metric', value: '99%', status: 'LIVE' },
      },
    ],
  };

  const coverHtml = buildCoverHtml({ storyboard, styleProfile: sp });
  assert.match(coverHtml, /<!doctype html>/);
  assert.match(coverHtml, /INSTAGRAM REELS/);
  assert.match(coverHtml, /Test &lt;Cover&gt;/);
  assert.match(coverHtml, /Sub &amp; Title/);

  const sceneHtmlCard = buildSceneHtml({
    scene: storyboard.scenes[0],
    totalScenes: 2,
    storyboard,
    styleProfile: sp,
    variant: 'card',
  });
  assert.match(sceneHtmlCard, /SCENE 1 \/ 2/);
  assert.match(sceneHtmlCard, /Hook &lt;1&gt;/);
  assert.match(sceneHtmlCard, /caption-box/);
  assert.match(sceneHtmlCard, /✓ Item A/);

  const sceneHtmlBackdrop = buildSceneHtml({
    scene: storyboard.scenes[0],
    totalScenes: 2,
    storyboard,
    styleProfile: sp,
    variant: 'backdrop',
  });
  assert.doesNotMatch(sceneHtmlBackdrop, /class="top-bar"/);
  assert.doesNotMatch(sceneHtmlBackdrop, /class="caption-box"/);

  const overlayHtml = buildCaptionOverlayHtml({
    scene: storyboard.scenes[0],
    totalScenes: 2,
    storyboard,
    styleProfile: sp,
    chunkWords: [{ text: 'Hello' }, { text: 'world' }],
    activeWordIndex: 1,
    hasPip: true,
    showHeadline: true,
  });
  assert.match(overlayHtml, /data-position="bottom" data-preset="hormozi_pill" data-aspect="9:16"/);
  assert.match(overlayHtml, /<span class="word">Hello<\/span> <span class="word active">world<\/span>/);
  assert.match(overlayHtml, /class="pip-ring"/);
  assert.match(overlayHtml, /class="headline-pill"/);
});

test('characterization: ffmpeg builders (resolveFootageTrim, buildSplitFilterComplex, kenBurnsExpr)', () => {
  assert.deepEqual(resolveFootageTrim({ media: { footage_in_ms: 1500, footage_out_ms: 4000 } }), {
    startS: 1.5,
    clipDurS: 2.5,
  });
  assert.deepEqual(resolveFootageTrim({ video_start_s: 2.25 }), {
    startS: 2.25,
    clipDurS: null,
  });
  assert.deepEqual(resolveFootageTrim({}), { startS: 0, clipDurS: null });

  const splitTop = buildSplitFilterComplex({
    layout: 'split_top',
    hasPip: false,
    dims: ASPECT_DIMENSIONS['4:5'],
  });
  assert.match(splitTop, /scale=1080:676:force_original_aspect_ratio=increase,crop=1080:676/);
  assert.match(splitTop, /scale=1080:674:force_original_aspect_ratio=increase,crop=1080:674/);
  assert.match(splitTop, /\[p\]\[s\]vstack=inputs=2/);

  const splitBottomPip = buildSplitFilterComplex({
    layout: 'split_bottom',
    hasPip: true,
    trimFilter: 'trim=duration=2.000',
    dims: ASPECT_DIMENSIONS['9:16'],
  });
  assert.match(splitBottomPip, /\[0:v\]trim=duration=2\.000,scale=1080:960/);
  assert.match(splitBottomPip, /\[s\]\[p\]vstack=inputs=2/);
  assert.match(splitBottomPip, /\[4:v\]scale=320:320.*\[5:v\]format=gray/);

  const kb1 = kenBurnsExpr(1, 90, ASPECT_DIMENSIONS['9:16']);
  assert.match(kb1, /^zoompan=z='1\.0\+0\.12\*\(1-pow\(1-min\(on\/60\\,1\)\\,3\)\)':x='iw\/2-\(iw\/zoom\/2\)':y='ih\/2-\(ih\/zoom\/2\)':d=90:s=1080x1920:fps=30$/);
  const kb2 = kenBurnsExpr(2, 60, ASPECT_DIMENSIONS['16:9']);
  assert.match(kb2, /^zoompan=z='1\.12-0\.10\*on\/60':.*:d=60:s=1920x1080:fps=30$/);
  const kb3 = kenBurnsExpr(3, 60);
  assert.match(kb3, /^zoompan=z='1\.08':x='\(iw-iw\/zoom\)\*on\/60'/);
  const kb4 = kenBurnsExpr(4, 60);
  assert.match(kb4, /^zoompan=z='1\.08':x='\(iw-iw\/zoom\)\*\(1-on\/60\)'/);
});

test('characterization: renderStoryboard is exported as async function and enforces key checks', async () => {
  assert.equal(typeof renderStoryboard, 'function');
  const prevEl = process.env.ELEVENLABS_API_KEY;
  delete process.env.ELEVENLABS_API_KEY;
  try {
    await assert.rejects(
      () => renderStoryboard({
        storyboard: {
          storyboard_id: 'key-check',
          voice: { provider: 'elevenlabs' },
          scenes: [{ n: 1, script: 'hi', seconds: 1 }],
        },
        styleProfile: resolveStyleProfile('preset:realtor-trust'),
        outDir: '/tmp/nonexistent-out-dir-char',
      }),
      /ELEVENLABS_API_KEY/,
    );
  } finally {
    if (prevEl !== undefined) process.env.ELEVENLABS_API_KEY = prevEl;
  }
});

import { EventEmitter } from 'node:events';
import { renderHtmlToPng, renderOverlayPngsWithCdp } from '../bin/render-scene/cdp-renderer.mjs';

test('cdp-renderer: renderHtmlToPng passes isolated --user-data-dir, retries up to 2 times, and cleans up in finally', () => {
  const createdDirs = [];
  const removedDirs = [];
  const argSnapshots = [];
  let attempt = 0;

  const mkdtempSyncFn = (prefix) => {
    const dir = `${prefix}test-${createdDirs.length + 1}`;
    createdDirs.push(dir);
    return dir;
  };
  const rmSyncFn = (dir, opts) => {
    removedDirs.push({ dir, opts });
  };
  const runOrThrowFn = (_bin, args) => {
    attempt += 1;
    argSnapshots.push(args);
    if (attempt === 1) {
      throw new Error('transient chrome crash');
    }
  };
  const existsSyncFn = () => attempt >= 3; // attempt 2 produces missing PNG -> triggers 2nd retry; attempt 3 succeeds
  const statSyncFn = () => ({ size: 128 });

  renderHtmlToPng('/usr/bin/chrome', '/tmp/a.html', '/tmp/a.png', ASPECT_DIMENSIONS['9:16'], {
    runOrThrowFn,
    mkdtempSyncFn,
    rmSyncFn,
    existsSyncFn,
    statSyncFn,
  });

  assert.equal(attempt, 3);
  assert.equal(createdDirs.length, 3);
  assert.equal(removedDirs.length, 3);
  for (let i = 0; i < 3; i++) {
    assert.ok(argSnapshots[i].includes('--no-first-run'));
    assert.ok(argSnapshots[i].includes('--no-default-browser-check'));
    assert.ok(argSnapshots[i].includes(`--user-data-dir=${createdDirs[i]}`));
    assert.equal(removedDirs[i].dir, createdDirs[i]);
    assert.deepEqual(removedDirs[i].opts, { recursive: true, force: true });
  }
});

test('cdp-renderer: renderHtmlToPng throws after 2 retries and still cleans up temp dirs', () => {
  const removedDirs = [];
  let calls = 0;
  assert.throws(
    () => renderHtmlToPng('/usr/bin/chrome', '/tmp/a.html', '/tmp/a.png', ASPECT_DIMENSIONS['9:16'], {
      runOrThrowFn: () => { calls += 1; },
      mkdtempSyncFn: (p) => `${p}${calls + 1}`,
      rmSyncFn: (d) => removedDirs.push(d),
      existsSyncFn: () => true,
      statSyncFn: () => ({ size: 0 }),
    }),
    /empty or missing PNG/,
  );
  assert.equal(calls, 3);
  assert.equal(removedDirs.length, 3);
});

test('cdp-renderer: renderOverlayPngsWithCdp passes isolated --user-data-dir and cleans up in finally on failure', async () => {
  const removedDirs = [];
  let spawnArgs = null;
  const fakeChild = new EventEmitter();
  fakeChild.stderr = new EventEmitter();
  fakeChild.kill = () => {};

  const spawnFn = (_bin, args) => {
    spawnArgs = args;
    queueMicrotask(() => fakeChild.emit('exit', 1));
    return fakeChild;
  };

  await assert.rejects(
    () => renderOverlayPngsWithCdp('/usr/bin/chrome', [{ html: '<p>hi</p>', pngPath: '/tmp/x.png' }], ASPECT_DIMENSIONS['9:16'], {
      spawnFn,
      mkdtempSyncFn: (p) => `${p}cdp-1`,
      rmSyncFn: (d, opts) => removedDirs.push({ d, opts }),
    }),
    /Chrome exited early \(1\)/,
  );

  assert.ok(spawnArgs.includes('--no-first-run'));
  assert.ok(spawnArgs.includes('--no-default-browser-check'));
  assert.ok(spawnArgs.some((a) => a.startsWith('--user-data-dir=') && a.endsWith('cdp-1')));
  assert.equal(removedDirs.length, 1);
  assert.deepEqual(removedDirs[0].opts, { recursive: true, force: true });
});
