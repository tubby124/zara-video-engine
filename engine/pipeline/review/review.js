// The review page: watch the finished video, see what is where, and mark the parts that should change.
//   /pipeline/review/                    the projects
//   /pipeline/review/?project=<name>     one project: player, timeline of its sections and lanes, marks
import { buildTimeline, buildFootageTimeline } from '/pipeline/timeline.js';
import { sectionsOf, lanesOf, within, touching, referenceOf, sectionAt, secs } from '/pipeline/sections.js';
import {
  $,
  h,
  getJson,
  sendJson,
  toast,
  ROWS_KEY,
  clock,
  plural,
  snapTime,
  pctOf,
  formatVersionLabel,
  sanitizeDownloadName,
  chooseRulerStep,
} from './helpers.js';
import { listProjects } from './projects-list.js';
import { createMarksPanel } from './marks-panel.js';
import { createTrimController } from './trim-controller.js';

const project = new URLSearchParams(location.search).get('project');

if (!project) await listProjects();
else {
  await review(project).catch(error => {
    $('title').textContent = 'Cannot open this project';
    $('list').hidden = false;
    $('list').replaceChildren(h('p', {}, error.message), h('p', {}, h('a', { href: '/pipeline/review/', style: 'color:var(--cyan)' }, 'All projects')));
    document.body.classList.add('listing');
  });
}

// ---------- one project ----------
async function review(name) {
  const base = `/projects/${name}/`;
  const api = `/api/projects/${name}/`;
  const storyboard = await getJson(base + 'storyboard.json', true);
  if (!storyboard) throw Error(`There is no project called “${name}” (no projects/${name}/storyboard.json).`);
  const words = storyboard.footage ? (await getJson(base + 'words.json', true))?.words ?? [] : [];
  const edl = storyboard.footage ? await getJson(base + 'edit/edl.json', true) : null;
  const ROUND = edl?.trims?.length ?? 0;
  const timeline = storyboard.footage ? buildFootageTimeline(storyboard, words, null) : buildTimeline(storyboard, 'all', await getJson(base + 'voice/voice.json', true));
  const sections = sectionsOf(storyboard, { words, timeline });
  const lanes = lanesOf(storyboard, timeline);
  const D = timeline.duration;
  const fps = timeline.format.fps;
  const video = $('video');
  const track = $('track');
  const scroll = $('scroll');
  const state = { jobs: {}, applying: new Set(), history: [], marks: [], versions: [], version: 'cut.mp4', sel: null, loop: false, zoom: 1, editing: null, filter: 'open', kind: 'change', time: 0, modified: 0 };

  document.title = `Review · ${storyboard.title || name}`;
  $('title').textContent = storyboard.title || name;
  $('draft-link').href = `/pipeline/draft/?project=${name}`;
  $('app').hidden = false;
  $('seek').max = String(D);
  const pct = t => pctOf(t, D);
  const snap = t => snapTime(t, D, fps);
  const ref = (start, end) => referenceOf(name, sections, start, end);

  // ----- player -----
  const hasVideo = () => Boolean(video.getAttribute('src'));
  const now = () => (hasVideo() ? Math.min(D, video.currentTime) : state.time);
  function seek(t) { t = Math.max(0, Math.min(D - .5 / fps, t)); state.time = t; if (hasVideo()) video.currentTime = t; }
  const step = n => { video.pause(); seek((Math.floor(now() * fps + 1e-3) + n + .5) / fps); };
  const toggle = () => {
    if (!hasVideo()) return;
    if (video.paused) {
      if (state.sel && state.loop && (now() < state.sel.start - .05 || now() >= state.sel.end - 1 / fps)) seek(state.sel.start);
      else if (now() >= D - 1.5 / fps) seek(0);
      video.play().catch(() => {});
    } else video.pause();
  };
  $('play').addEventListener('click', toggle);
  video.addEventListener('click', toggle);
  $('back1').addEventListener('click', () => step(-1));
  $('fwd1').addEventListener('click', () => step(1));
  $('seek').addEventListener('input', e => { video.pause(); seek(Number(e.target.value)); });
  $('speed').addEventListener('change', e => { video.playbackRate = Number(e.target.value); });
  $('loop').addEventListener('click', () => { state.loop = !state.loop; $('loop').setAttribute('aria-pressed', String(state.loop)); });
  $('mute').addEventListener('click', () => { video.muted = !video.muted; $('mute').setAttribute('aria-pressed', String(video.muted)); $('mute').textContent = video.muted ? 'Muted' : 'Sound'; });

  function showVersion(file) {
    const v = state.versions.find(x => x.file === file) ?? state.versions[0];
    const at = now();
    const playing = hasVideo() && !video.paused;
    $('novideo').hidden = Boolean(v);
    $('version-field').hidden = state.versions.length < 2;
    $('novideo').replaceChildren('There is no finished video for this project yet. Make it with', h('code', {}, `npm run make ${name}`));
    for (const id of ['play', 'back1', 'fwd1', 'mute', 'speed']) $(id).disabled = !v;
    if (!v) { video.removeAttribute('src'); return; }
    state.version = v.file;
    state.modified = v.modified;
    $('version').replaceChildren(...state.versions.map(x => h('option', { value: x.file, selected: x.file === v.file }, formatVersionLabel(x.file))));
    video.src = `${base}out/${v.file}?v=${v.modified}`;
    video.playbackRate = Number($('speed').value);
    video.addEventListener('loadedmetadata', () => { seek(at); if (playing) video.play().catch(() => {}); }, { once: true });
    thumbnails();
  }
  $('version').addEventListener('change', e => showVersion(e.target.value));

  // ----- timeline -----
  const rows = [];
  const row = (id, label, height, cls = '') => { const el = h('div', { class: `row ${cls}`, 'data-lane': id, style: `height:${height}px` }); rows.push({ id, label, height, el }); return el; };
  const ruler = row('ruler', '', 22, 'ruler');
  const secRow = row('sections', 'Sections', 92);
  const markRow = row('marks', 'Marks', 17);
  const tip = i => `${i.label} · ${i.point ? secs(i.at) : `${secs(i.start)}–${secs(i.end)}`} s${i.detail ? ' · ' + i.detail : ''}`;
  for (const lane of lanes) {
    const flat = ['words', 'sounds', 'transitions'].includes(lane.id);
    const ends = [];
    const placed = lane.items.map(item => { let r = flat ? 0 : ends.findIndex(end => end <= item.start + 1e-6); if (r < 0) r = ends.length; ends[r] = item.end; return { ...item, r }; });
    const el = row(lane.id, lane.label, Math.max(1, ends.length) * 17 + 4);
    for (const i of placed) {
      el.append(h('div', {
        class: `item${i.point ? ' point' : ''}${lane.id === 'words' ? ' word' + (i.emph ? ' emph' : '') : ''}${lane.id === 'transitions' ? ' mid' : ''}${i.hidden ? ' ghost' : ''}`,
        title: tip(i),
        style: `left:${pct(i.start)};width:${pct(i.end - i.start)};top:${3 + i.r * 17}px`,
        'data-start': i.start,
        'data-end': i.end,
      }, i.point ? '' : i.label.replace(/^[a-z0-9]+\//, '')));
    }
  }
  const sel = h('div', { id: 'sel', hidden: true });
  const head = h('div', { id: 'head' });
  track.replaceChildren(...rows.map(r => r.el), sel, head);
  $('labels').replaceChildren(...rows.map(r => h('div', { 'data-lane': r.id, style: `height:${r.height}px` }, r.label)));

  const setAllRows = on => {
    $('tl').classList.toggle('collapsed', !on);
    $('rows-toggle').setAttribute('aria-pressed', String(on));
    $('rows-toggle').textContent = on ? 'Show fewer rows' : 'Show all rows';
    try { localStorage.setItem(ROWS_KEY, on ? '1' : '0'); } catch {}
  };
  let allRows = false;
  try { allRows = localStorage.getItem(ROWS_KEY) === '1'; } catch {}
  setAllRows(allRows);
  $('rows-toggle').addEventListener('click', () => setAllRows($('tl').classList.contains('collapsed')));

  let drag = null;
  let dragged = false;
  const secEls = sections.map(s => {
    const el = h('button', {
      class: 'sec',
      style: `left:${pct(s.start)};width:calc(${pct(s.end - s.start)} - 2px)`,
      title: `${s.id} · ${s.title} · ${secs(s.start)}–${secs(s.end)} s${s.job ? ' · ' + s.job : ''}`,
      'data-id': s.id,
    }, s.job && h('span', { class: 'job' }, s.job), h('span', { class: 'n', hidden: true }), h('span', { class: 'txt' }, h('b', {}, s.title), h('span', {}, `${s.id} · ${secs(s.start)}–${secs(s.end)}`)));
    el.addEventListener('click', e => { if (e.shiftKey || state.ranging || dragged) return; select(s.start, s.end, true); });
    secRow.append(el);
    return el;
  });

  function drawRuler() {
    const px = track.clientWidth / D;
    const stepS = chooseRulerStep(px);
    ruler.replaceChildren(...Array.from({ length: Math.floor(D / stepS) + 1 }, (_, i) => h('div', { class: 'tick', style: `left:${pct(i * stepS)}` }, stepS < 1 ? (i * stepS).toFixed(1) : String(i * stepS))));
    for (const el of track.querySelectorAll('.item:not(.point)')) {
      el.classList.toggle('tight', (Number(el.dataset.end) - Number(el.dataset.start)) * px < (el.classList.contains('word') ? el.textContent.length * 6.1 + 3 : 16));
    }
  }
  function setZoom(z, anchor = null) {
    z = Math.max(1, Math.min(12, z));
    const view = scroll.clientWidth;
    const t = anchor ?? (scroll.scrollLeft + view / 2) / track.clientWidth * D;
    const offset = anchor == null ? view / 2 : anchor / D * track.clientWidth - scroll.scrollLeft;
    state.zoom = z;
    $('zoom').value = String(z);
    track.style.width = `${z * 100}%`;
    scroll.scrollLeft = t / D * track.clientWidth - offset;
    drawRuler();
  }
  $('zoom').addEventListener('input', e => setZoom(Number(e.target.value)));
  scroll.addEventListener('wheel', e => { if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault(); setZoom(state.zoom * Math.exp(-e.deltaY * .01), timeAt(e)); }, { passive: false });
  addEventListener('resize', drawRuler);
  const timeAt = e => Math.max(0, Math.min(D, (e.clientX - track.getBoundingClientRect().left) / track.clientWidth * D));

  $('range-mode').addEventListener('click', () => { state.ranging = !state.ranging; $('range-mode').setAttribute('aria-pressed', String(state.ranging)); track.classList.toggle('ranging', state.ranging); });
  track.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    const ranging = e.shiftKey || state.ranging;
    const t = timeAt(e);
    dragged = false;
    if (!ranging && e.target.closest('.sec, .mk')) return;
    drag = { ranging, t0: t, x0: e.clientX };
    track.setPointerCapture(e.pointerId);
    if (!ranging) { video.pause(); seek(t); }
  });
  track.addEventListener('pointermove', e => {
    if (!drag) return;
    const t = timeAt(e);
    if (Math.abs(e.clientX - drag.x0) > 3) dragged = true;
    if (drag.ranging) { if (dragged) select(snap(Math.min(drag.t0, t)), snap(Math.max(drag.t0, t)), false, false); }
    else seek(t);
  });
  const release = e => {
    if (!drag) return;
    const was = drag;
    drag = null;
    try { track.releasePointerCapture(e.pointerId); } catch {}
    if (!was.ranging && !state.loop && !state.editing) {
      const at = sectionAt(sections, now());
      if (!state.sel || now() < state.sel.start - .05 || now() >= state.sel.end + .05) select(at.start, at.end, false, false);
    }
    if (was.ranging) {
      if (dragged && state.sel && state.sel.end - state.sel.start >= 1.5 / fps) { select(state.sel.start, state.sel.end, true); if (state.ranging) $('range-mode').click(); }
      else { const s = sectionAt(sections, was.t0); select(s.start, s.end, true); }
    }
    setTimeout(() => { dragged = false; }, 0);
  };
  track.addEventListener('pointerup', release);
  track.addEventListener('pointercancel', release);
  track.addEventListener('dblclick', e => { const item = e.target.closest('.item'); if (item) select(snap(Number(item.dataset.start)), snap(Number(item.dataset.end)), true); });

  let marksPanel = null;
  function select(start, end, jump = false, focus = true) {
    state.sel = { start, end };
    if (focus && state.editing) marksPanel.stopEditing();
    if (jump) { seek(start); if (hasVideo()) video.play().catch(() => {}); }
    drawSelection();
  }
  function clearSelection() { state.sel = null; marksPanel.stopEditing(); drawSelection(); }
  $('clear').addEventListener('click', clearSelection);

  function drawSelection() {
    const s = state.sel;
    sel.hidden = !s;
    $('clear').hidden = true;
    $('composer').hidden = !s;
    for (const [i, el] of secEls.entries()) el.classList.toggle('selected', Boolean(s) && Math.abs(sections[i].start - s.start) < .02 && Math.abs(sections[i].end - s.end) < .02);
    $('here').replaceChildren();
    if (!s) {
      marksPanel.drawMarks();
      $('selection').replaceChildren(h('p', { class: 'empty' }, 'Click a section in the timeline below, then type what should change.'));
      return;
    }
    Object.assign(sel.style, { left: pct(s.start), width: pct(s.end - s.start) });
    const hit = touching(sections, s.start, s.end);
    const whole = hit.length === 1 && Math.abs(hit[0].start - s.start) < .02 && Math.abs(hit[0].end - s.end) < .02;
    const text = ref(s.start, s.end);
    const here = within(lanes, s.start, s.end);
    const said = (timeline.words ?? []).filter(w => w.start < s.end - .02 && w.end > s.start + .02).map(w => w.text).join(' ');
    $('selection').replaceChildren(
      h('h2', {}, whole ? hit[0].title : hit.length === 1 ? `Part of “${hit[0].title}”` : hit.length ? `${hit[0].title} → ${hit.at(-1).title}` : 'Custom range'),
      h('div', { class: 'range', title: `${text} · ${Math.round((s.end - s.start) * fps)} frames` }, `${clock(s.start)} – ${clock(s.end)}`));
    $('here').replaceChildren(said ? h('p', { class: 'said' }, h('q', {}, said)) : '', h('details', { class: 'onscreen' }, h('summary', {}, 'What’s on screen'),
      h('dl', { class: 'here' },
        here.filter(l => l.id !== 'words' && l.id !== 'zooms').map(l => [h('dt', {}, l.label), h('dd', {}, [...new Map(l.items.map(i => [i.label, i])).values()].slice(0, 12).map(i => h('span', { title: tip(i) }, i.label)), l.items.length > 12 && h('span', {}, `+${l.items.length - 12}`))]),
        here.filter(l => l.id === 'zooms').map(l => [h('dt', {}, 'Zooms'), h('dd', {}, h('span', {}, `${l.items.length} punch-in${l.items.length > 1 ? 's' : ''}`))]))));
    marksPanel.drawMarks();
  }

  async function thumbnails() {
    if (!state.versions.length) return;
    const times = sections.map(s => Math.round((s.start + (s.end - s.start) * .6) * 100) / 100);
    try {
      const { thumbs } = await sendJson('POST', api + 'thumbnails', { file: state.version, times });
      thumbs.forEach(t => { const i = times.indexOf(t.t); if (i >= 0 && t.url) secEls[i].style.backgroundImage = `url("${t.url}")`; });
    } catch (error) {
      console.warn('Thumbnails:', error.message);
    }
  }

  async function refresh() {
    const data = await getJson(api + 'review');
    const first = !state.versions.length && !state.loaded;
    state.loaded = true;
    data.marks = data.marks.filter(m => m.stage !== 'storyboard');
    const marksChanged = JSON.stringify(data.marks) !== JSON.stringify(state.marks);
    state.marks = data.marks;
    const before = state.versions.find(v => v.file === state.version)?.modified;
    state.versions = data.versions;
    const after = state.versions.find(v => v.file === state.version)?.modified;
    if (first || before !== after) { if (!first && after) toast('New render loaded'); showVersion(state.version); }
    const jobsChanged = JSON.stringify(data.jobs ?? {}) !== JSON.stringify(state.jobs);
    state.jobs = data.jobs ?? {};
    state.history = data.history ?? [];
    if (marksChanged || jobsChanged || first) marksPanel.drawMarks();
    marksPanel.drawJobs();
    marksPanel.drawHistory();
    if (before !== after && !first) thumbnails();
  }

  marksPanel = createMarksPanel({ base, api, ROUND, sections, secEls, markRow, touching, ref, pct, video, state, select, refresh });
  const trimCtrl = createTrimController({ name, api, edl, D, fps, ROUND, sections, sectionAt, secs, pct, snap, now, hasVideo, video, track, state, select, edit: marksPanel.edit, setKind: marksPanel.setKind, seek, refresh });

  // ----- keys -----
  addEventListener('keydown', e => {
    const typing = /^(TEXTAREA|INPUT|SELECT)$/.test(document.activeElement?.tagName) && document.activeElement.type !== 'range';
    if (e.key === 'Escape') { if (typing) document.activeElement.blur(); else clearSelection(); return; }
    if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === ' ') { e.preventDefault(); toggle(); }
    else if (k === 'arrowleft' || k === 'arrowright') { e.preventDefault(); const dir = k === 'arrowleft' ? -1 : 1; if (e.shiftKey) { video.pause(); seek(now() + dir); } else step(dir); }
    else if (k === 'arrowup' || k === 'arrowdown') { e.preventDefault(); const i = sections.indexOf(sectionAt(sections, state.sel ? state.sel.start + .01 : now())); const s = sections[Math.max(0, Math.min(sections.length - 1, i + (k === 'arrowup' ? -1 : 1)))]; select(s.start, s.end, true); }
    else if (k === 'm') { e.preventDefault(); if (!state.sel) { const s = sectionAt(sections, now()); select(s.start, s.end, false); } video.pause(); $('note').focus(); }
    else if (k === 'l') $('loop').click();
  });

  // ----- clock -----
  let lastSection = null;
  requestAnimationFrame(function tick() {
    const t = now();
    const playing = hasVideo() && !video.paused;
    const s = state.sel;
    if (playing && s && state.loop && (t >= s.end - .5 / fps || t >= D - 1 / fps) && t > s.start) seek(s.start);
    if (playing && state.version === 'cut.mp4') { const cut = trimCtrl.pendingCuts().find(([a, b]) => t >= a - .01 && t < b - .01); if (cut) seek(cut[1]); }
    head.style.left = pct(t);
    if (playing) { const x = t / D * track.clientWidth; if (x < scroll.scrollLeft || x > scroll.scrollLeft + scroll.clientWidth - 30) scroll.scrollLeft = x - scroll.clientWidth * .15; }
    $('play').textContent = playing ? 'Pause' : 'Play';
    if (document.activeElement !== $('seek')) $('seek').value = String(t);
    $('clock').textContent = `${t.toFixed(2)} / ${D.toFixed(2)} s · f${Math.floor(t * fps + 1e-3)}`;
    const here = sectionAt(sections, t);
    const outside = !s || t < s.start - .05 || t >= s.end + .05;
    if (outside && !drag && !state.loop && !state.editing && !$('note').value.trim()) select(here.start, here.end, false, false);
    if (here !== lastSection) { lastSection = here; for (const [i, el] of secEls.entries()) el.classList.toggle('current', sections[i] === here); $('now').replaceChildren(h('i', {}, here.id), here.title); }
    requestAnimationFrame(tick);
  });

  // ----- remake & final -----
  const remake = $('remake');
  const panel = $('apply');
  let applyRun = null;
  let dismissed = null;
  function showApply(title, last, log, done) {
    panel.hidden = false;
    panel.classList.toggle('done', Boolean(done));
    $('apply-title').textContent = title;
    $('apply-last').textContent = last || '';
    const pre = $('apply-log');
    const end = pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 8;
    pre.textContent = log || '';
    if (end) pre.scrollTop = pre.scrollHeight;
    $('apply-more').hidden = !log;
    if (!done && !panel.dataset.opened) { $('apply-more').open = true; panel.dataset.opened = '1'; }
  }
  async function refreshApply() {
    const { apply: run, open } = await getJson(api + 'apply');
    const was = applyRun?.running;
    applyRun = run;
    remake.hidden = !open && !run?.running;
    remake.disabled = Boolean(run?.running);
    const mins = run ? Math.max(0, Math.round(((run.finished ?? Date.now()) - run.started) / 60000)) : 0;
    remake.textContent = run?.running ? 'Claude is making it…' : `Make a new version · ${plural(open, 'note')}`;
    if (run && dismissed !== run.started) {
      const title = run.running ? `Claude is applying your notes · ${mins} min · ${plural(run.steps ?? 0, 'step')}` : run.code === 0 ? 'New version ready' : 'Claude stopped before finishing';
      const last = run.running ? run.log.at(-1) : run.code === 0 ? 'Pick it in Version, or watch cut.mp4 (the newest). Your previous cut is kept as a cut-v file.' : 'Open the details below, or tell Claude in your terminal "the remake from the review page failed".';
      showApply(title, last, run.log.join('\n'), !run.running);
    }
    if (was && !run.running) toast(run.code === 0 ? 'New version ready' : 'Claude stopped before finishing', run.code !== 0);
  }
  remake.addEventListener('click', async () => {
    remake.disabled = true;
    try {
      const r = await fetch(api + 'apply', { method: 'POST' });
      const out = await r.json().catch(() => ({}));
      if (r.status === 501) {
        let copied = true;
        try { await navigator.clipboard.writeText(out.prompt); } catch { copied = false; }
        showApply('Claude Code is not installed here', copied ? 'Copied the request: paste it into your coding agent.' : out.prompt, '', true);
      } else if (!r.ok) toast(out.error || 'Could not start', true);
      else { dismissed = null; toast('Claude is applying your notes…'); }
    } catch (error) {
      toast(error.message, true);
    }
    await refreshApply().catch(() => {});
  });
  $('apply-close').addEventListener('click', () => { panel.hidden = true; dismissed = applyRun?.started ?? null; });

  const fileName = sanitizeDownloadName(storyboard.title, name);
  const download = () => { const a = h('a', { href: `${base}out/final.mp4?v=${Date.now()}`, download: fileName }); document.body.append(a); a.click(); a.remove(); };
  let finalRec = null;
  async function refreshFinal() {
    finalRec = (await getJson(api + 'final')).final;
    const open = state.marks.filter(m => !marksPanel.isDone(m) && m.kind !== 'keep').length;
    const hasCut = state.versions.length > 0;
    $('final').hidden = !finalRec;
    $('finish').hidden = Boolean(finalRec) || !hasCut;
    $('finish').classList.toggle('quiet', open > 0);
    if (finalRec) {
      $('final').title = `Finished ${new Date(finalRec.finished).toLocaleString()} from ${finalRec.file}`;
      $('final-dl').href = `${base}out/final.mp4`;
      $('final-dl').setAttribute('download', fileName);
    }
  }
  $('finish').addEventListener('click', async () => {
    const open = state.marks.filter(m => !marksPanel.isDone(m) && m.kind !== 'keep').length;
    if (open && !confirm(`${open} note(s) are still open. Finish this version anyway?`)) return;
    try {
      const { final } = await sendJson('POST', api + 'final', { file: state.version });
      download();
      toast(final.qa === 'FAIL' ? 'Finished, but its last quality check failed: worth a look' : 'Finished ✓ Downloading the video…', final.qa === 'FAIL');
    } catch (error) {
      toast(error.message, true);
    }
    await refreshFinal().catch(() => {});
  });
  $('final-dl').addEventListener('click', async e => {
    e.preventDefault();
    const stale = finalRec && (finalRec.file !== state.version || (state.modified || 0) > Date.parse(finalRec.finished));
    if (stale) {
      try { await sendJson('POST', api + 'final', { file: state.version }); toast('Saved this version as final ✓ Downloading…'); }
      catch (error) { return toast(error.message, true); }
      await refreshFinal().catch(() => {});
    }
    download();
  });
  $('reopen').addEventListener('click', async () => {
    try { await sendJson('DELETE', api + 'final'); toast('Reopened'); } catch (error) { toast(error.message, true); }
    await refreshFinal().catch(() => {});
  });

  drawSelection();
  await refresh();
  trimCtrl.restoreDraft();
  setZoom(1);
  refreshApply().catch(() => {});
  refreshFinal().catch(() => {});
  setInterval(() => { if (!document.hidden) { refresh().catch(() => {}); refreshApply().catch(() => {}); refreshFinal().catch(() => {}); } }, 4000);
  window.__review = { state, sections, select, seek };
  window.__ready = true;
}
