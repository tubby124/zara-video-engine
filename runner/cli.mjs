#!/usr/bin/env node
/*
 * Zara Video Engine — Local Companion Runner CLI
 * Implements contracts/runner-api.schema.json:
 *   claim -> 30s heartbeat -> voice/render (engine make) -> presigned PUT uploads -> complete/fail
 */
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { validateStoryboardContract, validateStyleProfileContract } from '../engine/bin/contract-check.mjs';
import { renderStoryboard } from '../engine/bin/render-scene.mjs';
import { readKeychainSecret, scrubSecrets } from './scrub.mjs';

async function postJson(url, token, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return res;
}

async function putFile(url, filePath, contentType, token = null) {
  const data = readFileSync(filePath);
  const headers = {
    'content-type': contentType,
    'content-length': String(data.byteLength),
  };
  if (token && /\/runner\/jobs\//.test(url)) {
    headers.authorization = `Bearer ${token}`;
  }
  const res = await fetch(url, {
    method: 'PUT',
    headers,
    body: data,
  });
  if (!res.ok) {
    throw new Error(`Upload failed (${res.status}) for ${contentType}`);
  }
  const headerId = res.headers.get('x-upload-id');
  if (headerId) return headerId;
  const text = await res.text();
  try {
    const parsed = JSON.parse(text);
    if (parsed.upload_id) return parsed.upload_id;
  } catch {}
  const urlObj = new URL(url);
  return urlObj.pathname.split('/').filter(Boolean).pop() || `upl_${Date.now()}`;
}

export async function runOnce({
  serverUrl,
  token,
  businessId,
  voiceProvider,
  voiceId,
  workRoot = join(tmpdir(), 'zara-runner'),
  heartbeatIntervalMs = 30_000,
  renderFn = renderStoryboard,
  logFn = console.log,
}) {
  const base = serverUrl.replace(/\/$/, '');
  const claimRes = await postJson(`${base}/runner/claim`, token, businessId ? { businessId } : {});
  if (claimRes.status === 204) {
    return { status: 'idle' };
  }
  if (!claimRes.ok) {
    throw new Error(`Claim failed with HTTP ${claimRes.status}`);
  }
  const claim = await claimRes.json();
  const { job_id, storyboard, style_profile, video_upload_url, cover_upload_url, contact_sheet_upload_url } = claim;
  const resolvedBusinessId = businessId || storyboard?.business_id;

  let currentState = 'claimed';
  let currentProgress = 5;
  const knownSecrets = [token];
  let elevenKey = null;

  const withBiz = (payload) => (resolvedBusinessId ? { businessId: resolvedBusinessId, ...payload } : payload);

  const sendHeartbeat = async (state = currentState, progress = currentProgress) => {
    currentState = state;
    currentProgress = progress;
    try {
      await postJson(`${base}/runner/jobs/${job_id}/heartbeat`, token, withBiz({ state, progress }));
    } catch {
      // Heartbeat best-effort; lease expiry handles dead runners
    }
  };

  const hbTimer = setInterval(() => {
    sendHeartbeat(currentState, currentProgress);
  }, heartbeatIntervalMs);

  const jobDir = join(workRoot, job_id);
  mkdirSync(jobDir, { recursive: true });

  try {
    const effectiveStoryboard = voiceId
      ? {
          ...storyboard,
          voice: {
            provider: voiceProvider || 'elevenlabs',
            voice_id: voiceId,
            draft: false,
          },
        }
      : storyboard;

    const sbErrs = validateStoryboardContract(effectiveStoryboard);
    if (sbErrs.length) {
      throw Object.assign(new Error(`INVALID_STORYBOARD: ${sbErrs.join('; ')}`), { code: 'INVALID_STORYBOARD' });
    }
    const spErrs = validateStyleProfileContract(style_profile);
    if (spErrs.length) {
      throw Object.assign(new Error(`INVALID_STYLE: ${spErrs.join('; ')}`), { code: 'INVALID_STYLE' });
    }

    await sendHeartbeat('voicing', 20);
    if (effectiveStoryboard.voice?.provider === 'elevenlabs') {
      elevenKey = readKeychainSecret('elevenlabs-api');
      if (!elevenKey) {
        throw Object.assign(new Error('KEY_MISSING: elevenlabs-api key not found in Keychain or env'), { code: 'KEY_MISSING' });
      }
      knownSecrets.push(elevenKey);
      process.env.ELEVENLABS_API_KEY = elevenKey;
    }

    await sendHeartbeat('rendering', 45);
    const manifest = await renderFn({ storyboard: effectiveStoryboard, styleProfile: style_profile, outDir: jobDir });

    await sendHeartbeat('uploading', 80);
    const asset_upload_id = await putFile(video_upload_url, manifest.video_path, 'video/mp4', token);
    const cover_upload_id = await putFile(cover_upload_url, manifest.cover_path, 'image/jpeg', token);
    const contact_sheet_upload_id = await putFile(contact_sheet_upload_url, manifest.contact_sheet_path, 'image/jpeg', token);

    const completeBody = {
      asset_upload_id,
      cover_upload_id,
      cover_timestamp_ms: manifest.cover_timestamp_ms,
      frame0_clean: true,
      contact_sheet_upload_id,
      duration_s: manifest.duration_s,
      bytes: manifest.bytes,
    };

    const completeRes = await postJson(`${base}/runner/jobs/${job_id}/complete`, token, withBiz(completeBody));
    if (!completeRes.ok) {
      throw new Error(`Complete rejected (${completeRes.status})`);
    }
    logFn(scrubSecrets(`Completed job ${job_id} (${manifest.duration_s}s, ${manifest.bytes} bytes)`, knownSecrets));
    return { status: 'completed', job_id, completeBody };
  } catch (err) {
    const code = err?.code || 'RENDER_FAILED';
    const safeMsg = scrubSecrets(err?.message || String(err), knownSecrets).slice(0, 1000);
    logFn(scrubSecrets(`Failed job ${job_id}: ${code} - ${safeMsg}`, knownSecrets));
    try {
      await postJson(`${base}/runner/jobs/${job_id}/fail`, token, withBiz({ code, message: safeMsg }));
    } catch {}
    return { status: 'failed', job_id, code, message: safeMsg };
  } finally {
    clearInterval(hbTimer);
    if (elevenKey) delete process.env.ELEVENLABS_API_KEY;
    try {
      rmSync(jobDir, { recursive: true, force: true });
    } catch {}
  }
}

async function main() {
  const args = process.argv.slice(2);
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) {
      const k = args[i].slice(2);
      flags[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : 'true';
    }
  }
  const serverUrl = flags.server || process.env.ZARA_RUNNER_SERVER;
  const token = flags.token || process.env.ZARA_RUNNER_TOKEN;
  const businessId = flags.business || process.env.ZARA_RUNNER_BUSINESS_ID;
  const voiceProvider = flags['voice-provider'] || process.env.ZARA_RUNNER_VOICE_PROVIDER;
  const voiceId = flags['voice-id'] || process.env.ZARA_RUNNER_VOICE_ID;
  if (!serverUrl || !token) {
    console.error('Usage: zara-runner --server <url> --token <bearer-token> [--business <id>] [--voice-provider elevenlabs] [--voice-id <id>] [--once]');
    process.exit(1);
  }
  const res = await runOnce({ serverUrl, token, businessId, voiceProvider, voiceId });
  console.log(JSON.stringify(res));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(scrubSecrets(err?.message || String(err), [process.env.ZARA_RUNNER_TOKEN, process.env.ELEVENLABS_API_KEY]));
    process.exit(1);
  });
}
