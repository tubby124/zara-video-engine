#!/usr/bin/env node
/*
 * Zara Video Engine — fal.ai LatentSync lip-sync helper & CLI
 * Pure Node 20 fetch client (no external npm dependencies).
 */
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Upload a local media file to fal.ai CDN storage and return its public file_url.
 */
export async function uploadToFalStorage({
  filePath,
  contentType,
  apiKey = process.env.FAL_KEY,
  storageBase = process.env.FAL_STORAGE_BASE || 'https://rest.fal.ai/storage/upload/initiate?storage_type=fal-cdn-v3',
}) {
  if (!apiKey) {
    throw new Error('KEY_MISSING: FAL_KEY is required when pip_lipsync is enabled');
  }
  const initiateRes = await fetch(storageBase, {
    method: 'POST',
    headers: {
      Authorization: `Key ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      file_name: basename(filePath),
      content_type: contentType,
    }),
  });
  if (!initiateRes.ok) {
    const errText = await initiateRes.text().catch(() => '');
    throw new Error(`fal storage initiate failed (HTTP ${initiateRes.status}): ${errText.slice(0, 300)}`);
  }
  const { upload_url: uploadUrl, file_url: fileUrl } = await initiateRes.json();
  if (!uploadUrl || !fileUrl) {
    throw new Error('fal storage initiate response missing upload_url or file_url');
  }

  const fileBuf = readFileSync(filePath);
  const putRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': contentType },
    body: fileBuf,
  });
  if (!putRes.ok) {
    const errText = await putRes.text().catch(() => '');
    throw new Error(`fal storage PUT failed (HTTP ${putRes.status}): ${errText.slice(0, 300)}`);
  }
  return fileUrl;
}

/**
 * Lip-sync a base video to an audio track using fal.ai queue API (default: fal-ai/latentsync).
 */
export async function lipsyncWithFal({
  videoPath,
  audioPath,
  outPath,
  apiKey = process.env.FAL_KEY,
  model = process.env.FAL_LIPSYNC_MODEL || 'fal-ai/latentsync',
  queueBase = process.env.FAL_QUEUE_BASE || 'https://queue.fal.run',
  storageBase = process.env.FAL_STORAGE_BASE,
  pollIntervalMs = 2500,
  timeoutMs = 360000,
}) {
  if (!apiKey) {
    throw new Error('KEY_MISSING: FAL_KEY is required when pip_lipsync is enabled');
  }

  const audioContentType = audioPath.toLowerCase().endsWith('.mp3') ? 'audio/mpeg' : 'audio/wav';
  const [videoUrl, audioUrl] = await Promise.all([
    uploadToFalStorage({ filePath: videoPath, contentType: 'video/mp4', apiKey, storageBase }),
    uploadToFalStorage({ filePath: audioPath, contentType: audioContentType, apiKey, storageBase }),
  ]);

  const base = queueBase.replace(/\/$/, '');
  const submitRes = await fetch(`${base}/${model}`, {
    method: 'POST',
    headers: {
      Authorization: `Key ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      video_url: videoUrl,
      audio_url: audioUrl,
    }),
  });
  if (!submitRes.ok) {
    const errText = await submitRes.text().catch(() => '');
    throw new Error(`fal queue submit failed (HTTP ${submitRes.status}): ${errText.slice(0, 300)}`);
  }

  const submitted = await submitRes.json();
  const requestId = submitted.request_id;
  if (!requestId) {
    throw new Error('fal queue submit response missing request_id');
  }
  const statusUrl = submitted.status_url || `${base}/${model}/requests/${requestId}/status`;
  const responseUrl = submitted.response_url || `${base}/${model}/requests/${requestId}`;

  const deadline = Date.now() + timeoutMs;
  while (true) {
    if (Date.now() > deadline) {
      throw new Error(`fal lipsync timed out after ${timeoutMs}ms (request_id=${requestId})`);
    }
    const statusRes = await fetch(statusUrl, {
      headers: { Authorization: `Key ${apiKey}` },
    });
    if (!statusRes.ok) {
      const errText = await statusRes.text().catch(() => '');
      throw new Error(`fal status poll failed (HTTP ${statusRes.status}): ${errText.slice(0, 300)}`);
    }
    const statusJson = await statusRes.json();
    if (statusJson.status === 'COMPLETED') {
      break;
    }
    if (statusJson.status === 'FAILED') {
      throw new Error(`fal lipsync failed (request_id=${requestId}): ${JSON.stringify(statusJson).slice(0, 300)}`);
    }
    await new Promise((r) => setTimeout(r, pollIntervalMs));
  }

  const resultRes = await fetch(responseUrl, {
    headers: { Authorization: `Key ${apiKey}` },
  });
  if (!resultRes.ok) {
    const errText = await resultRes.text().catch(() => '');
    throw new Error(`fal result fetch failed (HTTP ${resultRes.status}): ${errText.slice(0, 300)}`);
  }
  const result = await resultRes.json();
  const outVideoUrl = result?.video?.url || result?.video_url || result?.output?.video?.url || result?.output?.video_url;
  if (!outVideoUrl) {
    throw new Error(`fal result missing output video URL: ${JSON.stringify(result).slice(0, 300)}`);
  }

  const dlRes = await fetch(outVideoUrl);
  if (!dlRes.ok) {
    throw new Error(`fal output video download failed (HTTP ${dlRes.status})`);
  }
  const buf = Buffer.from(await dlRes.arrayBuffer());
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, buf);

  return {
    outPath,
    model,
    requestId,
    bytes: statSync(outPath).size,
  };
}

function parseCliArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--video' && argv[i + 1]) args.video = argv[++i];
    else if (token === '--audio' && argv[i + 1]) args.audio = argv[++i];
    else if (token === '--out' && argv[i + 1]) args.out = argv[++i];
    else if (token === '--model' && argv[i + 1]) args.model = argv[++i];
  }
  return args;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseCliArgs(process.argv.slice(2));
  if (!args.video || !args.audio || !args.out) {
    console.error('Usage: lipsync-fal.mjs --video <path> --audio <path> --out <path> [--model fal-ai/latentsync]');
    process.exit(1);
  }
  const res = await lipsyncWithFal({
    videoPath: args.video,
    audioPath: args.audio,
    outPath: args.out,
    model: args.model,
  });
  console.log(JSON.stringify(res, null, 2));
}
