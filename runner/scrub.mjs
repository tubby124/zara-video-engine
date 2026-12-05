/*
 * Zara Video Engine: Runner Secret Scrubbing and Local Keychain Reader
 * Ensures API keys and runner tokens never appear in logs or /fail messages.
 */
import { spawnSync } from 'node:child_process';

export function scrubSecrets(input, extraSecrets = []) {
  let out = String(input ?? '');
  for (const secret of extraSecrets) {
    if (secret && typeof secret === 'string' && secret.length >= 6) {
      out = out.split(secret).join('[REDACTED]');
    }
  }
  out = out
    .replace(/\b(sk_[A-Za-z0-9_-]{8,}|zk_[A-Za-z0-9_-]{8,}|xi-[A-Za-z0-9_-]{8,}|tok_[A-Za-z0-9_-]{8,})\b/g, '[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]')
    .replace(/(Key\s+)[A-Za-z0-9:._-]+/gi, '$1[REDACTED]')
    .replace(/((?:xi-api-key|x-api-key|authorization)\s*[:=]\s*)[^\s,;]+/gi, '$1[REDACTED]');
  return out;
}

export function readKeychainSecret(service = 'elevenlabs-api') {
  if (service === 'elevenlabs-api' && process.env.ELEVENLABS_API_KEY) {
    return process.env.ELEVENLABS_API_KEY;
  }
  if (service === 'fal-api' && process.env.FAL_KEY) {
    return process.env.FAL_KEY;
  }
  if (service === 'zara-runner-token' && process.env.ZARA_RUNNER_TOKEN) {
    return process.env.ZARA_RUNNER_TOKEN;
  }
  if (process.platform !== 'darwin') {
    return null;
  }
  const res = spawnSync('security', ['find-generic-password', '-s', service, '-w'], {
    encoding: 'utf8',
    timeout: 3000,
  });
  if (res.status !== 0) return null;
  const val = (res.stdout || '').trim();
  return val.length > 0 ? val : null;
}
