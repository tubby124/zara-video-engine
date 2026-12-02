#!/usr/bin/env node
/*
 * Zara Video Engine — 24/7 Companion Runner Daemon (Green Bean)
 * Polls /runner/claim in a steady loop, drains back-to-back jobs immediately,
 * backs off on transient errors, and never logs secrets.
 */
import { runOnce } from './cli.mjs';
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

export function parseBusinessIds({ businessIds, businessId } = {}) {
  const primary = splitIds(businessIds);
  if (primary.length > 0) return primary;
  return splitIds(businessId);
}

export async function runDaemonLoop({
  serverUrl,
  token,
  businessId,
  businessIds,
  voiceProvider,
  voiceId,
  intervalMs = 15_000,
  maxBackoffMs = 60_000,
  maxIterations = Infinity,
  runOnceFn = runOnce,
  sleepFn = defaultSleep,
  logFn = console.log,
  signal,
}) {
  const resolvedIds = parseBusinessIds({ businessIds, businessId });
  const targets = resolvedIds.length > 0 ? resolvedIds : [undefined];
  let cursor = 0;
  let idleStreak = 0;
  let iterations = 0;
  let errorStreak = 0;
  const secrets = [token];

  while (iterations < maxIterations && !signal?.aborted) {
    iterations++;
    const currentBusinessId = targets[cursor];
    cursor = (cursor + 1) % targets.length;
    let result;
    try {
      result = await runOnceFn({
        serverUrl,
        token,
        businessId: currentBusinessId,
        voiceProvider,
        voiceId,
        logFn,
      });
      errorStreak = 0;
    } catch (err) {
      errorStreak++;
      idleStreak = 0;
      const safe = scrubSecrets(err?.message || String(err), secrets);
      logFn(`[zara-daemon] Error (#${errorStreak}${currentBusinessId ? `, business ${currentBusinessId}` : ''}): ${safe}`);
      const backoff = Math.min(maxBackoffMs, intervalMs * Math.pow(2, errorStreak - 1));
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
        await sleepFn(intervalMs, signal);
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
  const voiceProvider = flags['voice-provider'] || process.env.ZARA_RUNNER_VOICE_PROVIDER;
  const voiceId = flags['voice-id'] || process.env.ZARA_RUNNER_VOICE_ID;
  const intervalMs = Number(flags['interval-ms'] || process.env.ZARA_RUNNER_INTERVAL_MS || 15_000);

  if (!serverUrl || !token) {
    console.error('Usage: zara-runner-daemon [--server <url>] [--token <bearer-token>] [--businesses <id1,id2,...> | --business <id>] [--interval-ms 15000]');
    console.error('Tip: store token in macOS Keychain under service "zara-runner-token" or set ZARA_RUNNER_TOKEN; use ZARA_RUNNER_BUSINESS_IDS for round-robin polling.');
    process.exit(1);
  }

  const controller = new AbortController();
  const shutdown = () => controller.abort();
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  const scopeLabel = businessIds.length > 1
    ? ` (round-robin ${businessIds.length} businesses: ${businessIds.join(', ')})`
    : businessIds.length === 1
      ? ` (business ${businessIds[0]})`
      : '';
  console.log(`[zara-daemon] Polling ${serverUrl}${scopeLabel} every ${intervalMs}ms`);
  await runDaemonLoop({
    serverUrl,
    token,
    businessIds,
    voiceProvider,
    voiceId,
    intervalMs,
    signal: controller.signal,
  });
  console.log('[zara-daemon] Stopped cleanly.');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(scrubSecrets(err?.message || String(err), [process.env.ZARA_RUNNER_TOKEN, process.env.ELEVENLABS_API_KEY]));
    process.exit(1);
  });
}
