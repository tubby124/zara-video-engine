#!/usr/bin/env node
/*
 * Zara Video Engine: 24/7 Companion and Hosted Runner Daemon (v1.1)
 * Polls /runner/claim in a steady loop, guards 8 GB RAM headroom (20% free / 4.5 GB swap),
 * syncs ElevenLabs voice catalogs in local mode, drains back-to-back jobs, and never logs secrets.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { WILDCARD_BUSINESS_ID, getEngineCommit, getRunnerId, runOnce, syncVoicesToServer } from './cli.mjs';
import { readKeychainSecret, scrubSecrets } from './scrub.mjs';

function defaultSleep(ms, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function splitIds(raw) {
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw : [raw];
  const seen = new Set();
  const out = [];
  for (const item of items) {
    if (typeof item !== 'string') continue;
    for (const part of item.split(',')) {
      const trimmed = part.trim();
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

// "*" anywhere in the list wins: one wildcard poll already covers every business the runner key may serve.
export function parseBusinessIds({ businessIds, businessId } = {}) {
  const primary = splitIds(businessIds);
  const resolved = primary.length > 0 ? primary : splitIds(businessId);
  return resolved.includes(WILDCARD_BUSINESS_ID) ? [WILDCARD_BUSINESS_ID] : resolved;
}

function parseSwapMb(text) {
  const match = /used\s*=\s*([0-9]+(?:\.[0-9]+)?)\s*([KMG])/i.exec(String(text || ''));
  if (!match) return null;
  const val = Number(match[1]);
  if (!Number.isFinite(val) || val < 0) return null;
  const unit = match[2].toUpperCase();
  if (unit === 'G') return Math.round(val * 1024);
  if (unit === 'M') return Math.round(val);
  return Math.round(val / 1024);
}

export function checkMemoryHeadroom({
  minFreePct = Number(process.env.ZARA_RUNNER_MIN_FREE_PCT ?? 20),
  maxSwapMb = Number(process.env.ZARA_RUNNER_MAX_SWAP_MB ?? 4608),
  platform = process.platform,
  spawnSyncFn = spawnSync,
  readFileSyncFn = readFileSync,
} = {}) {
  const safeMinFreePct = Number.isFinite(minFreePct) && minFreePct >= 0 && minFreePct <= 100 ? minFreePct : 20;
  const safeMaxSwapMb = Number.isFinite(maxSwapMb) && maxSwapMb >= 0 ? maxSwapMb : 4608;
  let freePct = null;
  let swapUsedMb = null;

  if (platform === 'darwin') {
    const runProbe = (cmd, fallbackPath, args) => {
      const res = spawnSyncFn(cmd, args, { encoding: 'utf8', timeout: 3000 });
      if (res?.error?.code === 'ENOENT' && fallbackPath) {
        return spawnSyncFn(fallbackPath, args, { encoding: 'utf8', timeout: 3000 });
      }
      return res;
    };

    try {
      const mp = runProbe('memory_pressure', '/usr/bin/memory_pressure', ['-Q']);
      if (mp && (mp.status === 0 || mp.status === undefined || mp.status === null)) {
        const mpOut = `${mp.stdout || ''}\n${mp.stderr || ''}`;
        const pctMatch = /System-wide memory free percentage:\s*(\d+)%/i.exec(mpOut);
        if (pctMatch) {
          const parsed = Number(pctMatch[1]);
          if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 100) freePct = parsed;
        }
      }
    } catch {
      freePct = null;
    }

    try {
      const sw = runProbe('sysctl', '/usr/sbin/sysctl', ['vm.swapusage']);
      if (sw?.status === 0) swapUsedMb = parseSwapMb(sw.stdout);
    } catch {
      swapUsedMb = null;
    }

    if (freePct === null || !Number.isFinite(freePct) || swapUsedMb === null || !Number.isFinite(swapUsedMb)) {
      return {
        ok: false,
        freePct,
        swapUsedMb,
        reason: 'memory probe unavailable or malformed (darwin)',
      };
    }
  } else if (platform === 'linux') {
    try {
      const info = String(readFileSyncFn('/proc/meminfo', 'utf8'));
      const num = (key) => {
        const m = new RegExp(`^${key}:\\s*(\\d+)\\s*kB`, 'm').exec(info);
        if (!m) return null;
        const parsed = Number(m[1]);
        return Number.isFinite(parsed) ? parsed : null;
      };
      const memTotal = num('MemTotal');
      const memAvail = num('MemAvailable') ?? num('MemFree');
      const swapTotal = num('SwapTotal');
      const swapFree = num('SwapFree');
      if (memTotal !== null && memTotal > 0 && memAvail !== null) {
        freePct = Math.round((memAvail / memTotal) * 100);
      }
      if (swapTotal !== null && swapFree !== null) {
        swapUsedMb = Math.round(Math.max(0, swapTotal - swapFree) / 1024);
      }
    } catch {
      freePct = null;
    }
    if (freePct === null || !Number.isFinite(freePct)) {
      return {
        ok: false,
        freePct,
        swapUsedMb,
        reason: 'memory probe unavailable or malformed (/proc/meminfo)',
      };
    }
  } else {
    return {
      ok: false,
      freePct: null,
      swapUsedMb: null,
      reason: `memory probe unsupported on platform '${platform}'`,
    };
  }

  if (freePct < safeMinFreePct) {
    return {
      ok: false,
      freePct,
      swapUsedMb,
      reason: `free memory ${freePct}% below floor ${safeMinFreePct}%`,
    };
  }
  if (swapUsedMb !== null && swapUsedMb > safeMaxSwapMb) {
    return {
      ok: false,
      freePct,
      swapUsedMb,
      reason: `swap used ${swapUsedMb} MiB exceeds cap ${safeMaxSwapMb} MiB`,
    };
  }
  return { ok: true, freePct, swapUsedMb, reason: null };
}

export async function runDaemonLoop({
  serverUrl,
  token,
  businessId,
  businessIds,
  keyMode = process.env.ZARA_RUNNER_KEY_MODE || 'local',
  allowDevVoiceOverride = process.env.ZARA_RUNNER_DEV === '1',
  voiceProvider,
  voiceId,
  runnerId = getRunnerId(),
  engineCommit = getEngineCommit(),
  intervalMs = 15_000,
  maxBackoffMs = 60_000,
  voiceSyncIntervalMs = 6 * 60 * 60 * 1000,
  maxIterations = Infinity,
  runOnceFn = runOnce,
  sleepFn = defaultSleep,
  memoryCheckFn = checkMemoryHeadroom,
  syncVoicesFn = syncVoicesToServer,
  readSecretFn = readKeychainSecret,
  nowFn = Date.now,
  logFn = console.log,
  signal,
}) {
  const safeIntervalMs = Number.isFinite(intervalMs) && intervalMs > 0 ? intervalMs : 15_000;
  const safeMaxBackoffMs = Number.isFinite(maxBackoffMs) && maxBackoffMs >= safeIntervalMs ? maxBackoffMs : Math.max(60_000, safeIntervalMs);
  const resolvedIds = parseBusinessIds({ businessIds, businessId });
  const targets = resolvedIds.length > 0 ? resolvedIds : [undefined];
  const wildcard = resolvedIds.length === 1 && resolvedIds[0] === WILDCARD_BUSINESS_ID;
  // Wildcard mode learns real business IDs from claimed jobs; voice sync needs real IDs, never "*".
  const seenBusinessIds = new Set();
  let cursor = 0;
  let idleStreak = 0;
  let iterations = 0;
  let errorStreak = 0;
  let pausedForMemory = false;
  let lastVoiceSyncAt = 0;
  const secrets = [token].filter(Boolean);

  const maybeSyncVoices = async () => {
    if (signal?.aborted) return;
    if (keyMode !== 'local' || resolvedIds.length === 0 || !syncVoicesFn) return;
    if (process.env.ZARA_RUNNER_SKIP_VOICE_SYNC === '1') return;
    const syncTargets = wildcard ? [...seenBusinessIds] : resolvedIds;
    if (syncTargets.length === 0) return;
    const now = nowFn();
    if (lastVoiceSyncAt > 0 && now - lastVoiceSyncAt < voiceSyncIntervalMs) return;
    lastVoiceSyncAt = now;
    const elevenKey = readSecretFn('elevenlabs-api');
    if (!elevenKey) return;
    if (!secrets.includes(elevenKey)) secrets.push(elevenKey);
    try {
      await syncVoicesFn({
        serverUrl,
        token,
        businessIds: syncTargets,
        apiKey: elevenKey,
        logFn,
      });
    } catch (err) {
      const safe = scrubSecrets(err?.message || String(err), secrets);
      logFn(`[zara-daemon] Voice sync skipped: ${safe}`);
    }
  };

  while (iterations < maxIterations && !signal?.aborted) {
    iterations++;
    await maybeSyncVoices();
    if (signal?.aborted) break;

    const mem = memoryCheckFn ? memoryCheckFn() : { ok: true };
    if (!mem?.ok) {
      if (!pausedForMemory) {
        pausedForMemory = true;
        logFn(`[zara-daemon] Pausing claim (RAM guard): ${scrubSecrets(mem?.reason || 'unknown', secrets)}`);
      }
      if (iterations < maxIterations && !signal?.aborted) {
        await sleepFn(safeIntervalMs, signal);
      }
      continue;
    }
    if (pausedForMemory) {
      pausedForMemory = false;
      logFn(`[zara-daemon] RAM headroom restored (free ${mem.freePct ?? '?'}%, swap ${mem.swapUsedMb ?? '?'} MiB); resuming claims.`);
    }
    if (signal?.aborted) break;

    const currentBusinessId = targets[cursor];
    cursor = (cursor + 1) % targets.length;
    let result;
    try {
      result = await runOnceFn({
        serverUrl,
        token,
        businessId: currentBusinessId,
        keyMode,
        allowDevVoiceOverride,
        ...(allowDevVoiceOverride ? { voiceProvider, voiceId } : {}),
        runnerId,
        engineCommit,
        logFn,
      });
      errorStreak = 0;
      if (wildcard && typeof result?.business_id === 'string' && result.business_id && !seenBusinessIds.has(result.business_id)) {
        seenBusinessIds.add(result.business_id);
        // A newly seen business has never received this runner's voice catalog; sync on the next pass.
        lastVoiceSyncAt = 0;
      }
    } catch (err) {
      errorStreak++;
      idleStreak = 0;
      const safe = scrubSecrets(err?.message || String(err), secrets);
      logFn(`[zara-daemon] Error (#${errorStreak}${currentBusinessId ? `, business ${currentBusinessId}` : ''}): ${safe}`);
      const backoff = Math.min(safeMaxBackoffMs, safeIntervalMs * Math.pow(2, Math.min(30, errorStreak - 1)));
      if (iterations < maxIterations && !signal?.aborted) {
        await sleepFn(backoff, signal);
      }
      continue;
    }

    if (result?.status === 'completed') {
      // Drain queued batch jobs immediately without waiting for poll interval
      idleStreak = 0;
      continue;
    }
    idleStreak++;
    if (idleStreak >= targets.length) {
      idleStreak = 0;
      if (iterations < maxIterations && !signal?.aborted) {
        await sleepFn(safeIntervalMs, signal);
      }
    }
  }
  return { iterations, stopped: Boolean(signal?.aborted) };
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

  const serverUrl = flags.server || process.env.ZARA_RUNNER_SERVER || 'https://zarastudio.hasansharif.ca';
  const token = flags.token || process.env.ZARA_RUNNER_TOKEN || readKeychainSecret('zara-runner-token');
  const keyMode = flags['key-mode'] || process.env.ZARA_RUNNER_KEY_MODE || 'local';
  const cliBusinesses = flags.businesses || flags['business-ids'];
  const cliBusiness = flags.business;
  const businessIds = cliBusinesses
    ? parseBusinessIds({ businessIds: cliBusinesses })
    : cliBusiness
      ? parseBusinessIds({ businessId: cliBusiness })
      : parseBusinessIds({
          businessIds: process.env.ZARA_RUNNER_BUSINESS_IDS,
          businessId: process.env.ZARA_RUNNER_BUSINESS_ID,
        });
  const allowDevVoiceOverride = process.env.ZARA_RUNNER_DEV === '1';
  const voiceProvider = flags['voice-provider'] || process.env.ZARA_RUNNER_VOICE_PROVIDER;
  const voiceId = flags['voice-id'] || process.env.ZARA_RUNNER_VOICE_ID;
  const intervalMs = Number(flags['interval-ms'] || process.env.ZARA_RUNNER_INTERVAL_MS || 15_000);

  if (!serverUrl || !token) {
    console.error('Usage: zara-runner-daemon [--server <url>] [--token <bearer-token>] [--key-mode local|zara] [--businesses <id1,id2,...>|"*" | --business <id>] [--interval-ms 15000]');
    console.error('Tip: store token in macOS Keychain under service "zara-runner-token" or set ZARA_RUNNER_TOKEN; use ZARA_RUNNER_BUSINESS_IDS for round-robin polling, or ZARA_RUNNER_BUSINESS_IDS="*" to serve every business in the workspace.');
    process.exit(1);
  }

  const controller = new AbortController();
  const shutdown = () => controller.abort();
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  const scopeLabel = businessIds.length === 1 && businessIds[0] === WILDCARD_BUSINESS_ID
    ? ' (all businesses in the workspace)'
    : businessIds.length > 1
      ? ` (round-robin ${businessIds.length} businesses: ${businessIds.join(', ')})`
      : businessIds.length === 1
        ? ` (business ${businessIds[0]})`
        : '';
  console.log(`[zara-daemon] Polling ${serverUrl}${scopeLabel} every ${intervalMs}ms (keyMode=${keyMode}, commit=${getEngineCommit()})`);
  await runDaemonLoop({
    serverUrl,
    token,
    businessIds,
    keyMode,
    allowDevVoiceOverride,
    voiceProvider,
    voiceId,
    intervalMs,
    signal: controller.signal,
  });
  console.log('[zara-daemon] Stopped cleanly.');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(scrubSecrets(err?.message || String(err), [
      process.env.ZARA_RUNNER_TOKEN,
      process.env.ELEVENLABS_API_KEY,
      process.env.FAL_KEY,
    ]));
    process.exit(1);
  });
}
