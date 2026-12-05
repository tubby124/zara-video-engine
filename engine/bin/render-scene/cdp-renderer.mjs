/*
 * Headless Chrome & CDP PNG rendering with isolated per-invocation --user-data-dir and retry on transient failures.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ASPECT_DIMENSIONS, runOrThrow } from './layout-and-constants.mjs';

const MAX_HTML_TO_PNG_RETRIES = 2;

export function renderHtmlToPng(chromeBin, htmlPath, pngPath, dims = ASPECT_DIMENSIONS['9:16'], opts = {}) {
  const runFn = opts.runOrThrowFn || runOrThrow;
  const mkdtempFn = opts.mkdtempSyncFn || mkdtempSync;
  const rmFn = opts.rmSyncFn || rmSync;
  const existsFn = opts.existsSyncFn || existsSync;
  const statFn = opts.statSyncFn || statSync;
  const maxRetries = Number.isInteger(opts.maxRetries) ? opts.maxRetries : MAX_HTML_TO_PNG_RETRIES;

  let lastErr = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const userDataDir = mkdtempFn(join(tmpdir(), 'zara-chrome-'));
    try {
      runFn(chromeBin, [
        '--headless=new',
        '--disable-gpu',
        '--no-sandbox',
        '--hide-scrollbars',
        '--no-first-run',
        '--no-default-browser-check',
        `--user-data-dir=${userDataDir}`,
        `--window-size=${dims.width},${dims.height}`,
        `--screenshot=${pngPath}`,
        `file://${htmlPath}`,
      ], `Chrome screenshot ${pngPath}`);

      if (!existsFn(pngPath) || statFn(pngPath).size <= 0) {
        throw new Error(`Chrome screenshot ${pngPath} produced empty or missing PNG`);
      }
      return;
    } catch (err) {
      lastErr = err;
    } finally {
      try {
        rmFn(userDataDir, { recursive: true, force: true });
      } catch {}
    }
  }
  throw lastErr;
}

export async function renderOverlayPngsWithCdp(chromeBin, tasks, dims = ASPECT_DIMENSIONS['9:16'], opts = {}) {
  if (!tasks || tasks.length === 0) return;
  const spawnFn = opts.spawnFn || spawn;
  const mkdtempFn = opts.mkdtempSyncFn || mkdtempSync;
  const rmFn = opts.rmSyncFn || rmSync;
  const fetchFn = opts.fetchFn || fetch;
  const WebSocketCtor = opts.WebSocketCtor || WebSocket;
  const writeFn = opts.writeFileSyncFn || writeFileSync;

  const userDataDir = mkdtempFn(join(tmpdir(), 'zara-chrome-cdp-'));
  const chrome = spawnFn(chromeBin, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${userDataDir}`,
    '--remote-debugging-port=0',
    `--window-size=${dims.width},${dims.height}`,
    'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });

  let ws = null;
  try {
    const port = await new Promise((resolvePort, rejectPort) => {
      let buf = '';
      const timer = setTimeout(() => rejectPort(new Error('Chrome CDP port timeout')), 10_000);
      chrome.stderr.on('data', (chunk) => {
        buf += chunk.toString();
        const m = buf.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
        if (m) {
          clearTimeout(timer);
          resolvePort(Number(m[1]));
        }
      });
      chrome.on('exit', (code) => {
        clearTimeout(timer);
        rejectPort(new Error(`Chrome exited early (${code})`));
      });
    });

    const targetsRes = await fetchFn(`http://127.0.0.1:${port}/json/list`);
    const targets = await targetsRes.json();
    const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
    if (!pageTarget?.webSocketDebuggerUrl) {
      throw new Error('No Chrome CDP page target found');
    }

    ws = new WebSocketCtor(pageTarget.webSocketDebuggerUrl);
    await new Promise((resolveOpen, rejectOpen) => {
      ws.addEventListener('open', resolveOpen, { once: true });
      ws.addEventListener('error', rejectOpen, { once: true });
    });

    let nextId = 1;
    const pending = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message || 'CDP error'));
        else res(msg.result);
      }
    });

    const sendCdp = (method, params = {}) => new Promise((res, rej) => {
      const id = nextId++;
      pending.set(id, { res, rej });
      ws.send(JSON.stringify({ id, method, params }));
    });

    await sendCdp('Page.enable');
    const { frameTree } = await sendCdp('Page.getFrameTree');
    const frameId = frameTree.frame.id;
    await sendCdp('Emulation.setDeviceMetricsOverride', {
      width: dims.width,
      height: dims.height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await sendCdp('Emulation.setDefaultBackgroundColorOverride', {
      color: { r: 0, g: 0, b: 0, a: 0 },
    });

    for (const task of tasks) {
      await sendCdp('Page.setDocumentContent', { frameId, html: task.html });
      await sendCdp('Runtime.evaluate', { expression: 'document.fonts.ready', awaitPromise: true });
      const { data } = await sendCdp('Page.captureScreenshot', { format: 'png', omitBackground: true });
      writeFn(task.pngPath, Buffer.from(data, 'base64'));
    }
  } finally {
    try { ws?.close(); } catch {}
    try { chrome.kill('SIGKILL'); } catch {}
    try { rmFn(userDataDir, { recursive: true, force: true }); } catch {}
  }
}
