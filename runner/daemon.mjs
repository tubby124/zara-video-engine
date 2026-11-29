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

export async function runDaemonLoop({
  serverUrl,
  token,
  businessId,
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
  let iterations = 0;
  let errorStreak = 0;
  const secrets = [token];

  while (iterations < maxIterations && !signal?.aborted) {
    iterations++;
    let result;
    try {
      result = await runOnceFn({
        serverUrl,
        token,
        businessId,
        voiceProvider,
        voiceId,
        logFn,
      });
      errorStreak = 0;
    } catch (err) {
      errorStreak++;
      const safe = scrubSecrets(err?.message || String(err), secrets);
      logFn(`[zara-daemon] Error (#${errorStreak}): ${safe}`);
      const backoff = Math.min(maxBackoffMs, intervalMs * Math.pow(2, errorStreak - 1));
      if (iterations < maxIterations && !signal?.aborted) {
        await sleepFn(backoff, signal);
      }
      continue;
    }

    if (result?.status === 'completed') {
      // Drain queued batch jobs immediately without waiting for poll interval
      continue;
    }
    if (iterations < maxIterations && !signal?.aborted) {
      await sleepFn(intervalMs, signal);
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
  const businessId = flags.business || process.env.ZARA_RUNNER_BUSINESS_ID;
  const voiceProvider = flags['voice-provider'] || process.env.ZARA_RUNNER_VOICE_PROVIDER;
  const voiceId = flags['voice-id'] || process.env.ZARA_RUNNER_VOICE_ID;
  const intervalMs = Number(flags['interval-ms'] || process.env.ZARA_RUNNER_INTERVAL_MS || 15_000);

  if (!serverUrl || !token) {
    console.error('Usage: zara-runner-daemon [--server <url>] [--token <bearer-token>] [--business <id>] [--interval-ms 15000]');
    console.error('Tip: store token in macOS Keychain under service "zara-runner-token" or set ZARA_RUNNER_TOKEN.');
    process.exit(1);
  }

  const controller = new AbortController();
  const shutdown = () => controller.abort();
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  console.log(`[zara-daemon] Polling ${serverUrl}${businessId ? ` (business ${businessId})` : ''} every ${intervalMs}ms`);
  await runDaemonLoop({
    serverUrl,
    token,
    businessId,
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
