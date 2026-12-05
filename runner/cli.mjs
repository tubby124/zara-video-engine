#!/usr/bin/env node
/*
 * Zara Video Engine: Companion and Hosted Runner CLI (v1.1)
 * Implements contracts/runner-api.schema.json:
 *   claim -> download media -> 30s heartbeat -> voice/render (engine make) -> presigned PUT uploads -> complete/fail
 */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { isIP } from 'node:net';
import { hostname, tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { validateStoryboardContract, validateStyleProfileContract } from '../engine/bin/contract-check.mjs';
import { renderStoryboard } from '../engine/bin/render-scene.mjs';
import { planAvatarSegments } from '../engine/bin/avatar.mjs';
import { readKeychainSecret, scrubSecrets } from './scrub.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, '..');

let cachedEngineCommit = null;

export function getEngineCommit() {
  if (process.env.ZARA_ENGINE_COMMIT && process.env.ZARA_ENGINE_COMMIT.trim()) {
    return process.env.ZARA_ENGINE_COMMIT.trim();
  }
  if (cachedEngineCommit) return cachedEngineCommit;
  const res = spawnSync('git', ['rev-parse', '--short', 'HEAD'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    timeout: 3000,
  });
  cachedEngineCommit = res.status === 0 && res.stdout.trim() ? res.stdout.trim() : 'unknown';
  return cachedEngineCommit;
}

export function getRunnerId() {
  if (process.env.ZARA_RUNNER_ID && process.env.ZARA_RUNNER_ID.trim()) {
    return process.env.ZARA_RUNNER_ID.trim().slice(0, 120);
  }
  const hash = createHash('sha256').update(hostname()).digest('hex').slice(0, 12);
  return `runner_${hash}`;
}

const ALLOWED_MEDIA_EXTS = new Set([
  '.mp4', '.mov', '.webm', '.mkv', '.m4v',
  '.png', '.jpg', '.jpeg', '.webp',
  '.wav', '.mp3', '.m4a',
]);

const DEFAULT_FETCH_TIMEOUT_MS = 30_000;
const DEFAULT_MEDIA_TIMEOUT_MS = 60_000;
const MAX_REDIRECT_HOPS = 5;

function parseIpv4Parts(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return nums;
}

function isPrivateIpv4(parts) {
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8 unspecified
  if (a === 10) return true; // 10.0.0.0/8 RFC1918
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  return false;
}

function extractMappedIpv4(host) {
  // Handle ::ffff:a.b.c.d and Node URL-normalized ::ffff:7f00:1 / ::ffff:a9fe:a9fe
  if (!host.startsWith('::ffff:')) return null;
  const rest = host.slice('::ffff:'.length);
  const dotted = parseIpv4Parts(rest);
  if (dotted) return dotted;
  const hexParts = rest.split(':');
  if (hexParts.length === 2 && hexParts.every((p) => /^[0-9a-f]{1,4}$/i.test(p))) {
    const hi = parseInt(hexParts[0], 16);
    const lo = parseInt(hexParts[1], 16);
    return [(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff];
  }
  return null;
}

function isPrivateOrLoopbackHost(rawHost) {
  const host = String(rawHost || '').replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host === 'metadata.google.internal' ||
    host === 'metadata'
  ) {
    return true;
  }

  const ipVer = isIP(host);
  if (ipVer === 4) {
    const parts = parseIpv4Parts(host);
    return !parts || isPrivateIpv4(parts);
  }
  if (ipVer === 6) {
    if (host === '::1' || host === '::' || host === '0:0:0:0:0:0:0:1' || host === '0:0:0:0:0:0:0:0') {
      return true;
    }
    const mapped = extractMappedIpv4(host);
    if (mapped) return isPrivateIpv4(mapped);
    // fe80::/10 link-local, fc00::/7 unique local (fc00..fdff)
    const firstHextet = parseInt(host.split(':')[0] || '0', 16);
    if ((firstHextet & 0xffc0) === 0xfe80) return true;
    if ((firstHextet & 0xfe00) === 0xfc00) return true;
  }
  return false;
}

export function validateRemoteUrl(rawUrl, { allowPrivateHosts = false, allowedOrigins = [], errorCode = 'MEDIA_URL_BLOCKED' } = {}) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw Object.assign(new Error(`${errorCode}: URL is empty`), { code: errorCode });
  }
  let urlObj;
  try {
    urlObj = new URL(rawUrl.trim());
  } catch {
    throw Object.assign(new Error(`${errorCode}: invalid URL`), { code: errorCode });
  }
  if (urlObj.protocol !== 'http:' && urlObj.protocol !== 'https:') {
    throw Object.assign(new Error(`${errorCode}: unsupported protocol '${urlObj.protocol}'`), { code: errorCode });
  }
  if (urlObj.username || urlObj.password) {
    throw Object.assign(new Error(`${errorCode}: credentials in URL are forbidden`), { code: errorCode });
  }
  const allowed = Array.isArray(allowedOrigins) && allowedOrigins.includes(urlObj.origin);
  if (!allowPrivateHosts && !allowed && isPrivateOrLoopbackHost(urlObj.hostname)) {
    throw Object.assign(new Error(`${errorCode}: private or loopback host '${urlObj.hostname}' is blocked`), { code: errorCode });
  }
  return urlObj;
}

function shouldAttachBearer(urlObj, token, serverOrigin) {
  return Boolean(
    token &&
    serverOrigin &&
    urlObj.origin === serverOrigin &&
    /\/runner\/jobs\//.test(urlObj.pathname),
  );
}

function assertInsideDir(baseDir, targetPath, errorCode = 'MEDIA_INVALID') {
  const resolvedBase = resolve(baseDir);
  const resolvedTarget = resolve(targetPath);
  if (resolvedTarget !== resolvedBase && !resolvedTarget.startsWith(resolvedBase + sep)) {
    throw Object.assign(new Error(`${errorCode}: resolved path escapes target directory`), { code: errorCode });
  }
  return resolvedTarget;
}

async function fetchWithSafeRedirects(
  rawUrl,
  init = {},
  {
    allowPrivateHosts = false,
    allowedOrigins = [],
    serverOrigin = null,
    token = null,
    maxRedirects = MAX_REDIRECT_HOPS,
    timeoutMs = DEFAULT_MEDIA_TIMEOUT_MS,
    fetchFn = fetch,
    errorCode = 'MEDIA_URL_BLOCKED',
  } = {},
) {
  let currentUrl = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const urlObj = validateRemoteUrl(currentUrl, { allowPrivateHosts, allowedOrigins, errorCode });
    const headers = { ...(init.headers || {}) };
    delete headers.authorization;
    delete headers.Authorization;
    if (shouldAttachBearer(urlObj, token, serverOrigin)) {
      headers.authorization = `Bearer ${token}`;
    }
    const res = await fetchFn(urlObj.toString(), {
      ...init,
      headers,
      redirect: 'manual',
      signal: init.signal || AbortSignal.timeout(timeoutMs),
    });
    if (res && res.status >= 300 && res.status < 400) {
      const location = res.headers?.get?.('location');
      if (!location) return res;
      if (hop === maxRedirects) {
        throw Object.assign(new Error(`${errorCode}: exceeded ${maxRedirects} redirect hops`), { code: errorCode });
      }
      currentUrl = new URL(location, urlObj).toString();
      continue;
    }
    return res;
  }
  throw Object.assign(new Error(`${errorCode}: redirect loop`), { code: errorCode });
}

async function postJson(url, token, body, fetchFn = fetch, timeoutMs = DEFAULT_FETCH_TIMEOUT_MS) {
  const res = await fetchFn(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
  });
  return res;
}

async function putFile(
  url,
  filePath,
  contentType,
  token = null,
  fetchFn = fetch,
  { serverOrigin = null, timeoutMs = DEFAULT_MEDIA_TIMEOUT_MS } = {},
) {
  const urlObj = new URL(url);
  const data = readFileSync(filePath);
  const headers = {
    'content-type': contentType,
    'content-length': String(data.byteLength),
  };
  if (shouldAttachBearer(urlObj, token, serverOrigin)) {
    headers.authorization = `Bearer ${token}`;
  }
  const res = await fetchFn(url, {
    method: 'PUT',
    headers,
    body: data,
    signal: AbortSignal.timeout(timeoutMs),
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
  return urlObj.pathname.split('/').filter(Boolean).pop() || `upl_${Date.now()}`;
}

function guessMediaExt(item, contentType) {
  const ct = (contentType || '').toLowerCase();
  if (ct.includes('video/mp4')) return '.mp4';
  if (ct.includes('video/quicktime')) return '.mov';
  if (ct.includes('video/webm')) return '.webm';
  if (ct.includes('video/x-matroska')) return '.mkv';
  if (ct.includes('image/png')) return '.png';
  if (ct.includes('image/webp')) return '.webp';
  if (ct.includes('image/jpeg')) return '.jpg';
  if (ct.includes('audio/wav') || ct.includes('audio/x-wav')) return '.wav';
  if (ct.includes('audio/mpeg')) return '.mp3';
  if (ct.includes('audio/mp4')) return '.m4a';
  try {
    const ext = extname(new URL(item.url).pathname).toLowerCase();
    if (ext && ALLOWED_MEDIA_EXTS.has(ext)) return ext;
  } catch {}
  return item.role === 'still' ? '.jpg' : '.mp4';
}

export async function downloadClaimMedia({
  media = [],
  jobDir,
  token = null,
  serverOrigin = null,
  allowPrivateHosts = false,
  allowedOrigins = [],
  timeoutMs = DEFAULT_MEDIA_TIMEOUT_MS,
  maxTotalBytes = 2 * 1024 * 1024 * 1024,
  fetchFn = fetch,
}) {
  if (!Array.isArray(media) || media.length === 0) return [];
  const mediaDir = join(jobDir, 'media');
  mkdirSync(mediaDir, { recursive: true });
  let totalBytes = 0;
  const downloaded = [];
  const writtenPaths = [];

  try {
    for (let i = 0; i < media.length; i++) {
      const item = media[i];
      if (!item || typeof item.url !== 'string' || !item.url) {
        throw Object.assign(new Error(`MEDIA_INVALID: media[${i}] missing url`), { code: 'MEDIA_INVALID' });
      }
      if (item.scene_n !== undefined && item.scene_n !== null && (!Number.isSafeInteger(item.scene_n) || item.scene_n < 0)) {
        throw Object.assign(new Error(`MEDIA_INVALID: media[${i}] invalid scene_n`), { code: 'MEDIA_INVALID' });
      }
      const res = await fetchWithSafeRedirects(
        item.url,
        { method: 'GET' },
        {
          allowPrivateHosts,
          allowedOrigins,
          serverOrigin,
          token,
          timeoutMs,
          fetchFn,
          errorCode: 'MEDIA_URL_BLOCKED',
        },
      );
      if (!res.ok) {
        throw Object.assign(
          new Error(`MEDIA_DOWNLOAD_FAILED: HTTP ${res.status} for asset ${item.asset_id || i}`),
          { code: 'MEDIA_DOWNLOAD_FAILED' },
        );
      }
      const clHeader = res.headers?.get?.('content-length');
      const cl = clHeader !== null && clHeader !== undefined && clHeader !== '' ? Number(clHeader) : NaN;
      if (Number.isFinite(cl) && cl > 0 && totalBytes + cl > maxTotalBytes) {
        throw Object.assign(
          new Error(`MEDIA_TOO_LARGE: media content-length exceeds ${maxTotalBytes} byte cap`),
          { code: 'MEDIA_TOO_LARGE' },
        );
      }
      const buf = Buffer.from(await res.arrayBuffer());
      totalBytes += buf.byteLength;
      if (totalBytes > maxTotalBytes) {
        throw Object.assign(
          new Error(`MEDIA_TOO_LARGE: downloaded media exceeded ${maxTotalBytes} byte cap`),
          { code: 'MEDIA_TOO_LARGE' },
        );
      }
      const actualSha = createHash('sha256').update(buf).digest('hex');
      if (item.sha256) {
        const expectedSha = String(item.sha256).replace(/^sha256:/i, '').toLowerCase();
        if (actualSha !== expectedSha) {
          throw Object.assign(
            new Error(`MEDIA_INTEGRITY: sha256 mismatch for asset ${item.asset_id || i}`),
            { code: 'MEDIA_INTEGRITY' },
          );
        }
      }
      const safeAsset = String(item.asset_id || `asset_${i}`).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 60);
      const safeRole = String(item.role || 'media').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 32) || 'media';
      const ext = guessMediaExt(item, res.headers?.get?.('content-type') || '');
      const localPath = assertInsideDir(
        mediaDir,
        join(mediaDir, `s${item.scene_n ?? 0}-${safeRole}-${safeAsset}${ext}`),
        'MEDIA_INVALID',
      );
      writeFileSync(localPath, buf);
      writtenPaths.push(localPath);
      downloaded.push({
        ...item,
        localPath,
        bytes: buf.byteLength,
        sha256: actualSha,
      });
    }
    return downloaded;
  } catch (err) {
    for (const p of writtenPaths) {
      try { rmSync(p, { force: true }); } catch {}
    }
    throw err;
  }
}

export function applyDownloadedMediaToStoryboard(storyboard, downloaded = []) {
  if (!Array.isArray(downloaded) || downloaded.length === 0) return storyboard;
  const copy = {
    ...storyboard,
    scenes: storyboard.scenes.map((scene) => ({ ...scene })),
  };
  for (const item of downloaded) {
    if (item.scene_n === 0 && item.role === 'avatar') {
      copy.avatar_video_path = item.localPath;
      continue;
    }
    const scene = copy.scenes.find((s) => s.n === item.scene_n);
    if (!scene) continue;
    if (item.role === 'footage' || item.role === 'motion' || item.role === 'avatar') {
      scene.video_clip = item.localPath;
    } else if (item.role === 'still') {
      scene.background_image = item.localPath;
    } else if (item.role === 'pip') {
      scene.pip_video = item.localPath;
    } else if (item.role === 'secondary') {
      scene.secondary_media_path = item.localPath;
    }
  }
  return copy;
}

/*
 * Hands-free PiP: a storyboard may point at a remote talking-head clip instead of shipping it in claim.media.
 *   storyboard.pip_video_url / storyboard.character.pip_video_url -> default bubble for every scene
 *   scene.pip_video_url                                           -> per-scene override
 * Each unique URL is downloaded once into <jobDir>/media (pip-source.<ext> or scene-<n>-pip.<ext>) and wired
 * into scene.pip_video for scenes that do not already carry a local pip_video, so render-scene.mjs + lipsyncWithFal
 * run end-to-end without a human copying files around.
 */
function isRemoteUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return false;
  try {
    const u = new URL(value.trim());
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export function collectPipVideoUrls(storyboard) {
  const globalRaw = storyboard?.pip_video_url ?? storyboard?.character?.pip_video_url ?? null;
  const globalUrl = isRemoteUrl(globalRaw) ? globalRaw.trim() : null;
  const sceneUrls = new Map();
  const unique = new Set();
  if (globalUrl) unique.add(globalUrl);
  for (const scene of Array.isArray(storyboard?.scenes) ? storyboard.scenes : []) {
    if (!isRemoteUrl(scene?.pip_video_url)) continue;
    const url = scene.pip_video_url.trim();
    sceneUrls.set(scene.n, url);
    unique.add(url);
  }
  return { globalUrl, sceneUrls, uniqueUrls: [...unique] };
}

export async function downloadPipVideos({
  storyboard,
  jobDir,
  token = null,
  serverOrigin = null,
  allowPrivateHosts = false,
  allowedOrigins = [],
  timeoutMs = DEFAULT_MEDIA_TIMEOUT_MS,
  maxTotalBytes = 1024 * 1024 * 1024,
  fetchFn = fetch,
  logFn = () => {},
}) {
  const plan = collectPipVideoUrls(storyboard);
  if (plan.uniqueUrls.length === 0) {
    return { storyboard, downloaded: [] };
  }
  const mediaDir = join(jobDir, 'media');
  mkdirSync(mediaDir, { recursive: true });
  const localByUrl = new Map();
  const downloaded = [];
  const writtenPaths = [];
  let totalBytes = 0;

  try {
    for (const url of plan.uniqueUrls) {
      const sceneN = url === plan.globalUrl
        ? null
        : [...plan.sceneUrls.entries()].find(([, u]) => u === url)?.[0];
      if (sceneN !== null && sceneN !== undefined && (!Number.isSafeInteger(sceneN) || sceneN <= 0)) {
        throw Object.assign(new Error(`PIP_INVALID: invalid scene.n '${sceneN}'`), { code: 'PIP_INVALID' });
      }
      const res = await fetchWithSafeRedirects(
        url,
        { method: 'GET' },
        {
          allowPrivateHosts,
          allowedOrigins,
          serverOrigin,
          token,
          timeoutMs,
          fetchFn,
          errorCode: 'PIP_URL_BLOCKED',
        },
      );
      if (!res.ok) {
        throw Object.assign(
          new Error(`PIP_DOWNLOAD_FAILED: HTTP ${res.status} for pip_video_url`),
          { code: 'PIP_DOWNLOAD_FAILED' },
        );
      }
      const clHeader = res.headers?.get?.('content-length');
      const cl = clHeader !== null && clHeader !== undefined && clHeader !== '' ? Number(clHeader) : NaN;
      if (Number.isFinite(cl) && cl > 0 && totalBytes + cl > maxTotalBytes) {
        throw Object.assign(
          new Error(`MEDIA_TOO_LARGE: pip_video_url content-length exceeded ${maxTotalBytes} byte cap`),
          { code: 'MEDIA_TOO_LARGE' },
        );
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.byteLength === 0) {
        throw Object.assign(new Error('PIP_DOWNLOAD_FAILED: pip_video_url returned an empty body'), { code: 'PIP_DOWNLOAD_FAILED' });
      }
      totalBytes += buf.byteLength;
      if (totalBytes > maxTotalBytes) {
        throw Object.assign(
          new Error(`MEDIA_TOO_LARGE: pip_video_url downloads exceeded ${maxTotalBytes} byte cap`),
          { code: 'MEDIA_TOO_LARGE' },
        );
      }
      const ext = guessMediaExt({ url, role: 'pip' }, res.headers?.get?.('content-type') || '');
      const fileName = sceneN === null || sceneN === undefined ? `pip-source${ext}` : `scene-${sceneN}-pip${ext}`;
      const localPath = assertInsideDir(mediaDir, join(mediaDir, fileName), 'PIP_INVALID');
      writeFileSync(localPath, buf);
      writtenPaths.push(localPath);
      localByUrl.set(url, localPath);
      downloaded.push({ url, localPath, bytes: buf.byteLength, scene_n: sceneN ?? 0 });
    }
  } catch (err) {
    for (const p of writtenPaths) {
      try { rmSync(p, { force: true }); } catch {}
    }
    throw err;
  }

  const copy = {
    ...storyboard,
    scenes: storyboard.scenes.map((scene) => ({ ...scene })),
  };
  let wired = 0;
  for (const scene of copy.scenes) {
    if (typeof scene.pip_video === 'string' && scene.pip_video) continue;
    const url = plan.sceneUrls.get(scene.n) || plan.globalUrl;
    if (!url) continue;
    scene.pip_video = localByUrl.get(url);
    wired += 1;
  }
  logFn(`[zara-runner] Downloaded ${downloaded.length} pip_video_url clip(s) (${totalBytes} bytes) and wired pip_video on ${wired} scene(s)`);
  return { storyboard: copy, downloaded };
}

/*
 * Avatar jobs need their A-roll source before any voice/render spend:
 *   heygen -> claim.media must deliver scene_n=0 role="avatar" (hydrated to avatar_video_path)
 *   fal    -> avatar_video_path or a video_clip on an avatar scene to lip-sync over
 * Throws AVATAR_MEDIA_MISSING so the server gets a precise fail code instead of a generic render error.
 */
export function assertAvatarMediaReady(storyboard) {
  if (storyboard?.mode !== 'avatar') return { required: false, provider: null, avatarScenes: 0 };
  const plan = planAvatarSegments(storyboard);
  const provider = plan.provider || null;
  const hasMaster = typeof storyboard.avatar_video_path === 'string' && storyboard.avatar_video_path.length > 0;
  const avatarSceneNums = new Set(plan.avatarScenes.map((s) => s.scene_n));
  const hasSceneClip = (storyboard.scenes || []).some((s) => avatarSceneNums.has(s.n) && typeof s.video_clip === 'string' && s.video_clip);
  const ready = provider === 'fal' ? hasMaster || hasSceneClip : hasMaster;
  if (!ready) {
    const hint = provider === 'heygen'
      ? 'HeyGen avatar MP4 (claim.media scene_n=0, role="avatar") was not delivered'
      : provider === 'fal'
        ? 'no base avatar clip for fal lipsync (avatar_video_path or avatar-scene video_clip)'
        : 'avatar_video_path was not delivered';
    throw Object.assign(new Error(`AVATAR_MEDIA_MISSING: ${hint}`), { code: 'AVATAR_MEDIA_MISSING' });
  }
  return { required: true, provider, avatarScenes: plan.avatarScenes.length, brollScenes: plan.brollScenes.length };
}

export async function syncVoicesToServer({
  serverUrl,
  token,
  businessIds = [],
  apiKey,
  apiBase = process.env.ELEVENLABS_API_BASE || 'https://api.elevenlabs.io/v1',
  fetchFn = fetch,
  logFn = () => {},
}) {
  const targets = Array.isArray(businessIds) ? businessIds.filter(Boolean) : [];
  if (!apiKey || targets.length === 0) {
    return { synced: 0, voicesCount: 0, skipped: true };
  }
  const base = apiBase.replace(/\/$/, '').replace(/\/v1$/, '');
  const secrets = [token, apiKey];
  const collected = [];
  let nextPageToken = null;
  let useV1Fallback = false;

  for (let page = 0; page < 5 && collected.length < 500; page++) {
    const q = new URLSearchParams({ page_size: '100', include_total_count: 'false' });
    if (nextPageToken) q.set('next_page_token', nextPageToken);
    const v2Url = `${base}/v2/voices?${q.toString()}`;
    const res = await fetchFn(v2Url, {
      method: 'GET',
      headers: { 'xi-api-key': apiKey, accept: 'application/json' },
    });
    if (res.status === 404 && page === 0) {
      useV1Fallback = true;
      break;
    }
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(scrubSecrets(`ElevenLabs voice list failed (HTTP ${res.status}): ${errText.slice(0, 200)}`, secrets));
    }
    const body = await res.json();
    const list = Array.isArray(body?.voices) ? body.voices : [];
    for (const v of list) {
      if (collected.length >= 500) break;
      if (!v?.voice_id || !v?.name) continue;
      collected.push({
        voice_id: String(v.voice_id).slice(0, 64),
        name: String(v.name).slice(0, 120),
        category: String(v.category || '').slice(0, 40),
        preview_url: typeof v.preview_url === 'string' ? v.preview_url.slice(0, 500) : null,
        labels: v.labels && typeof v.labels === 'object' ? v.labels : {},
      });
    }
    nextPageToken = body?.next_page_token || null;
    if (!body?.has_more || !nextPageToken) break;
  }

  if (useV1Fallback) {
    const res = await fetchFn(`${base}/v1/voices`, {
      method: 'GET',
      headers: { 'xi-api-key': apiKey, accept: 'application/json' },
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(scrubSecrets(`ElevenLabs v1 voice list failed (HTTP ${res.status}): ${errText.slice(0, 200)}`, secrets));
    }
    const body = await res.json();
    for (const v of (Array.isArray(body?.voices) ? body.voices : []).slice(0, 500)) {
      if (!v?.voice_id || !v?.name) continue;
      collected.push({
        voice_id: String(v.voice_id).slice(0, 64),
        name: String(v.name).slice(0, 120),
        category: String(v.category || '').slice(0, 40),
        preview_url: typeof v.preview_url === 'string' ? v.preview_url.slice(0, 500) : null,
        labels: v.labels && typeof v.labels === 'object' ? v.labels : {},
      });
    }
  }

  const serverBase = serverUrl.replace(/\/$/, '');
  let synced = 0;
  for (const businessId of targets) {
    const res = await postJson(
      `${serverBase}/runner/voices/sync`,
      token,
      { businessId, voices: collected },
      fetchFn,
    );
    if (!res.ok) {
      throw new Error(scrubSecrets(`Voice sync failed (HTTP ${res.status}) for business ${businessId}`, secrets));
    }
    synced++;
  }
  logFn(`[zara-runner] Synced ${collected.length} ElevenLabs voices for ${synced} business(es)`);
  return { synced, voicesCount: collected.length, skipped: false };
}

function captureEnv(keys) {
  const snapshot = {};
  for (const k of keys) {
    snapshot[k] = Object.prototype.hasOwnProperty.call(process.env, k) ? process.env[k] : undefined;
  }
  return snapshot;
}

function restoreEnv(snapshot) {
  for (const [k, v] of Object.entries(snapshot)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

// "*" asks the server for the oldest queued job across every business this runner key may serve.
export const WILDCARD_BUSINESS_ID = '*';

export async function runOnce({
  serverUrl,
  token,
  businessId,
  keyMode = process.env.ZARA_RUNNER_KEY_MODE || 'local',
  allowDevVoiceOverride = process.env.ZARA_RUNNER_DEV === '1',
  voiceProvider,
  voiceId,
  runnerId = getRunnerId(),
  engineCommit = getEngineCommit(),
  workRoot = join(tmpdir(), 'zara-runner'),
  heartbeatIntervalMs = 30_000,
  renderFn = renderStoryboard,
  fetchFn = fetch,
  readSecretFn = readKeychainSecret,
  logFn = console.log,
  allowPrivateHosts = false,
}) {
  if (!['local', 'zara'].includes(keyMode)) {
    throw Object.assign(new Error(`INVALID_KEY_MODE: expected 'local' or 'zara', got '${keyMode}'`), {
      code: 'INVALID_KEY_MODE',
    });
  }
  if (voiceId && !allowDevVoiceOverride) {
    throw Object.assign(
      new Error('VOICE_OVERRIDE_FORBIDDEN: global voice override is disabled; approved storyboard voice is authoritative (set ZARA_RUNNER_DEV=1 for local dev only)'),
      { code: 'VOICE_OVERRIDE_FORBIDDEN' },
    );
  }

  const base = serverUrl.replace(/\/$/, '');
  const serverOrigin = new URL(base).origin;
  const allowedOrigins = isPrivateOrLoopbackHost(new URL(base).hostname) ? [serverOrigin] : [];
  const claimBody = {
    ...(businessId ? { businessId } : {}),
    key_mode: keyMode,
    runner_id: runnerId,
  };
  const claimRes = await postJson(`${base}/runner/claim`, token, claimBody, fetchFn);
  if (claimRes.status === 204) {
    return { status: 'idle' };
  }
  if (!claimRes.ok) {
    throw new Error(`Claim failed with HTTP ${claimRes.status}`);
  }
  const claim = await claimRes.json();
  const {
    job_id,
    storyboard,
    style_profile,
    video_upload_url,
    cover_upload_url,
    contact_sheet_upload_url,
    key_mode: claimKeyMode,
    proxy_token: proxyToken,
    media: claimMedia,
  } = claim;
  // job_id becomes a folder under workRoot and a path segment in every job URL, so it must be a plain label.
  if (typeof job_id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(job_id)) {
    throw Object.assign(new Error('INVALID_JOB_ID: claim returned an unsafe or missing job_id'), { code: 'INVALID_JOB_ID' });
  }
  // A wildcard claim learns its business from the claimed job; every follow-up call must carry that real ID.
  const isWildcardClaim = businessId === WILDCARD_BUSINESS_ID;
  const claimedBusinessId = claim.business_id || storyboard?.business_id;
  const resolvedBusinessId = isWildcardClaim ? claimedBusinessId : businessId || claimedBusinessId;
  if (isWildcardClaim && !resolvedBusinessId) {
    throw new Error(`Wildcard claim for job ${job_id} did not return a business_id; update the Zara Studio server.`);
  }

  let currentState = 'claimed';
  let currentProgress = 5;
  const knownSecrets = [token];
  if (proxyToken) knownSecrets.push(proxyToken);

  const envBackup = captureEnv([
    'ELEVENLABS_API_KEY',
    'ELEVENLABS_API_BASE',
    'FAL_KEY',
    'FAL_QUEUE_BASE',
    'FAL_STORAGE_BASE',
  ]);

  const withBiz = (payload) => (resolvedBusinessId ? { businessId: resolvedBusinessId, ...payload } : payload);

  const sendHeartbeat = async (state = currentState, progress = currentProgress) => {
    currentState = state;
    currentProgress = progress;
    try {
      await postJson(
        `${base}/runner/jobs/${job_id}/heartbeat`,
        token,
        withBiz({ state, progress, runner_id: runnerId }),
        fetchFn,
      );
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
    if (claimKeyMode && claimKeyMode !== keyMode) {
      throw Object.assign(
        new Error(`KEY_MODE_MISMATCH: job expects key_mode='${claimKeyMode}' but runner is in '${keyMode}' mode`),
        { code: 'KEY_MODE_MISMATCH' },
      );
    }

    const baseStoryboard = voiceId && allowDevVoiceOverride
      ? {
          ...storyboard,
          voice: {
            ...storyboard.voice,
            provider: voiceProvider || 'elevenlabs',
            voice_id: voiceId,
            draft: false,
          },
        }
      : storyboard;

    const sbErrs = validateStoryboardContract(baseStoryboard);
    if (sbErrs.length) {
      throw Object.assign(new Error(`INVALID_STORYBOARD: ${sbErrs.join('; ')}`), { code: 'INVALID_STORYBOARD' });
    }
    const spErrs = validateStyleProfileContract(style_profile);
    if (spErrs.length) {
      throw Object.assign(new Error(`INVALID_STYLE: ${spErrs.join('; ')}`), { code: 'INVALID_STYLE' });
    }

    const downloadedMedia = await downloadClaimMedia({
      media: claimMedia,
      jobDir,
      token,
      serverOrigin,
      allowPrivateHosts,
      allowedOrigins,
      fetchFn,
    });
    const mediaStoryboard = applyDownloadedMediaToStoryboard(baseStoryboard, downloadedMedia);
    const { storyboard: effectiveStoryboard } = await downloadPipVideos({
      storyboard: mediaStoryboard,
      jobDir,
      token,
      serverOrigin,
      allowPrivateHosts,
      allowedOrigins,
      fetchFn,
      logFn,
    });

    const avatarPlan = assertAvatarMediaReady(effectiveStoryboard);
    if (avatarPlan.required) {
      logFn(`[zara-runner] Avatar A-roll job ${job_id}: provider=${avatarPlan.provider || 'master-clip'}, avatar scenes=${avatarPlan.avatarScenes}, B-roll scenes=${avatarPlan.brollScenes}`);
    }

    const needsElevenLabs =
      effectiveStoryboard.voice?.provider === 'elevenlabs' ||
      Boolean(effectiveStoryboard.audio?.sfx?.length) ||
      Boolean(effectiveStoryboard.audio?.music);
    const needsFal = Boolean(
      effectiveStoryboard.pip_lipsync ||
      effectiveStoryboard.scenes.some((s) => s.pip_lipsync) ||
      (effectiveStoryboard.mode === 'avatar' && effectiveStoryboard.character?.provider === 'fal'),
    );

    await sendHeartbeat('voicing', 20);
    if (keyMode === 'local') {
      if (needsElevenLabs) {
        const elevenKey = readSecretFn('elevenlabs-api');
        if (!elevenKey) {
          throw Object.assign(new Error('KEY_MISSING: elevenlabs-api key not found in Keychain or env'), { code: 'KEY_MISSING' });
        }
        knownSecrets.push(elevenKey);
        process.env.ELEVENLABS_API_KEY = elevenKey;
      }
      if (needsFal) {
        const falKey = readSecretFn('fal-api');
        if (!falKey) {
          throw Object.assign(new Error('KEY_MISSING: fal-api key not found in Keychain or env'), { code: 'KEY_MISSING' });
        }
        knownSecrets.push(falKey);
        process.env.FAL_KEY = falKey;
      }
    } else if (keyMode === 'zara') {
      if ((needsElevenLabs || needsFal) && !proxyToken) {
        throw Object.assign(new Error('KEY_MISSING: proxy_token missing in zara key_mode claim'), { code: 'KEY_MISSING' });
      }
      if (proxyToken) {
        process.env.ELEVENLABS_API_BASE = `${base}/runner/jobs/${job_id}/proxy/elevenlabs/v1`;
        process.env.ELEVENLABS_API_KEY = proxyToken;
        process.env.FAL_QUEUE_BASE = `${base}/runner/jobs/${job_id}/proxy/fal/queue`;
        process.env.FAL_STORAGE_BASE = `${base}/runner/jobs/${job_id}/proxy/fal/storage/upload/initiate?storage_type=fal-cdn-v3`;
        process.env.FAL_KEY = proxyToken;
      }
    }

    await sendHeartbeat('rendering', 45);
    const manifest = await renderFn({ storyboard: effectiveStoryboard, styleProfile: style_profile, outDir: jobDir });

    await sendHeartbeat('uploading', 80);
    const asset_upload_id = await putFile(video_upload_url, manifest.video_path, 'video/mp4', token, fetchFn, { serverOrigin });
    const cover_upload_id = await putFile(cover_upload_url, manifest.cover_path, 'image/jpeg', token, fetchFn, { serverOrigin });
    const contact_sheet_upload_id = await putFile(contact_sheet_upload_url, manifest.contact_sheet_path, 'image/jpeg', token, fetchFn, { serverOrigin });

    const completeBody = {
      asset_upload_id,
      cover_upload_id,
      cover_timestamp_ms: manifest.cover_timestamp_ms,
      frame0_clean: true,
      contact_sheet_upload_id,
      duration_s: manifest.duration_s,
      bytes: manifest.bytes,
      engine_commit: engineCommit,
      runner_id: runnerId,
      ...(manifest.voice_backend ? { voice_backend: manifest.voice_backend } : {}),
      ...(manifest.voice_model_used !== undefined ? { voice_model_used: manifest.voice_model_used } : {}),
    };

    const completeRes = await postJson(`${base}/runner/jobs/${job_id}/complete`, token, withBiz(completeBody), fetchFn);
    if (!completeRes.ok) {
      throw new Error(`Complete rejected (${completeRes.status})`);
    }
    logFn(scrubSecrets(`Completed job ${job_id} (${manifest.duration_s}s, ${manifest.bytes} bytes, commit ${engineCommit})`, knownSecrets));
    return { status: 'completed', job_id, business_id: resolvedBusinessId, completeBody };
  } catch (err) {
    const code = err?.code || 'RENDER_FAILED';
    const safeMsg = scrubSecrets(err?.message || String(err), knownSecrets).slice(0, 1000);
    logFn(scrubSecrets(`Failed job ${job_id}: ${code} - ${safeMsg}`, knownSecrets));
    try {
      await postJson(`${base}/runner/jobs/${job_id}/fail`, token, withBiz({ code, message: safeMsg }), fetchFn);
    } catch {}
    return { status: 'failed', job_id, business_id: resolvedBusinessId, code, message: safeMsg };
  } finally {
    clearInterval(hbTimer);
    restoreEnv(envBackup);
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
  const token = flags.token || process.env.ZARA_RUNNER_TOKEN || readKeychainSecret('zara-runner-token');
  const wildcardEnv = String(process.env.ZARA_RUNNER_BUSINESS_IDS || '')
    .split(',')
    .some((part) => part.trim() === WILDCARD_BUSINESS_ID);
  const businessId = flags.business || process.env.ZARA_RUNNER_BUSINESS_ID || (wildcardEnv ? WILDCARD_BUSINESS_ID : undefined);
  const keyMode = flags['key-mode'] || process.env.ZARA_RUNNER_KEY_MODE || 'local';
  const voiceProvider = flags['voice-provider'] || process.env.ZARA_RUNNER_VOICE_PROVIDER;
  const voiceId = flags['voice-id'] || process.env.ZARA_RUNNER_VOICE_ID;
  if (!serverUrl || !token) {
    console.error('Usage: zara-runner --server <url> --token <bearer-token> [--business <id>|"*"] [--key-mode local|zara] [--once]');
    process.exit(1);
  }
  const res = await runOnce({ serverUrl, token, businessId, keyMode, voiceProvider, voiceId });
  console.log(JSON.stringify(res));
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
