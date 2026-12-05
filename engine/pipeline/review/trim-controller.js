// Trim controller: head/tail cuts, pending-cut timeline overlay, and draft preservation across trim reloads.
import {
  $,
  h,
  getJson,
  toast,
  ACTIVE_JOB_STATES,
  CUT_NAMES,
  mergeRanges,
  moveTimeAfterTrims,
  computeTrimBarSummary,
} from './helpers.js';

export function createTrimController({
  name,
  api,
  edl,
  D,
  fps,
  ROUND,
  sections,
  sectionAt,
  secs,
  pct,
  snap,
  now,
  hasVideo,
  video,
  track,
  state,
  select,
  edit,
  setKind,
  seek,
  refresh,
}) {
  const canTrim = Boolean(edl?.segments?.length && Math.abs(edl.duration.after - D) < .15);
  const sent = []; // {id, a, b, state: sending | queued | running | done | failed}
  const live = () => sent.filter(c => c.state !== 'failed');
  const cutLayer = h('div', { id: 'cuts' });
  track.append(cutLayer);
  const pendingCuts = () => mergeRanges(live().map(c => [c.a, c.b]));

  function drawTrimbar() {
    const summary = computeTrimBarSummary(sent);
    $('trimbar').hidden = !summary.openCount;
    $('trim-sum').textContent = summary.text;
  }

  function drawCuts() {
    const px = track.clientWidth / D;
    cutLayer.replaceChildren(...live().map(c => h('div', {
      class: `cutzone ${c.state}`,
      style: `left:${pct(c.a)};width:${pct(c.b - c.a)}`,
      title: `${CUT_NAMES[c.state] ?? c.state} ${secs(c.a)}–${secs(c.b)} s (playback already skips it)`,
    }, (c.b - c.a) * px > 44 ? `✂ ${(c.b - c.a).toFixed(2)}s` : '✂')));
    drawTrimbar();
  }

  async function trimTo(side) {
    if (!canTrim) return toast('Trimming works on a talking-head video cut by npm run cut.', true);
    if (state.version !== 'cut.mp4') return toast('Switch to the latest version first: trims apply to it.', true);
    const t = snap(now());
    const sc = sectionAt(sections, t);
    const [a, b] = side === 'head' ? [sc.start, t] : [t, sc.end];
    if (b - a < 1 / fps) {
      return toast(side === 'head' ? 'Move the playhead into the scene first: nothing before it to cut.' : 'Move the playhead into the scene first: nothing after it to cut.', true);
    }
    const already = live().filter(c => c.a < sc.end && c.b > sc.start).reduce((n, c) => n + c.b - c.a, 0);
    if (sc.end - sc.start - already - (b - a) < .2) return toast('That would cut the whole scene. Leave at least a moment of it.', true);
    if (live().some(c => a < c.b - 1e-3 && b > c.a + 1e-3)) return toast('Part of that is already being cut. Move the playhead outside the red stretch.', true);
    const job = state.jobs[sc.id]?.state;
    if (job && job !== 'trimming' && ACTIVE_JOB_STATES.has(job)) {
      return toast(`${sc.title || sc.id} is being worked on right now: cut it when that is done. Other scenes can be cut now.`, true);
    }
    const cut = { id: `t${Date.now().toString(36)}${sent.length}`, a, b, state: 'sending' };
    sent.push(cut);
    drawCuts();
    video.pause();
    seek(Math.max(0, a - 1.2));
    video.play().catch(() => {}); // play across the new edit
    const r = await fetch(api + 'trim', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ cut: [[a, b]], round: ROUND, id: cut.id }),
    });
    const out = await r.json().catch(() => ({}));
    if (!r.ok) {
      cut.state = 'failed';
      drawCuts();
      return toast(out.error || 'Could not start the cut.', true);
    }
    cut.state = out.trim?.queued ? 'queued' : 'running';
    drawCuts();
    toast(out.trim?.queued
      ? `Cut queued in ${sc.title || sc.id}: it runs right after the one before it. Keep going.`
      : `Cutting ${sc.title || sc.id}. Keep going: cut other scenes or leave notes meanwhile.`);
    refresh().catch(() => {});
    watchTrim();
  }

  const draftKey = `review-draft:${name}`;
  function reloadKeeping(removed) {
    const move = t => moveTimeAfterTrims(t, removed);
    const span = ([a, b]) => [move(a), move(b)];
    try {
      sessionStorage.setItem(draftKey, JSON.stringify({
        note: $('note').value,
        kind: state.kind,
        editing: state.editing,
        sel: state.sel && span([state.sel.start, state.sel.end]),
        time: move(now()),
        playing: hasVideo() && !video.paused,
      }));
    } catch {}
    location.reload();
  }

  function restoreDraft() {
    try {
      const draft = JSON.parse(sessionStorage.getItem(draftKey) || 'null');
      sessionStorage.removeItem(draftKey);
      if (draft) {
        seek(draft.time ?? 0);
        const m = draft.editing && state.marks.find(x => x.id === draft.editing);
        if (m) edit(m);
        else if (draft.sel) select(draft.sel[0], draft.sel[1], false, false);
        if (draft.note) { $('note').value = draft.note; setKind(draft.kind ?? 'change'); }
        if (draft.playing) video.play().catch(() => {});
      }
    } catch {}
  }

  let watching = false;
  let othersSeen = false;
  async function watchTrim() {
    if (watching) return;
    watching = true;
    try {
      for (;;) {
        const { trim } = await getJson(api + 'trim', true) ?? {};
        const runs = trim?.runs ?? [];
        for (const c of sent) {
          const r = runs.find(x => x.id === c.id);
          if (r && c.state !== r.state) {
            c.state = r.state;
            if (r.state === 'failed') toast(`A cut failed: ${(r.last || 'see out/make.log').slice(0, 140)}`, true);
          }
        }
        drawCuts();
        const mine = sent.filter(c => c.state !== 'failed');
        const busyMine = mine.some(c => c.state !== 'done');
        const others = runs.some(r => (r.state === 'running' || r.state === 'queued') && !sent.some(c => c.id === r.id));
        if (others) othersSeen = true;
        const st = $('trim-status');
        if (busyMine || others) {
          st.hidden = !others || busyMine;
          st.textContent = 'Another cut on this video is running…';
          await new Promise(r => setTimeout(r, 1000));
          continue;
        }
        st.hidden = true;
        if (mine.length || othersSeen) {
          st.hidden = false;
          st.textContent = 'Cut. Loading the shorter timeline (your draft note comes with it)…';
          setTimeout(() => reloadKeeping(mine.map(c => [c.a, c.b])), 600);
        }
        return;
      }
    } finally {
      watching = false;
    }
  }

  $('trim-head').addEventListener('click', () => trimTo('head'));
  $('trim-tail').addEventListener('click', () => trimTo('tail'));
  for (const b of [$('trim-head'), $('trim-tail')]) {
    b.disabled = !canTrim;
    if (!canTrim) b.title = 'Trimming works on a talking-head video cut with npm run cut (this one has no edit/edl.json, or the video no longer matches it).';
  }
  addEventListener('resize', drawCuts);
  $('trim-apply').hidden = true;
  $('trim-reset').hidden = true; // cuts start when marked: nothing to apply or clear
  if (canTrim) watchTrim();

  return { canTrim, pendingCuts, restoreDraft };
}
