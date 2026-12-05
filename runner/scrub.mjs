/*
 * Zara Video Engine: Runner Secret Scrubbing and Local Keychain Reader
 * Ensures API keys and runner tokens never appear in logs or /fail messages.
 */
import { spawnSync } from 'node:child_process';

// Query parameters that carry credentials in presigned URLs and API calls.
const SECRET_QUERY_KEYS = [
  'token', 'access_token', 'refresh_token', 'id_token', 'proxy_token', 'auth', 'authorization',
  'api_key', 'api-key', 'apikey', 'key', 'secret', 'client_secret', 'password', 'passwd', 'pwd',
  'sig', 'signature', 'x-amz-signature', 'x-amz-credential', 'x-amz-security-token', 'x-goog-signature', 'x-goog-credential',
].join('|');

// Greedy up to the last "@" before the path, so a password that itself contains "@" is not left half visible.
const URL_USERINFO = /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/?#]*@/gi;
const URL_QUERY_SECRET = new RegExp(`([?&;](?:${SECRET_QUERY_KEYS})=)[^&#\\s"'<>]+`, 'gi');
// The optional scheme word keeps "Authorization: Basic <short>" from redacting only the word "Basic".
const HEADER_SECRET = /((?:xi-api-key|x-api-key|api-key|proxy-authorization|authorization)["']?\s*[:=]\s*["']?)(?:(?:Bearer|Basic|Key|Token|Digest)\s+)?[^\s,;"']+/gi;
// el_ / fal_ need a long tail so short ids (voice ids, request slugs) stay readable in logs.
const PREFIXED_KEY = /\b(sk[_-][A-Za-z0-9_-]{8,}|zk_[A-Za-z0-9_-]{8,}|xi-[A-Za-z0-9_-]{8,}|tok_[A-Za-z0-9_-]{8,}|el_[A-Za-z0-9_-]{16,}|fal_[A-Za-z0-9_-]{16,})/g;
const JWT = /\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}/g;

export function scrubSecrets(input, extraSecrets = []) {
  let out = String(input ?? '');
  const known = [];
  for (const secret of Array.isArray(extraSecrets) ? extraSecrets : []) {
    if (secret && typeof secret === 'string' && secret.length >= 6) {
      known.push(secret);
      const encoded = encodeURIComponent(secret);
      if (encoded !== secret) known.push(encoded);
    }
  }
  // Longest first, so a secret that contains another one is not left half visible.
  known.sort((a, b) => b.length - a.length);
  for (const secret of known) {
    out = out.split(secret).join('[REDACTED]');
  }
  out = out
    .replace(URL_USERINFO, '$1[REDACTED]@')
    .replace(URL_QUERY_SECRET, '$1[REDACTED]')
    .replace(PREFIXED_KEY, '[REDACTED]')
    .replace(JWT, '[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, '$1[REDACTED]')
    .replace(/(Basic\s+)[A-Za-z0-9+/]{16,}={0,2}/gi, '$1[REDACTED]')
    // fal "Key <id>:<secret>" auth. Needs a digit and 8+ chars so plain prose ("key not found") stays readable.
    .replace(/\b(Key\s+)(?=[A-Za-z0-9:._-]*[0-9])[A-Za-z0-9:._-]{8,}/gi, '$1[REDACTED]')
    .replace(HEADER_SECRET, '$1[REDACTED]');
  return out;
}

/*
 * A Keychain service name goes straight into the `security` argument list, so it must look like a plain
 * label: no empty value, no leading "-" (it would be read as a flag), no spaces, slashes or control characters.
 */
export function isValidKeychainService(service) {
  return typeof service === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(service);
}

export function readKeychainSecret(service = 'elevenlabs-api', { platform = process.platform, spawnSyncFn = spawnSync } = {}) {
  if (!isValidKeychainService(service)) return null;
  if (service === 'elevenlabs-api' && process.env.ELEVENLABS_API_KEY) {
    return process.env.ELEVENLABS_API_KEY;
  }
  if (service === 'fal-api' && process.env.FAL_KEY) {
    return process.env.FAL_KEY;
  }
  if (service === 'zara-runner-token' && process.env.ZARA_RUNNER_TOKEN) {
    return process.env.ZARA_RUNNER_TOKEN;
  }
  if (platform !== 'darwin') {
    return null;
  }
  let res;
  try {
    res = spawnSyncFn('security', ['find-generic-password', '-s', service, '-w'], {
      encoding: 'utf8',
      timeout: 3000,
    });
  } catch {
    return null;
  }
  if (!res || res.status !== 0) return null;
  const val = String(res.stdout || '').trim();
  return val.length > 0 ? val : null;
}
