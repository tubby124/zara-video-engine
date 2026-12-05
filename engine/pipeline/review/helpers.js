// Shared constants, pure formatting/timeline helpers, and lightweight DOM/fetch utilities for the review UI.

export const KIND_INFO = {
  change: { label: 'Change it', hint: 'Tell Claude what to do differently in this part.', ask: 'What should change? e.g. make this chart bigger' },
  cut: { label: 'Remove it', hint: 'This part comes out of the video.', ask: 'Anything to add? e.g. cut the pause before "First"' },
  keep: { label: 'Keep it', hint: 'Leave this part exactly as it is.', ask: 'Optional: what you like about it' },
  question: { label: 'Ask a question', hint: 'Claude answers you here; nothing in the video changes.', ask: 'Your question, e.g. why is the text orange here?' },
};

export const STATUS_NAMES = { open: 'Open', 'in-progress': 'In progress', done: 'Done' };
export const JOB_NAMES = {
  trimming: '✂ Cutting',
  editing: 'Claude is editing',
  rendering: 'Rendering',
  queued: 'Waiting to splice in',
  assembling: 'Splicing in',
  done: 'Updated ✓',
  failed: 'Failed',
};
export const ACTIVE_JOB_STATES = new Set(['trimming', 'editing', 'rendering', 'queued', 'assembling']);
export const CUT_NAMES = { sending: 'Starting', queued: 'Waiting for the cut before it', running: 'Cutting', done: 'Cut ✓' };
export const ROWS_KEY = 'review-all-rows';

export const clock = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

export const ago = (iso, nowMs = Date.now()) => {
  const s = (nowMs - Date.parse(iso)) / 1000;
  if (!(s >= 0)) return '';
  return s < 60 ? 'now' : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`;
};

export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const snapTime = (t, duration, fps) => Math.max(0, Math.min(duration, Math.round(t * fps) / fps));
export const pctOf = (t, duration) => `${t / duration * 100}%`;

export const mergeRanges = list => {
  const out = [];
  for (const [a, b] of [...list].sort((x, y) => x[0] - y[0])) {
    const l = out.at(-1);
    if (l && a <= l[1] + 1e-3) l[1] = Math.max(l[1], b);
    else out.push([a, b]);
  }
  return out;
};

export const moveTimeAfterTrims = (t, removedRanges) => {
  const ranges = removedRanges.map(([a, b]) => [Math.min(a, b), Math.max(a, b)]).sort((x, y) => x[0] - y[0]);
  let shift = 0;
  for (const [a, b] of ranges) {
    if (t >= b) shift += b - a;
    else if (t > a) return a - shift;
    else break;
  }
  return t - shift;
};

export const isMarkDone = (m, job) => {
  if (m.status === 'done') return true;
  return Boolean(job?.state === 'done' && (job.marks ?? []).includes(m.id) && Date.parse(m.updated ?? m.created) <= (job.finished ?? job.updated ?? 0));
};

export const isMarkLocked = (m, job, applyingSet) => !isMarkDone(m, job) && (ACTIVE_JOB_STATES.has(job?.state) || applyingSet.has(m.id));

export const formatVersionLabel = file => (
  file === 'cut.mp4' ? 'Latest version' : `Earlier: version ${file.replace(/^cut-v?|\.mp4$/g, '')}`
);

export const sanitizeDownloadName = (title, fallbackName) => (
  `${(title || fallbackName).replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 80) || fallbackName}.mp4`
);

export const chooseRulerStep = pxPerSec => (
  [.1, .2, .5, 1, 2, 5, 10, 30, 60].find(s => s * pxPerSec >= 46) ?? 60
);

export const computeTrimBarSummary = cuts => {
  const open = cuts.filter(c => c.state !== 'failed' && c.state !== 'done');
  const total = open.reduce((n, c) => n + c.b - c.a, 0);
  const running = open.filter(c => c.state === 'running' || c.state === 'sending').length;
  const waiting = open.filter(c => c.state === 'queued').length;
  const text = `✂ ${total.toFixed(2)} s · ${running ? `cutting ${running}` : ''}${running && waiting ? ' · ' : ''}${waiting ? `${waiting} waiting` : ''}`;
  return { openCount: open.length, total, running, waiting, text };
};

export const $ = id => document.getElementById(id);

/** Tiny element builder: h('div', {class: 'x', onclick}, child, 'text'). */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'style') el.style.cssText = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat(Infinity).filter(c => c != null && c !== false && c !== ''));
  return el;
}

export const svg = d => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  el.setAttribute('viewBox', '0 0 24 24');
  el.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', d);
  el.append(path);
  return el;
};

export const getJson = async (url, optional = false) => {
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok) {
    if (optional) return null;
    throw Error((await r.json().catch(() => ({}))).error || `${url}: ${r.status}`);
  }
  return r.json();
};

export const sendJson = async (method, url, data) => {
  const r = await fetch(url, {
    method,
    headers: { 'content-type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
  });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(out.error || `${r.status}`);
  return out;
};

let toastTimer;
export function toast(text, bad = false) {
  const t = $('toast');
  t.textContent = text;
  t.className = bad ? 'bad' : '';
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, bad ? 4000 : 1400);
}
