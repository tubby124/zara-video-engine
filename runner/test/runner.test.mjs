import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyDownloadedMediaToStoryboard,
  assertAvatarMediaReady,
  collectPipVideoUrls,
  downloadClaimMedia,
  downloadPipVideos,
  runOnce,
  syncVoicesToServer,
  validateRemoteUrl,
} from '../cli.mjs';
import { checkMemoryHeadroom, parseBusinessIds, runDaemonLoop } from '../daemon.mjs';
import { isValidKeychainService, readKeychainSecret, scrubSecrets } from '../scrub.mjs';
import { convertShotpackToStoryboard } from '../../director/shotpack-to-storyboard.mjs';
import { validateStoryboardContract } from '../../engine/bin/contract-check.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, '..', '..');

function createMockServer({ storyboard, styleProfile, leaseMs = 200 }) {
  const jobs = [
    {
      job_id: 'vjob_test_001',
      status: 'queued',
      attempts: 0,
      lease_expires_at: 0,
      storyboard,
      style_profile: styleProfile,
    },
  ];
  const heartbeats = [];
  const uploads = new Map();
  const completions = [];
  const failures = [];

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const chunks = [];
    for await (const ch of req) chunks.push(ch);
    const rawBody = Buffer.concat(chunks);

    // Reap expired leases on claim
    const now = Date.now();
    for (const j of jobs) {
      if (j.status === 'claimed' && now > j.lease_expires_at && j.attempts < 2) {
        j.status = 'queued';
      }
    }

    if (req.method === 'POST' && url.pathname === '/runner/claim') {
      const next = jobs.find((j) => j.status === 'queued');
      if (!next) {
        res.writeHead(204).end();
        return;
      }
      next.status = 'claimed';
      next.attempts += 1;
      next.lease_expires_at = Date.now() + leaseMs;
      const base = `http://127.0.0.1:${server.address().port}`;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        job_id: next.job_id,
        storyboard: next.storyboard,
        style_profile: next.style_profile,
        video_upload_url: `${base}/upload/video/upl_vid_${next.attempts}`,
        cover_upload_url: `${base}/upload/cover/upl_cov_${next.attempts}`,
        contact_sheet_upload_url: `${base}/upload/sheet/upl_cs_${next.attempts}`,
      }));
      return;
    }

    const hbMatch = /^\/runner\/jobs\/([^/]+)\/heartbeat$/.exec(url.pathname);
    if (req.method === 'POST' && hbMatch) {
      const job = jobs.find((j) => j.job_id === hbMatch[1]);
      if (job) job.lease_expires_at = Date.now() + leaseMs;
      heartbeats.push(JSON.parse(rawBody.toString('utf8')));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    const upMatch = /^\/upload\/([^/]+)\/([^/]+)$/.exec(url.pathname);
    if (req.method === 'PUT' && upMatch) {
      const uploadId = upMatch[2];
      uploads.set(uploadId, rawBody.byteLength);
      res.writeHead(200, { 'content-type': 'application/json', 'x-upload-id': uploadId });
      res.end(JSON.stringify({ upload_id: uploadId }));
      return;
    }

    const compMatch = /^\/runner\/jobs\/([^/]+)\/complete$/.exec(url.pathname);
    if (req.method === 'POST' && compMatch) {
      const body = JSON.parse(rawBody.toString('utf8'));
      const job = jobs.find((j) => j.job_id === compMatch[1]);
      if (job) job.status = 'done';
      completions.push(body);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    const failMatch = /^\/runner\/jobs\/([^/]+)\/fail$/.exec(url.pathname);
    if (req.method === 'POST' && failMatch) {
      const body = JSON.parse(rawBody.toString('utf8'));
      const job = jobs.find((j) => j.job_id === failMatch[1]);
      if (job) job.status = 'failed';
      failures.push(body);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    res.writeHead(404).end();
  });

  return { server, jobs, heartbeats, uploads, completions, failures };
}

function stubRender({ outDir }) {
  const video_path = join(outDir, 'video.mp4');
  const cover_path = join(outDir, 'cover.jpg');
  const contact_sheet_path = join(outDir, 'contact-sheet.jpg');
  writeFileSync(video_path, Buffer.from('fake-mp4-data'));
  writeFileSync(cover_path, Buffer.from('fake-jpg-cover'));
  writeFileSync(contact_sheet_path, Buffer.from('fake-jpg-sheet'));
  return {
    video_path,
    cover_path,
    contact_sheet_path,
    cover_timestamp_ms: 0,
    frame0_clean: true,
    duration_s: 30.0,
    bytes: 13,
  };
}

test('runner completes claim -> heartbeat -> uploads -> complete against mock server', async () => {
  const storyboard = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-saskatoon-faceless.json'), 'utf8'));
  const styleProfile = JSON.parse(readFileSync(join(REPO_ROOT, 'presets/realtor-trust.json'), 'utf8'));
  const mock = createMockServer({ storyboard, styleProfile });
  await new Promise((r) => mock.server.listen(0, '127.0.0.1', r));

  try {
    const serverUrl = `http://127.0.0.1:${mock.server.address().port}`;
    const logs = [];
    const res = await runOnce({
      serverUrl,
      token: 'tok_runner_test_123456',
      heartbeatIntervalMs: 50,
      renderFn: stubRender,
      logFn: (m) => logs.push(m),
    });

    assert.equal(res.status, 'completed');
    assert.equal(mock.completions.length, 1);
    const comp = mock.completions[0];
    assert.equal(comp.frame0_clean, true);
    assert.equal(comp.cover_timestamp_ms, 0);
    assert.equal(comp.cover_upload_id, 'upl_cov_1');
    assert.equal(comp.asset_upload_id, 'upl_vid_1');
    assert.equal(comp.contact_sheet_upload_id, 'upl_cs_1');
    assert.ok(mock.heartbeats.length >= 3);
    assert.equal(mock.uploads.size, 3);
  } finally {
    mock.server.close();
  }
});

test('runner recovers after crashed first attempt once lease expires', async () => {
  const storyboard = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-saskatoon-faceless.json'), 'utf8'));
  const styleProfile = JSON.parse(readFileSync(join(REPO_ROOT, 'presets/realtor-trust.json'), 'utf8'));
  const mock = createMockServer({ storyboard, styleProfile, leaseMs: 80 });
  await new Promise((r) => mock.server.listen(0, '127.0.0.1', r));

  try {
    const serverUrl = `http://127.0.0.1:${mock.server.address().port}`;

    // Simulate crashed runner 1: claims directly, never heartbeats or completes
    const claimRes = await fetch(`${serverUrl}/runner/claim`, {
      method: 'POST',
      headers: { authorization: 'Bearer tok_crashed_runner' },
      body: '{}',
    });
    assert.equal(claimRes.status, 200);
    assert.equal(mock.jobs[0].status, 'claimed');

    // Wait for lease to expire
    await new Promise((r) => setTimeout(r, 120));

    // Runner 2 claims requeued job and completes
    const res = await runOnce({
      serverUrl,
      token: 'tok_healthy_runner_999',
      heartbeatIntervalMs: 50,
      renderFn: stubRender,
      logFn: () => {},
    });
    assert.equal(res.status, 'completed');
    assert.equal(mock.jobs[0].attempts, 2);
    assert.equal(mock.completions.length, 1);
  } finally {
    mock.server.close();
  }
});

test('runner scrubs API keys and bearer tokens from /fail messages and logs', async () => {
  const storyboard = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-saskatoon-faceless.json'), 'utf8'));
  const styleProfile = JSON.parse(readFileSync(join(REPO_ROOT, 'presets/realtor-trust.json'), 'utf8'));
  const mock = createMockServer({ storyboard, styleProfile });
  await new Promise((r) => mock.server.listen(0, '127.0.0.1', r));

  const fakeApiKey = 'sk_live_secret_value_1234567890';
  const fakeToken = 'tok_runner_secret_abcdef';
  try {
    const serverUrl = `http://127.0.0.1:${mock.server.address().port}`;
    const logs = [];
    const res = await runOnce({
      serverUrl,
      token: fakeToken,
      heartbeatIntervalMs: 50,
      renderFn: async () => {
        throw new Error(`Provider rejected xi-api-key=${fakeApiKey} with Bearer ${fakeToken}`);
      },
      logFn: (m) => logs.push(m),
    });

    assert.equal(res.status, 'failed');
    assert.equal(mock.failures.length, 1);
    const failMsg = mock.failures[0].message;
    assert.equal(failMsg.includes(fakeApiKey), false);
    assert.equal(failMsg.includes(fakeToken), false);
    assert.ok(failMsg.includes('[REDACTED]'));
    for (const line of logs) {
      assert.equal(line.includes(fakeApiKey), false);
      assert.equal(line.includes(fakeToken), false);
    }
    assert.equal(scrubSecrets(`auth: Bearer ${fakeToken}`, [fakeToken]), 'auth: Bearer [REDACTED]');
  } finally {
    mock.server.close();
  }
});

test('runner refuses global voiceId override unless ZARA_RUNNER_DEV=1, honors approved storyboard elevenlabs voice, and scrubs ELEVENLABS_API_KEY on failure', async () => {
  const baseSb = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-saskatoon-faceless.json'), 'utf8'));
  const elSb = {
    ...baseSb,
    voice: { provider: 'elevenlabs', voice_id: 'voice_approved_clone', draft: false, model_id: 'eleven_v3' },
  };
  const styleProfile = JSON.parse(readFileSync(join(REPO_ROOT, 'presets/realtor-trust.json'), 'utf8'));
  const mock = createMockServer({ storyboard: elSb, styleProfile });
  await new Promise((r) => mock.server.listen(0, '127.0.0.1', r));

  const fakeElKey = 'xi-secret-elevenlabs-987654321';
  const prevElKey = process.env.ELEVENLABS_API_KEY;
  try {
    const serverUrl = `http://127.0.0.1:${mock.server.address().port}`;
    await assert.rejects(
      () => runOnce({
        serverUrl,
        token: 'tok_runner_override_1234',
        voiceId: 'voice_override_blocked',
        allowDevVoiceOverride: false,
        renderFn: stubRender,
        logFn: () => {},
      }),
      (err) => err?.code === 'VOICE_OVERRIDE_FORBIDDEN',
    );

    process.env.ELEVENLABS_API_KEY = fakeElKey;
    let seenVoice = null;
    const okRes = await runOnce({
      serverUrl,
      token: 'tok_runner_override_1234',
      heartbeatIntervalMs: 50,
      renderFn: async (args) => {
        seenVoice = args.storyboard.voice;
        return stubRender(args);
      },
      logFn: () => {},
    });
    assert.equal(okRes.status, 'completed');
    assert.deepEqual(seenVoice, { provider: 'elevenlabs', voice_id: 'voice_approved_clone', draft: false, model_id: 'eleven_v3' });
    assert.ok(mock.completions[0].engine_commit);
    assert.ok(mock.completions[0].runner_id);

    // Dev override works only when explicitly allowed
    mock.jobs[0].status = 'queued';
    let devSeenVoice = null;
    const devRes = await runOnce({
      serverUrl,
      token: 'tok_runner_override_1234',
      voiceId: 'voice_dev_test',
      allowDevVoiceOverride: true,
      heartbeatIntervalMs: 50,
      renderFn: async (args) => {
        devSeenVoice = args.storyboard.voice;
        return stubRender(args);
      },
      logFn: () => {},
    });
    assert.equal(devRes.status, 'completed');
    assert.equal(devSeenVoice.voice_id, 'voice_dev_test');

    // Also verify secret scrubbing when ElevenLabs render fails
    mock.jobs[0].status = 'queued';
    process.env.ELEVENLABS_API_KEY = fakeElKey;
    const logs = [];
    const failRes = await runOnce({
      serverUrl,
      token: 'tok_runner_override_1234',
      heartbeatIntervalMs: 50,
      renderFn: async () => {
        throw new Error(`ElevenLabs error with key ${fakeElKey}`);
      },
      logFn: (m) => logs.push(m),
    });
    assert.equal(failRes.status, 'failed');
    assert.equal(mock.failures[0].message.includes(fakeElKey), false);
    for (const line of logs) {
      assert.equal(line.includes(fakeElKey), false);
    }
  } finally {
    if (prevElKey === undefined) delete process.env.ELEVENLABS_API_KEY;
    else process.env.ELEVENLABS_API_KEY = prevElKey;
    mock.server.close();
  }
});

test('runner sends Authorization Bearer header when upload URL is a /runner/jobs/... endpoint', async () => {
  const sb = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-saskatoon-faceless.json'), 'utf8'));
  const sp = JSON.parse(readFileSync(join(REPO_ROOT, 'presets/clean-modern.json'), 'utf8'));
  const uploadAuthHeaders = [];
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    for await (const _ of req) {}
    const base = `http://127.0.0.1:${server.address().port}`;
    if (req.method === 'POST' && url.pathname === '/runner/claim') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        job_id: 'vjob_auth_001',
        storyboard: sb,
        style_profile: sp,
        video_upload_url: `${base}/runner/jobs/vjob_auth_001/upload/video`,
        cover_upload_url: `${base}/runner/jobs/vjob_auth_001/upload/cover`,
        contact_sheet_upload_url: `${base}/runner/jobs/vjob_auth_001/upload/contact_sheet`,
      }));
      return;
    }
    if (req.method === 'PUT' && url.pathname.startsWith('/runner/jobs/vjob_auth_001/upload/')) {
      uploadAuthHeaders.push(req.headers.authorization || '');
      res.writeHead(200, { 'content-type': 'application/json', 'x-upload-id': 'asset_ok' });
      res.end(JSON.stringify({ upload_id: 'asset_ok' }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const res = await runOnce({
      serverUrl: `http://127.0.0.1:${server.address().port}`,
      token: 'tok_runner_secret_bearer',
      heartbeatIntervalMs: 5000,
      renderFn: stubRender,
      logFn: () => {},
    });
    assert.equal(res.status, 'completed');
    assert.deepEqual(uploadAuthHeaders, [
      'Bearer tok_runner_secret_bearer',
      'Bearer tok_runner_secret_bearer',
      'Bearer tok_runner_secret_bearer',
    ]);
  } finally {
    server.close();
  }
});

test('readKeychainSecret scopes env fallback by service and scrubSecrets redacts fal Key auth', () => {
  const prevEl = process.env.ELEVENLABS_API_KEY;
  const prevFal = process.env.FAL_KEY;
  try {
    process.env.ELEVENLABS_API_KEY = 'xi-test-eleven-key-1234';
    delete process.env.FAL_KEY;
    assert.equal(readKeychainSecret('elevenlabs-api'), 'xi-test-eleven-key-1234');
    assert.notEqual(readKeychainSecret('fal-api'), 'xi-test-eleven-key-1234');
    process.env.FAL_KEY = 'fal_id_123:fal_secret_456';
    assert.equal(readKeychainSecret('fal-api'), 'fal_id_123:fal_secret_456');
    const scrubbed = scrubSecrets('Authorization: Key fal_id_123:fal_secret_456');
    assert.equal(scrubbed.includes('fal_id_123:fal_secret_456'), false);
    assert.ok(scrubbed.includes('[REDACTED]'));
  } finally {
    if (prevEl === undefined) delete process.env.ELEVENLABS_API_KEY;
    else process.env.ELEVENLABS_API_KEY = prevEl;
    if (prevFal === undefined) delete process.env.FAL_KEY;
    else process.env.FAL_KEY = prevFal;
  }
});

test('convertShotpackToStoryboard converts EDA SHOTPACK into contract-valid Kokoro draft & ElevenLabs final storyboards', () => {
  const shotpack = {
    series: 'What If We Nuked Mars',
    part: 1,
    version: 1,
    story: {
      logline: 'Why nuking Mars poles still leaves your helmet sealed.',
      rule_card: { text: 'What if we nuked Mars?' },
      vo: [
        { id: 'V1', text: 'If we nuked Mars poles tomorrow, you still could not take off your helmet.' },
        { id: 'V2', text: 'NASA MRO measured barely fifteen millibars of trapped CO2.' },
      ],
    },
    shots: [
      {
        id: 'EDA_MARS_S01',
        seconds: 5,
        render_clip: '/tmp/flow-s01.mp4',
        source_badge: 'PHYSICS SIMULATION',
        on_screen_text: 'MARS POLAR BLAST',
      },
      {
        id: 'EDA_MARS_S02',
        seconds: 4,
        proof_still: '/tmp/nasa-mro.jpg',
        source_badge: 'NASA / JPL · REAL PHOTO',
        hud_metric: { label: 'PRESSURE', value: '15 mbar', status: 'FAIL' },
        motion_card: {
          type: 'checklist',
          title: 'HELMET CHECKLIST',
          items: [{ label: 'Oxygen', value: '0%', checked: false }],
        },
      },
    ],
  };

  const draftSb = convertShotpackToStoryboard(shotpack, { draft: true });
  assert.deepEqual(validateStoryboardContract(draftSb), []);
  assert.equal(draftSb.style_id, 'preset:eda-cosmos');
  assert.equal(draftSb.voice.provider, 'kokoro');
  assert.equal(draftSb.voice.draft, true);
  assert.equal(draftSb.hud_mode, 'cinematic');
  assert.equal(draftSb.audio_master, 'audio_v3');
  assert.equal(draftSb.scenes[0].video_clip, '/tmp/flow-s01.mp4');
  assert.equal(draftSb.scenes[1].background_image, '/tmp/nasa-mro.jpg');
  assert.ok(draftSb.hash.startsWith('sha256:'));

  const finalSb = convertShotpackToStoryboard(shotpack, { draft: false, voiceId: 'el_voice_123' });
  assert.deepEqual(validateStoryboardContract(finalSb), []);
  assert.equal(finalSb.voice.provider, 'elevenlabs');
  assert.equal(finalSb.voice.voice_id, 'el_voice_123');
  assert.equal(finalSb.voice.draft, false);
});

test('runDaemonLoop drains completed jobs immediately, sleeps on idle, and backs off on error', async () => {
  const outcomes = [
    { status: 'completed' },
    { status: 'idle' },
    new Error('network blip with secret_tok_999'),
    { status: 'idle' },
  ];
  const sleeps = [];
  const logs = [];
  const controller = new AbortController();

  let callIdx = 0;
  const res = await runDaemonLoop({
    serverUrl: 'https://zarastudio.hasansharif.ca',
    token: 'secret_tok_999',
    intervalMs: 1000,
    maxBackoffMs: 4000,
    maxIterations: 4,
    signal: controller.signal,
    memoryCheckFn: () => ({ ok: true }),
    syncVoicesFn: null,
    logFn: (m) => logs.push(m),
    sleepFn: async (ms) => {
      sleeps.push(ms);
    },
    runOnceFn: async () => {
      const next = outcomes[callIdx++];
      if (next instanceof Error) throw next;
      return next;
    },
  });

  assert.equal(res.iterations, 4);
  assert.equal(res.stopped, false);
  // Iteration 1 completed -> no sleep; Iteration 2 idle -> 1000ms; Iteration 3 error -> 1000ms; Iteration 4 is last -> loop ends
  assert.deepEqual(sleeps, [1000, 1000]);
  assert.ok(logs.some((l) => l.includes('[REDACTED]')));
  assert.equal(logs.some((l) => l.includes('secret_tok_999')), false);
});

const FOUR_BUSINESS_IDS = [
  'a9f33c31-19e9-49f2-8481-8f78509f0a06', // Earth Doesn't Apply
  '3a08be3b-9e34-4c10-ab4b-a79ddbc2b544', // Hasan Sharif Real Estate
  'e243557e-04e2-4628-b1f2-d17c82224804', // AI Survival Academy
  '0632851b-82ab-458c-9f71-d1d0b41d78f1', // True Color Printing
];

test('parseBusinessIds splits, trims, deduplicates, and prefers businessIds over businessId', () => {
  assert.deepEqual(
    parseBusinessIds({
      businessIds: ` ${FOUR_BUSINESS_IDS[0]} , ${FOUR_BUSINESS_IDS[1]}, ,${FOUR_BUSINESS_IDS[0]}, ${FOUR_BUSINESS_IDS[2]} , `,
      businessId: FOUR_BUSINESS_IDS[3],
    }),
    [FOUR_BUSINESS_IDS[0], FOUR_BUSINESS_IDS[1], FOUR_BUSINESS_IDS[2]],
  );
  assert.deepEqual(parseBusinessIds({ businessIds: FOUR_BUSINESS_IDS }), FOUR_BUSINESS_IDS);
  assert.deepEqual(
    parseBusinessIds({ businessIds: '  ,  ', businessId: ` ${FOUR_BUSINESS_IDS[3]} ` }),
    [FOUR_BUSINESS_IDS[3]],
  );
  assert.deepEqual(parseBusinessIds({}), []);
});

test('runDaemonLoop polls multiple businesses round-robin, drains queued jobs without starving, and advances past errors', async () => {
  // 1) Full idle sweep polls all 4 in order before sleeping once for intervalMs, then wraps to #1
  const idlePolled = [];
  const idleSleeps = [];
  const idleRes = await runDaemonLoop({
    serverUrl: 'https://zarastudio.hasansharif.ca',
    token: 'tok_multi_idle',
    businessIds: FOUR_BUSINESS_IDS,
    intervalMs: 1000,
    maxIterations: 5,
    memoryCheckFn: () => ({ ok: true }),
    syncVoicesFn: null,
    logFn: () => {},
    sleepFn: async (ms) => idleSleeps.push(ms),
    runOnceFn: async ({ businessId }) => {
      idlePolled.push(businessId);
      return { status: 'idle' };
    },
  });
  assert.equal(idleRes.iterations, 5);
  assert.deepEqual(idlePolled, [...FOUR_BUSINESS_IDS, FOUR_BUSINESS_IDS[0]]);
  assert.deepEqual(idleSleeps, [1000]);

  // 2) Multi-business queued jobs drain immediately with 0 sleeps and interleave fairly
  const queues = new Map([
    [FOUR_BUSINESS_IDS[0], 2],
    [FOUR_BUSINESS_IDS[1], 0],
    [FOUR_BUSINESS_IDS[2], 0],
    [FOUR_BUSINESS_IDS[3], 2],
  ]);
  const drainOrder = [];
  const drainSleeps = [];
  await runDaemonLoop({
    serverUrl: 'https://zarastudio.hasansharif.ca',
    token: 'tok_multi_drain',
    businessIds: FOUR_BUSINESS_IDS,
    intervalMs: 1000,
    maxIterations: 9,
    memoryCheckFn: () => ({ ok: true }),
    syncVoicesFn: null,
    logFn: () => {},
    sleepFn: async (ms) => drainSleeps.push(ms),
    runOnceFn: async ({ businessId }) => {
      drainOrder.push(businessId);
      const left = queues.get(businessId) || 0;
      if (left > 0) {
        queues.set(businessId, left - 1);
        return { status: 'completed' };
      }
      return { status: 'idle' };
    },
  });
  assert.deepEqual(drainOrder, [
    FOUR_BUSINESS_IDS[0],
    FOUR_BUSINESS_IDS[1],
    FOUR_BUSINESS_IDS[2],
    FOUR_BUSINESS_IDS[3],
    FOUR_BUSINESS_IDS[0],
    FOUR_BUSINESS_IDS[1],
    FOUR_BUSINESS_IDS[2],
    FOUR_BUSINESS_IDS[3],
    FOUR_BUSINESS_IDS[0],
  ]);
  assert.deepEqual(drainSleeps, []);

  // 3) Error on one business logs scrubbed error + businessId, backs off, and advances to next business
  const errPolled = [];
  const errSleeps = [];
  const errLogs = [];
  await runDaemonLoop({
    serverUrl: 'https://zarastudio.hasansharif.ca',
    token: 'tok_secret_err_123',
    businessIds: FOUR_BUSINESS_IDS,
    intervalMs: 500,
    maxBackoffMs: 2000,
    maxIterations: 3,
    memoryCheckFn: () => ({ ok: true }),
    syncVoicesFn: null,
    logFn: (m) => errLogs.push(m),
    sleepFn: async (ms) => errSleeps.push(ms),
    runOnceFn: async ({ businessId }) => {
      errPolled.push(businessId);
      if (businessId === FOUR_BUSINESS_IDS[1]) {
        throw new Error('claim failed with tok_secret_err_123');
      }
      return { status: 'idle' };
    },
  });
  assert.deepEqual(errPolled, [FOUR_BUSINESS_IDS[0], FOUR_BUSINESS_IDS[1], FOUR_BUSINESS_IDS[2]]);
  assert.deepEqual(errSleeps, [500]);
  assert.ok(errLogs.some((l) => l.includes(`business ${FOUR_BUSINESS_IDS[1]}`) && l.includes('[REDACTED]')));
  assert.equal(errLogs.some((l) => l.includes('tok_secret_err_123')), false);
});

test('daemon CLI polls ZARA_RUNNER_BUSINESS_IDS round-robin against local /runner/claim server', async () => {
  const claimedBusinessIds = [];
  let resolveEnoughClaims;
  const enoughClaims = new Promise((resolve) => {
    resolveEnoughClaims = resolve;
  });

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const ch of req) chunks.push(ch);
    const bodyText = Buffer.concat(chunks).toString('utf8');
    if (req.method === 'POST' && req.url === '/runner/claim') {
      const parsed = bodyText ? JSON.parse(bodyText) : {};
      claimedBusinessIds.push(parsed.businessId);
      if (claimedBusinessIds.length >= 5) {
        resolveEnoughClaims();
      }
      res.writeHead(204).end();
      return;
    }
    res.writeHead(404).end();
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const serverUrl = `http://127.0.0.1:${server.address().port}`;
  const secretToken = 'tok_local_e2e_test';

  let child;
  try {
    child = spawn(
      process.execPath,
      [join(REPO_ROOT, 'runner/daemon.mjs'), '--server', serverUrl, '--interval-ms', '50'],
      {
        env: {
          ...process.env,
          ZARA_RUNNER_TOKEN: secretToken,
          ZARA_RUNNER_BUSINESS_IDS: FOUR_BUSINESS_IDS.join(','),
          ZARA_RUNNER_BUSINESS_ID: 'legacy-single-id-should-be-ignored',
          ZARA_RUNNER_SKIP_VOICE_SYNC: '1',
          ZARA_RUNNER_MIN_FREE_PCT: '0',
          ZARA_RUNNER_MAX_SWAP_MB: '999999',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => {
      stdout += d.toString('utf8');
    });
    child.stderr.on('data', (d) => {
      stderr += d.toString('utf8');
    });

    await Promise.race([
      enoughClaims,
      new Promise((_, reject) => setTimeout(() => reject(new Error(`Timed out waiting for 5 claims. stderr=${stderr}`)), 5000)),
    ]);

    child.kill('SIGTERM');
    const exitCode = await Promise.race([
      new Promise((resolve) => child.once('exit', (code) => resolve(code))),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Timed out waiting for daemon exit')), 3000)),
    ]);

    assert.equal(exitCode, 0);
    assert.deepEqual(claimedBusinessIds.slice(0, 5), [...FOUR_BUSINESS_IDS, FOUR_BUSINESS_IDS[0]]);
    assert.ok(stdout.includes('round-robin 4 businesses:'));
    assert.ok(stdout.includes('[zara-daemon] Stopped cleanly.'));
    assert.equal(stdout.includes(secretToken), false);
    assert.equal(stderr.includes(secretToken), false);
  } finally {
    if (child && child.exitCode === null) {
      child.kill('SIGKILL');
    }
    server.close();
  }
});

test('runner keyMode=zara sets job proxy bases, never reads Keychain, and restores env after render', async () => {
  const storyboard = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-elevenlabs-v3.json'), 'utf8'));
  const styleProfile = JSON.parse(readFileSync(join(REPO_ROOT, 'presets/realtor-trust.json'), 'utf8'));
  const proxyToken = 'tok_job_proxy_secret_abcdef';
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    for await (const _ of req) {}
    const base = `http://127.0.0.1:${server.address().port}`;
    if (req.method === 'POST' && url.pathname === '/runner/claim') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        job_id: 'vjob_proxy_01',
        key_mode: 'zara',
        proxy_token: proxyToken,
        storyboard,
        style_profile: styleProfile,
        video_upload_url: `${base}/upload/video/upl_v`,
        cover_upload_url: `${base}/upload/cover/upl_c`,
        contact_sheet_upload_url: `${base}/upload/sheet/upl_s`,
      }));
      return;
    }
    if (req.method === 'PUT') {
      res.writeHead(200, { 'content-type': 'application/json', 'x-upload-id': 'upl_ok' });
      res.end(JSON.stringify({ upload_id: 'upl_ok' }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));

  let keychainCalled = false;
  let capturedEnv = null;
  const prevElBase = process.env.ELEVENLABS_API_BASE;
  const prevElKey = process.env.ELEVENLABS_API_KEY;
  try {
    const serverUrl = `http://127.0.0.1:${server.address().port}`;
    const res = await runOnce({
      serverUrl,
      token: 'zk_runner_scope_token_1234',
      keyMode: 'zara',
      heartbeatIntervalMs: 50,
      readSecretFn: () => {
        keychainCalled = true;
        return 'should-never-be-called';
      },
      renderFn: async (args) => {
        capturedEnv = {
          ELEVENLABS_API_BASE: process.env.ELEVENLABS_API_BASE,
          ELEVENLABS_API_KEY: process.env.ELEVENLABS_API_KEY,
          FAL_QUEUE_BASE: process.env.FAL_QUEUE_BASE,
          FAL_STORAGE_BASE: process.env.FAL_STORAGE_BASE,
          FAL_KEY: process.env.FAL_KEY,
        };
        return stubRender(args);
      },
      logFn: () => {},
    });
    assert.equal(res.status, 'completed');
    assert.equal(keychainCalled, false);
    assert.equal(capturedEnv.ELEVENLABS_API_BASE, `${serverUrl}/runner/jobs/vjob_proxy_01/proxy/elevenlabs/v1`);
    assert.equal(capturedEnv.ELEVENLABS_API_KEY, proxyToken);
    assert.equal(capturedEnv.FAL_QUEUE_BASE, `${serverUrl}/runner/jobs/vjob_proxy_01/proxy/fal/queue`);
    assert.equal(capturedEnv.FAL_KEY, proxyToken);
    // Env restored cleanly
    assert.equal(process.env.ELEVENLABS_API_BASE, prevElBase);
    assert.equal(process.env.ELEVENLABS_API_KEY, prevElKey);
  } finally {
    server.close();
  }
});

test('runner downloadClaimMedia verifies sha256, rejects tampered bytes with MEDIA_INTEGRITY, and attaches runtime paths', async () => {
  const payload = Buffer.from('fake-still-image-bytes');
  const goodSha = createHash('sha256').update(payload).digest('hex');
  const mediaServer = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'image/jpeg' });
    res.end(payload);
  });
  await new Promise((r) => mediaServer.listen(0, '127.0.0.1', r));

  try {
    const base = `http://127.0.0.1:${mediaServer.address().port}`;
    const jobDir = join(REPO_ROOT, '.tmp-media-test-' + Date.now());
    const downloaded = await downloadClaimMedia({
      media: [{ asset_id: 'ast_1', url: `${base}/scene1.jpg`, sha256: `sha256:${goodSha}`, scene_n: 1, role: 'still' }],
      jobDir,
      allowPrivateHosts: true,
    });
    assert.equal(downloaded.length, 1);
    assert.equal(downloaded[0].sha256, goodSha);

    const sb = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-elevenlabs-v3.json'), 'utf8'));
    const hydrated = applyDownloadedMediaToStoryboard(sb, downloaded);
    assert.equal(hydrated.scenes[0].background_image, downloaded[0].localPath);
    assert.equal(sb.scenes[0].background_image, undefined);

    await assert.rejects(
      () => downloadClaimMedia({
        media: [{ asset_id: 'ast_bad', url: `${base}/scene1.jpg`, sha256: '0'.repeat(64), scene_n: 1, role: 'still' }],
        jobDir,
        allowPrivateHosts: true,
      }),
      (err) => err?.code === 'MEDIA_INTEGRITY',
    );
    const { rmSync } = await import('node:fs');
    rmSync(jobDir, { recursive: true, force: true });
  } finally {
    mediaServer.close();
  }
});

test('checkMemoryHeadroom enforces 20% free / 4.5 GB swap floor and runDaemonLoop pauses cleanly', async () => {
  const darwinLowFree = checkMemoryHeadroom({
    platform: 'darwin',
    minFreePct: 20,
    maxSwapMb: 4608,
    spawnSyncFn: (cmd) => {
      if (cmd === 'memory_pressure') return { status: 0, stdout: 'System-wide memory free percentage: 18%\n', stderr: '' };
      return { status: 0, stdout: 'vm.swapusage: total = 4096.00M  used = 1024.00M  free = 3072.00M\n', stderr: '' };
    },
  });
  assert.equal(darwinLowFree.ok, false);
  assert.equal(darwinLowFree.freePct, 18);

  const darwinHighSwap = checkMemoryHeadroom({
    platform: 'darwin',
    minFreePct: 20,
    maxSwapMb: 4608,
    spawnSyncFn: (cmd) => {
      if (cmd === 'memory_pressure') return { status: 0, stdout: 'System-wide memory free percentage: 35%\n', stderr: '' };
      return { status: 0, stdout: 'vm.swapusage: total = 6144.00M  used = 5120.00M  free = 1024.00M\n', stderr: '' };
    },
  });
  assert.equal(darwinHighSwap.ok, false);
  assert.equal(darwinHighSwap.swapUsedMb, 5120);

  const linuxOk = checkMemoryHeadroom({
    platform: 'linux',
    minFreePct: 20,
    maxSwapMb: 4608,
    readFileSyncFn: () => 'MemTotal: 8000000 kB\nMemAvailable: 3200000 kB\nSwapTotal: 2000000 kB\nSwapFree: 1500000 kB\n',
  });
  assert.equal(linuxOk.ok, true);
  assert.equal(linuxOk.freePct, 40);

  const logs = [];
  let claims = 0;
  let checks = 0;
  await runDaemonLoop({
    serverUrl: 'http://127.0.0.1:9999',
    token: 'tok_mem_test',
    businessIds: ['biz-1'],
    maxIterations: 3,
    memoryCheckFn: () => {
      checks++;
      if (checks <= 2) return { ok: false, freePct: 14, swapUsedMb: 5000, reason: 'free memory 14% below floor 20%' };
      return { ok: true, freePct: 32, swapUsedMb: 1200, reason: null };
    },
    syncVoicesFn: null,
    runOnceFn: async () => {
      claims++;
      return { status: 'idle' };
    },
    sleepFn: async () => {},
    logFn: (m) => logs.push(m),
  });
  assert.equal(claims, 1);
  // Logged pause transition only once across two paused iterations
  assert.equal(logs.filter((l) => l.includes('Pausing claim')).length, 1);
  assert.equal(logs.filter((l) => l.includes('RAM headroom restored')).length, 1);
});

test('syncVoicesToServer fetches ElevenLabs v2 voices (with v1 fallback) and posts safe fields without secrets', async () => {
  const syncedPayloads = [];
  const fakeKey = 'xi-secret-voice-sync-key-1234';
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null;
    if (req.method === 'GET' && url.pathname === '/v2/voices') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        voices: [
          { voice_id: 'v_1', name: 'Hasan Clone', category: 'cloned', preview_url: 'https://cdn.example/v1.mp3', labels: { accent: 'canadian' } },
        ],
        has_more: false,
      }));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/runner/voices/sync') {
      syncedPayloads.push(body);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));

  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const result = await syncVoicesToServer({
      serverUrl: base,
      token: 'zk_test_sync_token_9999',
      businessIds: ['biz-a', 'biz-b'],
      apiKey: fakeKey,
      apiBase: `${base}/v1`,
      logFn: () => {},
    });
    assert.equal(result.synced, 2);
    assert.equal(result.voicesCount, 1);
    assert.equal(syncedPayloads.length, 2);
    assert.equal(JSON.stringify(syncedPayloads).includes(fakeKey), false);
    assert.deepEqual(Object.keys(syncedPayloads[0].voices[0]).sort(), ['category', 'labels', 'name', 'preview_url', 'voice_id']);
  } finally {
    server.close();
  }
});

function createAvatarClaimServer({ storyboard, styleProfile, media = [], mediaBytes = Buffer.from('fake-heygen-avatar-mp4-bytes') }) {
  const failures = [];
  const completions = [];
  const heartbeats = [];
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const chunks = [];
    for await (const ch of req) chunks.push(ch);
    const rawBody = Buffer.concat(chunks);
    const base = `http://127.0.0.1:${server.address().port}`;
    if (req.method === 'POST' && url.pathname === '/runner/claim') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        job_id: 'vjob_avatar_01',
        storyboard,
        style_profile: styleProfile,
        media: media.map((m) => ({ ...m, url: `${base}${m.path}` })),
        video_upload_url: `${base}/upload/video/upl_v`,
        cover_upload_url: `${base}/upload/cover/upl_c`,
        contact_sheet_upload_url: `${base}/upload/sheet/upl_s`,
      }));
      return;
    }
    if (req.method === 'GET' && url.pathname.startsWith('/media/')) {
      res.writeHead(200, { 'content-type': 'video/mp4' });
      res.end(mediaBytes);
      return;
    }
    if (req.method === 'PUT') {
      res.writeHead(200, { 'content-type': 'application/json', 'x-upload-id': url.pathname.split('/').pop() });
      res.end('{}');
      return;
    }
    if (/\/heartbeat$/.test(url.pathname)) heartbeats.push(JSON.parse(rawBody.toString('utf8')));
    if (/\/complete$/.test(url.pathname)) completions.push(JSON.parse(rawBody.toString('utf8')));
    if (/\/fail$/.test(url.pathname)) failures.push(JSON.parse(rawBody.toString('utf8')));
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  });
  return { server, failures, completions, heartbeats, mediaBytes };
}

test('runner hydrates claim.media avatar role into avatar_video_path and hands the avatar storyboard to the renderer', async () => {
  const base = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-elevenlabs-v3.json'), 'utf8'));
  const styleProfile = JSON.parse(readFileSync(join(REPO_ROOT, 'presets/realtor-trust.json'), 'utf8'));
  const storyboard = {
    ...base,
    mode: 'avatar',
    voice: { provider: 'kokoro', voice_id: 'af_heart', draft: true },
    audio: undefined,
    character: { name: 'Hasan', provider: 'heygen', heygen_avatar_id: 'av_twin', likeness_confirmed: true },
    scenes: [
      { ...base.scenes[0], media: { kind: 'avatar', layout: 'full' } },
      { ...base.scenes[1], media: { kind: 'still', layout: 'pip' } },
    ],
  };
  delete storyboard.audio;
  assert.deepEqual(validateStoryboardContract(storyboard), []);
  const mediaBytes = Buffer.from('heygen-twin-master-bytes-0001');
  const sha = createHash('sha256').update(mediaBytes).digest('hex');
  const mock = createAvatarClaimServer({
    storyboard,
    styleProfile,
    mediaBytes,
    media: [
      { asset_id: 'ast_avatar_master', path: '/media/avatar.mp4', scene_n: 0, role: 'avatar', sha256: `sha256:${sha}` },
      { asset_id: 'ast_broll_still', path: '/media/broll.jpg', scene_n: 2, role: 'still' },
    ],
  });
  await new Promise((r) => mock.server.listen(0, '127.0.0.1', r));

  let seen = null;
  let avatarBytesAtRender = null;
  const logs = [];
  try {
    const res = await runOnce({
      serverUrl: `http://127.0.0.1:${mock.server.address().port}`,
      token: 'tok_avatar_runner_123456',
      heartbeatIntervalMs: 50,
      readSecretFn: () => null,
      renderFn: (args) => {
        seen = args.storyboard;
        avatarBytesAtRender = readFileSync(args.storyboard.avatar_video_path);
        return stubRender(args);
      },
      logFn: (m) => logs.push(m),
    });
    assert.equal(res.status, 'completed');
    assert.equal(seen.mode, 'avatar');
    assert.ok(seen.avatar_video_path.endsWith('s0-avatar-ast_avatar_master.mp4'));
    assert.equal(avatarBytesAtRender.equals(mediaBytes), true);
    assert.equal(seen.scenes[0].video_clip, undefined);
    assert.ok(seen.scenes[1].background_image.endsWith('s2-still-ast_broll_still.mp4'));
    assert.equal(storyboard.avatar_video_path, undefined, 'original claim storyboard must not be mutated');
    assert.ok(logs.some((l) => /Avatar A-roll job vjob_avatar_01: provider=heygen, avatar scenes=2, B-roll scenes=0/.test(l)));
    assert.equal(mock.completions.length, 1);
    assert.equal(mock.failures.length, 0);
  } finally {
    mock.server.close();
  }
});

test('runner fails heygen avatar jobs with AVATAR_MEDIA_MISSING before voicing or rendering when the master clip is absent', async () => {
  const base = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-elevenlabs-v3.json'), 'utf8'));
  const styleProfile = JSON.parse(readFileSync(join(REPO_ROOT, 'presets/realtor-trust.json'), 'utf8'));
  const storyboard = {
    ...base,
    mode: 'avatar',
    character: { name: 'Hasan', provider: 'heygen', heygen_avatar_id: 'av_twin', likeness_confirmed: true },
  };
  const mock = createAvatarClaimServer({ storyboard, styleProfile, media: [] });
  await new Promise((r) => mock.server.listen(0, '127.0.0.1', r));
  let renderCalled = false;
  let keychainCalled = false;
  try {
    const res = await runOnce({
      serverUrl: `http://127.0.0.1:${mock.server.address().port}`,
      token: 'tok_avatar_runner_fail_123',
      heartbeatIntervalMs: 50,
      readSecretFn: () => {
        keychainCalled = true;
        return 'xi-should-not-be-read';
      },
      renderFn: (args) => {
        renderCalled = true;
        return stubRender(args);
      },
      logFn: () => {},
    });
    assert.equal(res.status, 'failed');
    assert.equal(res.code, 'AVATAR_MEDIA_MISSING');
    assert.equal(renderCalled, false);
    assert.equal(keychainCalled, false);
    assert.equal(mock.failures.length, 1);
    assert.equal(mock.failures[0].code, 'AVATAR_MEDIA_MISSING');
    assert.ok(/HeyGen avatar MP4/.test(mock.failures[0].message));
    assert.equal(mock.heartbeats.some((h) => h.state === 'voicing'), false);
  } finally {
    mock.server.close();
  }

  // Pure helper coverage: fal provider accepts an avatar-scene video_clip; non-avatar modes are untouched.
  assert.deepEqual(assertAvatarMediaReady({ ...base, mode: 'story' }), { required: false, provider: null, avatarScenes: 0 });
  const falReady = assertAvatarMediaReady({
    ...base,
    mode: 'avatar',
    character: { name: 'Hasan', provider: 'fal', ref_asset_ids: ['ast_1'] },
    scenes: [{ ...base.scenes[0], media: { kind: 'avatar', layout: 'full' }, video_clip: '/tmp/base-avatar.mp4' }],
  });
  assert.equal(falReady.required, true);
  assert.equal(falReady.provider, 'fal');
  assert.equal(falReady.avatarScenes, 1);
  assert.throws(
    () => assertAvatarMediaReady({ ...base, mode: 'avatar', character: { name: 'Hasan', provider: 'fal', ref_asset_ids: ['ast_1'] } }),
    (err) => err?.code === 'AVATAR_MEDIA_MISSING' && /fal lipsync/.test(err.message),
  );
  const masterOnly = assertAvatarMediaReady({ ...base, mode: 'avatar', avatar_video_path: '/tmp/master.mp4' });
  assert.equal(masterOnly.required, true);
  assert.equal(masterOnly.provider, null);
});

test('downloadPipVideos fetches each unique pip_video_url once, names files per scene, and wires scene.pip_video without clobbering local clips', async () => {
  const pipBytes = Buffer.from('fake-pip-talking-head-mp4-0001');
  const sceneBytes = Buffer.from('fake-scene-two-pip-mp4-0002');
  const requests = [];
  const mediaServer = http.createServer((req, res) => {
    requests.push({ url: req.url, auth: req.headers.authorization || null });
    if (req.url.endsWith('/missing.mp4')) {
      res.writeHead(404);
      res.end('nope');
      return;
    }
    res.writeHead(200, { 'content-type': 'video/mp4' });
    res.end(req.url.includes('scene-two') ? sceneBytes : pipBytes);
  });
  await new Promise((r) => mediaServer.listen(0, '127.0.0.1', r));
  const { rmSync, existsSync } = await import('node:fs');
  const jobDir = join(REPO_ROOT, '.tmp-pip-test-' + Date.now());

  try {
    const base = `http://127.0.0.1:${mediaServer.address().port}`;
    const sb = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-elevenlabs-v3.json'), 'utf8'));
    const globalUrl = `${base}/runner/jobs/vjob_pip_01/media/pip.mp4`;
    const sceneUrl = `${base}/public/scene-two.mp4`;
    const storyboard = {
      ...sb,
      pip_video_url: globalUrl,
      pip_lipsync: true,
      scenes: [
        { ...sb.scenes[0] },
        { ...sb.scenes[1], pip_video_url: sceneUrl },
        { ...sb.scenes[2], pip_video: '/tmp/already-local-pip.mp4', pip_video_url: sceneUrl },
      ],
    };

    const plan = collectPipVideoUrls(storyboard);
    assert.equal(plan.globalUrl, globalUrl);
    assert.deepEqual([...plan.sceneUrls.entries()], [[2, sceneUrl], [3, sceneUrl]]);
    assert.deepEqual(plan.uniqueUrls, [globalUrl, sceneUrl]);

    const logs = [];
    const { storyboard: hydrated, downloaded } = await downloadPipVideos({
      storyboard,
      jobDir,
      token: 'tok_pip_runner_123456',
      serverOrigin: base,
      allowPrivateHosts: true,
      logFn: (m) => logs.push(m),
    });
    assert.equal(downloaded.length, 2, 'two unique URLs, one download each');
    assert.equal(requests.length, 2);
    assert.equal(requests.find((r) => r.url.includes('/runner/jobs/')).auth, 'Bearer tok_pip_runner_123456', 'runner-hosted URL gets the bearer token');
    assert.equal(requests.find((r) => r.url.includes('/public/')).auth, null, 'public URL gets no token');

    assert.ok(hydrated.scenes[0].pip_video.endsWith(join('media', 'pip-source.mp4')));
    assert.ok(hydrated.scenes[1].pip_video.endsWith(join('media', 'scene-2-pip.mp4')));
    assert.equal(hydrated.scenes[2].pip_video, '/tmp/already-local-pip.mp4', 'existing local pip_video wins');
    assert.equal(readFileSync(hydrated.scenes[0].pip_video).equals(pipBytes), true);
    assert.equal(readFileSync(hydrated.scenes[1].pip_video).equals(sceneBytes), true);
    assert.equal(hydrated.pip_lipsync, true);
    assert.equal(storyboard.scenes[0].pip_video, undefined, 'claim storyboard must not be mutated');
    assert.equal(storyboard.scenes[1].pip_video, undefined);
    assert.ok(logs.some((l) => /Downloaded 2 pip_video_url clip\(s\)/.test(l) && /wired pip_video on 2 scene\(s\)/.test(l)));

    // character.pip_video_url is the second accepted global location.
    const viaCharacter = collectPipVideoUrls({ character: { name: 'Hasan', provider: 'fal', pip_video_url: globalUrl }, scenes: [{ n: 1 }] });
    assert.equal(viaCharacter.globalUrl, globalUrl);
    // Non-http values and missing fields are ignored instead of downloaded.
    assert.deepEqual(collectPipVideoUrls({ pip_video_url: '/local/path.mp4', scenes: [{ n: 1, pip_video_url: 'file:///x.mp4' }] }).uniqueUrls, []);
    const untouched = await downloadPipVideos({ storyboard: sb, jobDir });
    assert.equal(untouched.storyboard, sb, 'no pip URLs returns the same storyboard object');
    assert.deepEqual(untouched.downloaded, []);

    await assert.rejects(
      () => downloadPipVideos({ storyboard: { ...sb, pip_video_url: `${base}/public/missing.mp4` }, jobDir, allowPrivateHosts: true }),
      (err) => err?.code === 'PIP_DOWNLOAD_FAILED' && /HTTP 404/.test(err.message),
    );
    await assert.rejects(
      () => downloadPipVideos({ storyboard: { ...sb, pip_video_url: `${base}/public/big.mp4` }, jobDir, allowPrivateHosts: true, maxTotalBytes: 8 }),
      (err) => err?.code === 'MEDIA_TOO_LARGE',
    );
    assert.equal(existsSync(join(jobDir, 'media', 'pip-source.mp4')), true);
  } finally {
    mediaServer.close();
    rmSync(jobDir, { recursive: true, force: true });
  }
});

test('runner downloads storyboard.pip_video_url hands-free, wires scene.pip_video, and loads FAL_KEY before the lipsync render', async () => {
  const base = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-elevenlabs-v3.json'), 'utf8'));
  const styleProfile = JSON.parse(readFileSync(join(REPO_ROOT, 'presets/realtor-trust.json'), 'utf8'));
  const storyboard = {
    ...base,
    voice: { provider: 'kokoro', voice_id: 'af_heart', draft: true },
    pip_lipsync: true,
    scenes: base.scenes.map((s) => ({ ...s })),
  };
  delete storyboard.audio;
  assert.deepEqual(validateStoryboardContract(storyboard), []);
  const pipBytes = Buffer.from('hands-free-pip-source-mp4-bytes-0001');
  const mock = createAvatarClaimServer({ storyboard, styleProfile, media: [], mediaBytes: pipBytes });
  await new Promise((r) => mock.server.listen(0, '127.0.0.1', r));
  // The mock claim handler serves this storyboard object by reference, so the URL can be filled in once the port is known.
  storyboard.pip_video_url = `http://127.0.0.1:${mock.server.address().port}/media/pip-source.mp4`;

  let seen = null;
  let falKeyAtRender = null;
  let pipBytesAtRender = null;
  const falKeyBefore = process.env.FAL_KEY;
  const secretsRead = [];
  const logs = [];
  try {
    const res = await runOnce({
      serverUrl: `http://127.0.0.1:${mock.server.address().port}`,
      token: 'tok_pip_runner_abcdef',
      heartbeatIntervalMs: 50,
      readSecretFn: (service) => {
        secretsRead.push(service);
        return service === 'fal-api' ? 'fal-key-test-0001' : null;
      },
      renderFn: (args) => {
        seen = args.storyboard;
        falKeyAtRender = process.env.FAL_KEY;
        pipBytesAtRender = readFileSync(args.storyboard.scenes[0].pip_video);
        return stubRender(args);
      },
      logFn: (m) => logs.push(m),
    });
    assert.equal(res.status, 'completed', JSON.stringify(res));
    assert.deepEqual(secretsRead, ['fal-api'], 'pip_lipsync pulls only the fal key');
    assert.equal(falKeyAtRender, 'fal-key-test-0001');
    assert.equal(process.env.FAL_KEY, falKeyBefore, 'FAL_KEY restored after the job');
    assert.equal(seen.pip_lipsync, true);
    assert.equal(seen.scenes.length, 3);
    for (const scene of seen.scenes) {
      assert.ok(scene.pip_video.endsWith(join('media', 'pip-source.mp4')), `scene ${scene.n} pip_video wired`);
    }
    assert.equal(pipBytesAtRender.equals(pipBytes), true);
    assert.equal(storyboard.scenes[0].pip_video, undefined, 'claim storyboard not mutated');
    assert.ok(logs.some((l) => /Downloaded 1 pip_video_url clip\(s\)/.test(l) && /wired pip_video on 3 scene\(s\)/.test(l)));
    assert.equal(mock.completions.length, 1);
    assert.equal(mock.failures.length, 0);
  } finally {
    mock.server.close();
  }
});

test('SSRF protection blocks loopback, RFC1918, metadata, IPv6, credentials, and unsafe redirects', async () => {
  const blockedUrls = [
    'file:///etc/passwd',
    'ftp://example.com/a.mp4',
    'https://user:pass@cdn.example.com/a.mp4',
    'http://localhost/a.mp4',
    'http://sub.localhost/a.mp4',
    'http://127.0.0.1/a.mp4',
    'http://127.255.0.1/a.mp4',
    'http://0.0.0.0/a.mp4',
    'http://10.0.0.1/a.mp4',
    'http://172.16.0.1/a.mp4',
    'http://172.31.255.254/a.mp4',
    'http://192.168.1.10/a.mp4',
    'http://169.254.169.254/latest/meta-data/',
    'http://metadata.google.internal/computeMetadata/v1/',
    'http://[::1]/a.mp4',
    'http://[fe80::1]/a.mp4',
    'http://[fc00::1]/a.mp4',
    'http://[::ffff:127.0.0.1]/a.mp4',
    'http://[::ffff:169.254.169.254]/a.mp4',
  ];
  for (const url of blockedUrls) {
    assert.throws(() => validateRemoteUrl(url), (err) => err?.code === 'MEDIA_URL_BLOCKED', `expected block for ${url}`);
  }
  assert.equal(validateRemoteUrl('https://cdn.example.com/video.mp4').hostname, 'cdn.example.com');

  const jobDir = join(REPO_ROOT, '.tmp-ssrf-test-' + Date.now());
  const { rmSync } = await import('node:fs');
  try {
    await assert.rejects(
      () => downloadClaimMedia({
        media: [{ asset_id: 'a1', url: 'http://169.254.169.254/latest/meta-data/', scene_n: 1, role: 'still' }],
        jobDir,
        fetchFn: () => { throw new Error('must not fetch blocked URL'); },
      }),
      (err) => err?.code === 'MEDIA_URL_BLOCKED',
    );

    const sb = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-elevenlabs-v3.json'), 'utf8'));
    await assert.rejects(
      () => downloadPipVideos({
        storyboard: { ...sb, pip_video_url: 'http://127.0.0.1:8080/secret.mp4' },
        jobDir,
        fetchFn: () => { throw new Error('must not fetch blocked PiP URL'); },
      }),
      (err) => err?.code === 'PIP_URL_BLOCKED',
    );

    // Redirect from public URL to metadata IP must be blocked before second fetch
    const fetched = [];
    await assert.rejects(
      () => downloadClaimMedia({
        media: [{ asset_id: 'redir', url: 'https://cdn.example.com/start.mp4', scene_n: 1, role: 'footage' }],
        jobDir,
        fetchFn: async (url, init) => {
          fetched.push({ url, redirect: init.redirect });
          return new Response('', { status: 302, headers: { location: 'http://169.254.169.254/latest' } });
        },
      }),
      (err) => err?.code === 'MEDIA_URL_BLOCKED',
    );
    assert.equal(fetched.length, 1);
    assert.equal(fetched[0].redirect, 'manual');

    // Exceeding max redirect hops fails closed
    await assert.rejects(
      () => downloadClaimMedia({
        media: [{ asset_id: 'loop', url: 'https://cdn.example.com/0.mp4', scene_n: 1, role: 'footage' }],
        jobDir,
        fetchFn: async (url) => new Response('', { status: 302, headers: { location: `${url}?next=1` } }),
      }),
      (err) => err?.code === 'MEDIA_URL_BLOCKED' && /redirect hops/i.test(err.message),
    );
  } finally {
    rmSync(jobDir, { recursive: true, force: true });
  }
});

test('origin-scoped Bearer auth never leaks token to external /runner/jobs/ URLs or cross-origin redirects', async () => {
  const seenHeaders = [];
  const jobDir = join(REPO_ROOT, '.tmp-auth-scope-' + Date.now());
  const { rmSync } = await import('node:fs');
  try {
    await downloadClaimMedia({
      media: [
        { asset_id: 'ext', url: 'https://evil.example/runner/jobs/vjob_1/media/clip.mp4', scene_n: 1, role: 'footage' },
        { asset_id: 'own', url: 'https://api.zara.example/runner/jobs/vjob_1/media/clip.mp4', scene_n: 2, role: 'footage' },
      ],
      jobDir,
      token: 'tok_secret_runner_999',
      serverOrigin: 'https://api.zara.example',
      fetchFn: async (url, init) => {
        seenHeaders.push({ url, auth: init.headers?.authorization || null });
        if (url.startsWith('https://api.zara.example/')) {
          return new Response('', { status: 302, headers: { location: 'https://cdn.zara.example/runner/jobs/vjob_1/final.mp4' } });
        }
        return new Response(Buffer.from('mp4-bytes'), { status: 200, headers: { 'content-type': 'video/mp4' } });
      },
    });
    assert.equal(seenHeaders[0].auth, null, 'external /runner/jobs/ URL must not receive Bearer token');
    assert.equal(seenHeaders[1].auth, 'Bearer tok_secret_runner_999', 'same-origin /runner/jobs/ URL receives Bearer token');
    assert.equal(seenHeaders[2].auth, null, 'cross-origin redirect strips Bearer token');
  } finally {
    rmSync(jobDir, { recursive: true, force: true });
  }
});

test('path traversal, extension allowlist, Content-Length pre-check, timeout, and partial batch cleanup', async () => {
  const jobDir = join(REPO_ROOT, '.tmp-media-hardening-' + Date.now());
  const { existsSync, readdirSync, rmSync } = await import('node:fs');
  try {
    // Disallowed extension (.sh) falls back to safe extension
    const downloaded = await downloadClaimMedia({
      media: [{ asset_id: '../../evil', url: 'https://cdn.example.com/payload.sh', scene_n: 1, role: '../still' }],
      jobDir,
      fetchFn: async () => new Response(Buffer.from('ok'), { status: 200 }),
    });
    assert.ok(downloaded[0].localPath.endsWith('.mp4'));
    assert.ok(!downloaded[0].localPath.includes('..'));

    // Invalid scene_n rejected
    await assert.rejects(
      () => downloadClaimMedia({
        media: [{ asset_id: 'bad_n', url: 'https://cdn.example.com/a.mp4', scene_n: -1, role: 'footage' }],
        jobDir,
        fetchFn: async () => new Response(Buffer.from('ok'), { status: 200 }),
      }),
      (err) => err?.code === 'MEDIA_INVALID',
    );

    // Content-Length pre-check rejects before reading body
    let bodyRead = false;
    await assert.rejects(
      () => downloadClaimMedia({
        media: [{ asset_id: 'big', url: 'https://cdn.example.com/huge.mp4', scene_n: 1, role: 'footage' }],
        jobDir,
        maxTotalBytes: 100,
        fetchFn: async () => ({
          ok: true,
          status: 200,
          headers: new Headers({ 'content-length': '500', 'content-type': 'video/mp4' }),
          arrayBuffer: async () => { bodyRead = true; return new ArrayBuffer(500); },
        }),
      }),
      (err) => err?.code === 'MEDIA_TOO_LARGE',
    );
    assert.equal(bodyRead, false);

    // Timeout signal forwarded
    let sawSignal = false;
    await assert.rejects(
      () => downloadClaimMedia({
        media: [{ asset_id: 'slow', url: 'https://cdn.example.com/slow.mp4', scene_n: 1, role: 'footage' }],
        jobDir,
        timeoutMs: 20,
        fetchFn: async (_url, init) => {
          sawSignal = Boolean(init.signal);
          await new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted'))));
        },
      }),
      /aborted/,
    );
    assert.equal(sawSignal, true);

    // Mid-batch failure cleans up files written in that batch
    const batchDir = join(jobDir, 'batch');
    await assert.rejects(
      () => downloadClaimMedia({
        media: [
          { asset_id: 'first_ok', url: 'https://cdn.example.com/1.mp4', scene_n: 1, role: 'footage' },
          { asset_id: 'second_fail', url: 'https://cdn.example.com/2.mp4', scene_n: 2, role: 'footage' },
        ],
        jobDir: batchDir,
        fetchFn: async (url) => url.endsWith('1.mp4')
          ? new Response(Buffer.from('ok'), { status: 200, headers: { 'content-type': 'video/mp4' } })
          : new Response('err', { status: 500 }),
      }),
      (err) => err?.code === 'MEDIA_DOWNLOAD_FAILED',
    );
    const remaining = existsSync(join(batchDir, 'media')) ? readdirSync(join(batchDir, 'media')) : [];
    assert.deepEqual(remaining, [], 'partial batch files must be cleaned up on failure');
  } finally {
    rmSync(jobDir, { recursive: true, force: true });
  }
});

test('isValidKeychainService, readKeychainSecret, and scrubSecrets handle edge cases', () => {
  assert.equal(isValidKeychainService('elevenlabs-api'), true);
  assert.equal(isValidKeychainService('-flag'), false);
  assert.equal(isValidKeychainService('bad/service'), false);
  assert.equal(isValidKeychainService('has space'), false);
  assert.equal(isValidKeychainService(''), false);

  let spawned = false;
  assert.equal(readKeychainSecret('-malicious', {
    platform: 'darwin',
    spawnSyncFn: () => { spawned = true; return { status: 0, stdout: 'nope' }; },
  }), null);
  assert.equal(spawned, false, 'invalid service name must never invoke security CLI');

  const raw = 'https://user:p@ss@host.example/a?X-Amz-Signature=deadbeef&token=abc123 ' +
    'sk-proj-1234567890abcdef el_1234567890abcdef fal_1234567890abcdef ' +
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.signature123 ' +
    'Authorization: Basic dXNlcjpwYXNzMTIzNDU2';
  const scrubbed = scrubSecrets(raw, ['short', 'super_secret_value', 'super_secret']);
  assert.ok(!scrubbed.includes('p@ss'));
  assert.ok(!scrubbed.includes('deadbeef'));
  assert.ok(!scrubbed.includes('abc123'));
  assert.ok(!scrubbed.includes('sk-proj-1234567890abcdef'));
  assert.ok(!scrubbed.includes('el_1234567890abcdef'));
  assert.ok(!scrubbed.includes('fal_1234567890abcdef'));
  assert.ok(!scrubbed.includes('eyJhbGciOiJIUzI1NiJ9'));
  assert.ok(!scrubbed.includes('dXNlcjpwYXNzMTIzNDU2'));
});

test('checkMemoryHeadroom fails closed on malformed or failing probes without NaN', () => {
  const darwinThrow = checkMemoryHeadroom({
    platform: 'darwin',
    spawnSyncFn: () => { throw new Error('exec failed'); },
  });
  assert.equal(darwinThrow.ok, false);
  assert.equal(Number.isNaN(darwinThrow.freePct), false);

  const darwinBadOut = checkMemoryHeadroom({
    platform: 'darwin',
    spawnSyncFn: () => ({ status: 0, stdout: 'garbage output', stderr: '' }),
  });
  assert.equal(darwinBadOut.ok, false);

  const linuxMissing = checkMemoryHeadroom({
    platform: 'linux',
    readFileSyncFn: () => { throw new Error('ENOENT'); },
  });
  assert.equal(linuxMissing.ok, false);

  const linuxZeroTotal = checkMemoryHeadroom({
    platform: 'linux',
    readFileSyncFn: () => 'MemTotal: 0 kB\nMemAvailable: 0 kB\n',
  });
  assert.equal(linuxZeroTotal.ok, false);
  assert.equal(Number.isNaN(linuxZeroTotal.freePct), false);
});

test('runOnce rejects an unsafe job_id from the claim before touching disk', async () => {
  for (const job_id of ['../../escape', '/abs/path', '..', '', 'a/b', undefined]) {
    let renderCalled = false;
    const fetchFn = async () => ({
      ok: true,
      status: 200,
      json: async () => ({ job_id, storyboard: {}, style_profile: {} }),
    });
    await assert.rejects(
      () => runOnce({
        serverUrl: 'https://api.zara.example',
        token: 'tok_runner_test_123456',
        workRoot: join(REPO_ROOT, '.tmp-jobid-test-never-created'),
        renderFn: () => { renderCalled = true; },
        fetchFn,
        logFn: () => {},
      }),
      (err) => err?.code === 'INVALID_JOB_ID',
      `expected INVALID_JOB_ID for ${JSON.stringify(job_id)}`,
    );
    assert.equal(renderCalled, false);
  }
});

function createWildcardServer({ storyboard, styleProfile, claimedBusinessId, includeBusinessId = true }) {
  const claims = [];
  const heartbeats = [];
  const uploads = [];
  const completions = [];
  const failures = [];
  let queued = true;

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const chunks = [];
    for await (const ch of req) chunks.push(ch);
    const rawBody = Buffer.concat(chunks);
    const jsonBody = () => JSON.parse(rawBody.toString('utf8') || '{}');
    const ok = (payload) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(payload));
    };

    if (req.method === 'POST' && url.pathname === '/runner/claim') {
      claims.push(jsonBody());
      if (!queued) {
        res.writeHead(204).end();
        return;
      }
      queued = false;
      const base = `http://127.0.0.1:${server.address().port}`;
      const biz = encodeURIComponent(claimedBusinessId);
      ok({
        job_id: 'vjob_wild_001',
        ...(includeBusinessId ? { business_id: claimedBusinessId } : {}),
        storyboard,
        style_profile: styleProfile,
        video_upload_url: `${base}/runner/jobs/vjob_wild_001/upload/video?businessId=${biz}`,
        cover_upload_url: `${base}/runner/jobs/vjob_wild_001/upload/cover?businessId=${biz}`,
        contact_sheet_upload_url: `${base}/runner/jobs/vjob_wild_001/upload/contact_sheet?businessId=${biz}`,
      });
      return;
    }
    if (req.method === 'POST' && /\/heartbeat$/.test(url.pathname)) {
      heartbeats.push(jsonBody());
      ok({ ok: true });
      return;
    }
    const upMatch = /^\/runner\/jobs\/[^/]+\/upload\/([a-z_]+)$/.exec(url.pathname);
    if (req.method === 'PUT' && upMatch) {
      uploads.push({ kind: upMatch[1], businessId: url.searchParams.get('businessId') });
      ok({ upload_id: `upl_${upMatch[1]}` });
      return;
    }
    if (req.method === 'POST' && /\/complete$/.test(url.pathname)) {
      completions.push(jsonBody());
      ok({ ok: true });
      return;
    }
    if (req.method === 'POST' && /\/fail$/.test(url.pathname)) {
      failures.push(jsonBody());
      ok({ ok: true });
      return;
    }
    res.writeHead(404).end();
  });

  return { server, claims, heartbeats, uploads, completions, failures };
}

test('runner wildcard claim sends businessId "*" and routes heartbeat, uploads, complete and fail by the claimed business_id', async () => {
  const storyboard = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-saskatoon-faceless.json'), 'utf8'));
  const styleProfile = JSON.parse(readFileSync(join(REPO_ROOT, 'presets/realtor-trust.json'), 'utf8'));
  const claimedBusinessId = FOUR_BUSINESS_IDS[3];

  // 1) Happy path: every follow-up call carries the real claimed business, never "*".
  const mock = createWildcardServer({ storyboard, styleProfile, claimedBusinessId });
  await new Promise((r) => mock.server.listen(0, '127.0.0.1', r));
  try {
    const serverUrl = `http://127.0.0.1:${mock.server.address().port}`;
    const res = await runOnce({
      serverUrl,
      token: 'tok_runner_wild_123456',
      businessId: '*',
      heartbeatIntervalMs: 50,
      renderFn: stubRender,
      logFn: () => {},
    });
    assert.equal(res.status, 'completed');
    assert.equal(res.business_id, claimedBusinessId);
    assert.equal(mock.claims.length, 1);
    assert.equal(mock.claims[0].businessId, '*');
    assert.ok(mock.heartbeats.length >= 3);
    for (const hb of mock.heartbeats) assert.equal(hb.businessId, claimedBusinessId);
    assert.deepEqual(mock.uploads.map((u) => u.kind).sort(), ['contact_sheet', 'cover', 'video']);
    for (const up of mock.uploads) assert.equal(up.businessId, claimedBusinessId);
    assert.equal(mock.completions.length, 1);
    assert.equal(mock.completions[0].businessId, claimedBusinessId);
    assert.equal(mock.completions[0].asset_upload_id, 'upl_video');

    // Queue is empty now: the next wildcard poll is a clean idle.
    const idle = await runOnce({ serverUrl, token: 'tok_runner_wild_123456', businessId: '*', renderFn: stubRender, logFn: () => {} });
    assert.deepEqual(idle, { status: 'idle' });
    assert.equal(mock.claims[1].businessId, '*');
  } finally {
    mock.server.close();
  }

  // 2) Failure path: /fail is posted for the claimed business too.
  const failing = createWildcardServer({ storyboard, styleProfile, claimedBusinessId });
  await new Promise((r) => failing.server.listen(0, '127.0.0.1', r));
  try {
    const res = await runOnce({
      serverUrl: `http://127.0.0.1:${failing.server.address().port}`,
      token: 'tok_runner_wild_123456',
      businessId: '*',
      heartbeatIntervalMs: 50,
      renderFn: async () => {
        throw new Error('render exploded');
      },
      logFn: () => {},
    });
    assert.equal(res.status, 'failed');
    assert.equal(res.business_id, claimedBusinessId);
    assert.equal(failing.failures.length, 1);
    assert.equal(failing.failures[0].businessId, claimedBusinessId);
    for (const hb of failing.heartbeats) assert.equal(hb.businessId, claimedBusinessId);
  } finally {
    failing.server.close();
  }

  // 3) An older server that omits business_id and a storyboard without one: refuse loudly instead of posting "*".
  const { business_id: _omit, ...bareStoryboard } = storyboard;
  const legacy = createWildcardServer({ storyboard: bareStoryboard, styleProfile, claimedBusinessId, includeBusinessId: false });
  await new Promise((r) => legacy.server.listen(0, '127.0.0.1', r));
  try {
    await assert.rejects(
      () => runOnce({
        serverUrl: `http://127.0.0.1:${legacy.server.address().port}`,
        token: 'tok_runner_wild_123456',
        businessId: '*',
        renderFn: stubRender,
        logFn: () => {},
      }),
      /did not return a business_id/,
    );
    assert.equal(legacy.heartbeats.length, 0);
    assert.equal(legacy.completions.length, 0);
    assert.equal(legacy.failures.length, 0);
  } finally {
    legacy.server.close();
  }

  // 4) Backward compatibility: an explicit business ID is still what every call carries.
  const explicit = createWildcardServer({ storyboard, styleProfile, claimedBusinessId: FOUR_BUSINESS_IDS[1], includeBusinessId: false });
  await new Promise((r) => explicit.server.listen(0, '127.0.0.1', r));
  try {
    const res = await runOnce({
      serverUrl: `http://127.0.0.1:${explicit.server.address().port}`,
      token: 'tok_runner_wild_123456',
      businessId: FOUR_BUSINESS_IDS[1],
      heartbeatIntervalMs: 50,
      renderFn: stubRender,
      logFn: () => {},
    });
    assert.equal(res.status, 'completed');
    assert.equal(explicit.claims[0].businessId, FOUR_BUSINESS_IDS[1]);
    for (const hb of explicit.heartbeats) assert.equal(hb.businessId, FOUR_BUSINESS_IDS[1]);
    assert.equal(explicit.completions[0].businessId, FOUR_BUSINESS_IDS[1]);
  } finally {
    explicit.server.close();
  }
});

test('parseBusinessIds collapses any "*" entry to a single wildcard and runDaemonLoop polls only "*"', async () => {
  assert.deepEqual(parseBusinessIds({ businessIds: '*' }), ['*']);
  assert.deepEqual(parseBusinessIds({ businessIds: ` ${FOUR_BUSINESS_IDS[0]} , * , ${FOUR_BUSINESS_IDS[1]}` }), ['*']);
  assert.deepEqual(parseBusinessIds({ businessIds: ' ', businessId: '*' }), ['*']);
  // Explicit lists are untouched.
  assert.deepEqual(parseBusinessIds({ businessIds: FOUR_BUSINESS_IDS.join(',') }), FOUR_BUSINESS_IDS);

  const polled = [];
  const sleeps = [];
  const syncCalls = [];
  const outcomes = [
    { status: 'completed', job_id: 'vjob_a', business_id: FOUR_BUSINESS_IDS[2] },
    { status: 'completed', job_id: 'vjob_b', business_id: FOUR_BUSINESS_IDS[0] },
    { status: 'idle' },
    { status: 'idle' },
  ];
  const savedSkip = process.env.ZARA_RUNNER_SKIP_VOICE_SYNC;
  delete process.env.ZARA_RUNNER_SKIP_VOICE_SYNC;
  try {
    let idx = 0;
    const res = await runDaemonLoop({
      serverUrl: 'https://zarastudio.hasansharif.ca',
      token: 'tok_wild_daemon',
      businessIds: '*',
      keyMode: 'local',
      intervalMs: 1000,
      maxIterations: 4,
      memoryCheckFn: () => ({ ok: true }),
      readSecretFn: () => 'el_key_wild_daemon',
      syncVoicesFn: async ({ businessIds }) => {
        syncCalls.push([...businessIds]);
      },
      logFn: () => {},
      sleepFn: async (ms) => sleeps.push(ms),
      runOnceFn: async ({ businessId }) => {
        polled.push(businessId);
        return outcomes[idx++];
      },
    });
    assert.equal(res.iterations, 4);
  } finally {
    if (savedSkip === undefined) delete process.env.ZARA_RUNNER_SKIP_VOICE_SYNC;
    else process.env.ZARA_RUNNER_SKIP_VOICE_SYNC = savedSkip;
  }
  // One target ("*"): completed jobs drain with no sleep, and a single idle poll is a full sweep.
  assert.deepEqual(polled, ['*', '*', '*', '*']);
  assert.deepEqual(sleeps, [1000]);
  // Voice sync never posts "*": it waits for a claimed business, then syncs each newly seen one.
  assert.deepEqual(syncCalls, [
    [FOUR_BUSINESS_IDS[2]],
    [FOUR_BUSINESS_IDS[2], FOUR_BUSINESS_IDS[0]],
  ]);
  assert.equal(syncCalls.flat().includes('*'), false);
});

test('daemon CLI with ZARA_RUNNER_BUSINESS_IDS="*" polls /runner/claim with businessId "*"', async () => {
  const claimedBusinessIds = [];
  let resolveEnoughClaims;
  const enoughClaims = new Promise((resolve) => {
    resolveEnoughClaims = resolve;
  });

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const ch of req) chunks.push(ch);
    const bodyText = Buffer.concat(chunks).toString('utf8');
    if (req.method === 'POST' && req.url === '/runner/claim') {
      const parsed = bodyText ? JSON.parse(bodyText) : {};
      claimedBusinessIds.push(parsed.businessId);
      if (claimedBusinessIds.length >= 3) resolveEnoughClaims();
      res.writeHead(204).end();
      return;
    }
    res.writeHead(404).end();
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const serverUrl = `http://127.0.0.1:${server.address().port}`;
  const secretToken = 'tok_local_wildcard_test';

  let child;
  try {
    child = spawn(
      process.execPath,
      [join(REPO_ROOT, 'runner/daemon.mjs'), '--server', serverUrl, '--interval-ms', '50'],
      {
        env: {
          ...process.env,
          ZARA_RUNNER_TOKEN: secretToken,
          ZARA_RUNNER_BUSINESS_IDS: '*',
          ZARA_RUNNER_BUSINESS_ID: 'legacy-single-id-should-be-ignored',
          ZARA_RUNNER_SKIP_VOICE_SYNC: '1',
          ZARA_RUNNER_MIN_FREE_PCT: '0',
          ZARA_RUNNER_MAX_SWAP_MB: '999999',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => {
      stdout += d.toString('utf8');
    });
    child.stderr.on('data', (d) => {
      stderr += d.toString('utf8');
    });

    await Promise.race([
      enoughClaims,
      new Promise((_, reject) => setTimeout(() => reject(new Error(`Timed out waiting for 3 wildcard claims. stderr=${stderr}`)), 5000)),
    ]);

    child.kill('SIGTERM');
    const exitCode = await Promise.race([
      new Promise((resolve) => child.once('exit', (code) => resolve(code))),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Timed out waiting for daemon exit')), 3000)),
    ]);

    assert.equal(exitCode, 0);
    assert.deepEqual(claimedBusinessIds.slice(0, 3), ['*', '*', '*']);
    assert.ok(stdout.includes('(all businesses in the workspace)'));
    assert.equal(stdout.includes('round-robin'), false);
    assert.ok(stdout.includes('[zara-daemon] Stopped cleanly.'));
    assert.equal(stdout.includes(secretToken), false);
    assert.equal(stderr.includes(secretToken), false);
  } finally {
    if (child && child.exitCode === null) {
      child.kill('SIGKILL');
    }
    server.close();
  }
});
