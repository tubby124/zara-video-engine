// Marks composer, screenshot attachment, mark thread list, section job badges, and undo history.
import {
  $,
  h,
  svg,
  sendJson,
  toast,
  KIND_INFO,
  STATUS_NAMES,
  JOB_NAMES,
  ACTIVE_JOB_STATES,
  clock,
  ago,
  isMarkDone,
  isMarkLocked,
} from './helpers.js';

export function createMarksPanel({
  base,
  api,
  ROUND,
  sections,
  secEls,
  markRow,
  touching,
  ref,
  pct,
  video,
  state,
  select,
  refresh,
}) {
  const jobOf = m => state.jobs[m.section] ?? state.jobs[`${m.start}-${m.end}`];
  const isDone = m => isMarkDone(m, jobOf(m));
  const lockedFor = m => isMarkLocked(m, jobOf(m), state.applying);
  const busySection = (start, end) => touching(sections, start, end).find(s => ACTIVE_JOB_STATES.has(state.jobs[s.id]?.state));

  function setKind(kind) {
    state.kind = kind;
    $('note').placeholder = KIND_INFO[kind]?.ask ?? KIND_INFO.change.ask;
  }

  function setShots(list) {
    state.shots = list;
    $('shots').hidden = !list.length;
    $('shots').replaceChildren(...list.map(path => h('span', { class: 'shot' },
      h('a', { href: base + path, target: '_blank' }, h('img', { src: base + path, alt: 'Screenshot' })),
      h('button', { type: 'button', title: 'Remove', 'aria-label': 'Remove screenshot', onclick: () => setShots(state.shots.filter(p => p !== path)) }, '×'))));
  }

  function stopEditing() {
    state.editing = null;
    setShots([]);
    $('note').value = '';
    $('save').textContent = 'Add TODO';
    $('cancel').hidden = true;
    setKind('change');
  }

  async function applyMark(id) {
    state.applying.add(id);
    drawMarks();
    try {
      const r = await sendJson('POST', `${api}review/marks/${id}/apply`);
      toast(`Claude is changing ${r.section}. Keep reviewing: other parts can change at the same time.`);
      await refresh();
    } catch (error) {
      toast(error.message, true);
    } finally {
      state.applying.delete(id);
      drawMarks();
    }
  }

  function edit(m) {
    select(m.start, m.end, false, false);
    state.editing = m.id;
    setShots(m.shots ?? []);
    $('note').value = m.note;
    setKind(m.kind);
    $('save').textContent = 'Save changes';
    $('cancel').hidden = false;
    drawMarks();
    $('note').focus();
  }

  function drawMarks() {
    const all = [...state.marks].sort((a, b) => a.start - b.start || a.created.localeCompare(b.created));
    const open = all.filter(m => !isDone(m));
    const shown = state.filter === 'open' ? open : all;
    $('mark-count').textContent = all.length ? `${open.length} to do` : '';
    const current = m => Boolean(state.sel) && Math.abs(m.start - state.sel.start) < .02 && Math.abs(m.end - state.sel.end) < .02;

    $('mark-list').replaceChildren(...(shown.length ? shown.map(m => {
      const stop = fn => e => { e.stopPropagation(); fn(); };
      const done = isDone(m);
      const locked = lockedFor(m);
      const icon = (label, path, fn, cls = '') => h('button', { type: 'button', class: `ic ${cls}`, title: label, 'aria-label': label, onclick: stop(fn) }, svg(path));
      const remove = async () => {
        if (!confirm('Delete this note?')) return;
        try {
          await sendJson('DELETE', `${api}review/marks/${m.id}`);
          if (state.editing === m.id) stopEditing();
          toast('Note deleted');
          await refresh();
        } catch (error) {
          toast('Could not delete: ' + error.message, true);
        }
      };
      return h('div', {
        class: `mark${done ? ' done' : ''}${locked ? ' locked' : ''}${current(m) ? ' current' : ''}${state.editing === m.id ? ' editing' : ''}`,
        'data-id': m.id,
        onclick: () => select(m.start, m.end, true),
      },
      h('div', { class: 'msg' },
        h('span', { class: 'avatar you' }, 'You'),
        h('div', { class: 'body' },
          h('div', { class: 'who' }, h('b', {}, 'You'), h('span', { class: 'ago' }, ago(m.created)), h('span', { class: 'grow' }),
            !locked && h('span', { class: 'tools' },
              icon('Edit', 'M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4', () => edit(m)),
              icon('Delete', 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', remove, 'danger')),
            !done && !locked && h('button', {
              type: 'button',
              class: 'apply-now',
              title: 'Claude changes just this part of the video now. The part is locked until it is done.',
              onclick: stop(() => applyMark(m.id)),
            }, 'Apply now'),
            locked && h('span', { class: 'lock', title: 'Claude is changing this part: notes here are locked until it is done' },
              svg('M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z'), 'Locked')),
          h('p', { class: 'note' }, h('span', { class: 'tc' }, clock(m.start)), m.note),
          m.shots?.length ? h('div', { class: 'shots' }, m.shots.map(path => h('a', {
            class: 'shot',
            href: base + path,
            target: '_blank',
            onclick: e => e.stopPropagation(),
          }, h('img', { src: base + path, alt: 'Screenshot', loading: 'lazy' })))) : null,
          jobOf(m) && (jobOf(m).marks ?? []).includes(m.id)
            ? h('p', { class: `jobline ${jobOf(m).state}`, title: jobOf(m).error || jobOf(m).step || '' },
              h('i'), JOB_NAMES[jobOf(m).state] ?? jobOf(m).state, jobOf(m).state === 'failed' && jobOf(m).error ? `: ${jobOf(m).error}` : '')
            : m.status === 'in-progress' && !m.reply && h('p', { class: 'working' }, 'Claude is working on this…'))),
      m.reply && h('div', { class: 'msg reply' },
        h('span', { class: 'avatar claude' }, 'C'),
        h('div', { class: 'body' }, h('div', { class: 'who' }, h('b', {}, 'Claude')), h('p', { class: 'note' }, m.reply))));
    }) : [h('p', { class: 'empty' }, all.length ? 'Everything is done. “All” shows the finished notes.' : 'No notes yet. Pause on a moment and type what should change.')]));

    markRow.replaceChildren(...all.map(m => h('div', {
      class: `mk${isDone(m) ? ' done' : ''}`,
      'data-kind': m.kind,
      title: `${m.id} · ${m.kind} · ${STATUS_NAMES[m.status]} · ${m.note}`,
      style: `left:${pct(m.start)};width:${pct(m.end - m.start)}`,
      onclick: () => select(m.start, m.end, true),
    })));
    for (const [i, el] of secEls.entries()) {
      const n = open.filter(m => touching([sections[i]], m.start, m.end).length).length;
      const badge = el.querySelector('.n');
      badge.hidden = !n;
      badge.textContent = String(n);
    }
  }

  function drawJobs() {
    sections.forEach((s, i) => {
      const job = state.jobs[s.id];
      const el = secEls[i];
      el.querySelector('.work')?.remove();
      if (!job) { el.removeAttribute('data-job'); return; }
      el.dataset.job = job.state;
      el.prepend(h('span', { class: 'work', title: job.error || job.step || job.note || '' }, JOB_NAMES[job.state] ?? job.state));
    });
  }

  function drawHistory() {
    const list = state.history;
    $('history').hidden = !list.length;
    $('history-count').textContent = list.length ? `(${list.length})` : '';
    $('history-list').replaceChildren(...list.map(e => h('li', {},
      h('span', { title: e.label }, h('b', {}, e.section), ' ', e.label, h('small', {}, ago(e.made))),
      h('button', {
        type: 'button',
        class: 'quiet',
        title: `Put ${e.section} back the way it was before this change (only that part; other changes stay)`,
        onclick: async () => {
          if (!confirm(`Undo "${e.label}" on ${e.section}?`)) return;
          try {
            await sendJson('POST', api + 'review/undo', { id: e.id });
            toast(`Undoing ${e.section}…`);
            await refresh();
          } catch (error) {
            toast(error.message, true);
          }
        },
      }, 'Undo'))));
  }

  setKind('change');
  setShots([]);
  $('cancel').addEventListener('click', () => { stopEditing(); drawMarks(); });
  $('note').addEventListener('keydown', e => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); $('save-apply').click(); }
  });
  $('shot').addEventListener('click', async () => {
    if (!video.videoWidth) { toast('No frame to capture yet', true); return; }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    try {
      const { path } = await sendJson('POST', api + 'review/shots', { image: canvas.toDataURL('image/jpeg', .9), at: video.currentTime });
      setShots([...state.shots, path]);
      toast('Screenshot attached');
    } catch (error) {
      toast('Could not save the screenshot: ' + error.message, true);
    }
  });
  $('save-apply').addEventListener('click', () => { state.applyNext = true; $('composer').requestSubmit(); });
  $('composer').addEventListener('submit', async e => {
    e.preventDefault();
    const s = state.sel;
    const note = $('note').value.trim();
    if (!s) return;
    if (!note) { $('note').focus(); toast('Write what should happen here first', true); return; }
    const locked = busySection(s.start, s.end);
    if (locked) { toast(`Claude is changing ${locked.title || locked.id} right now. Notes there are locked until it is done.`, true); return; }
    const data = { round: ROUND, start: s.start, end: s.end, note, kind: state.kind, section: touching(sections, s.start, s.end)[0]?.id ?? '', ref: ref(s.start, s.end), shots: state.shots };
    try {
      if (state.editing) {
        const id = state.editing;
        await sendJson('PATCH', `${api}review/marks/${id}`, data);
        toast('Mark updated');
        if (state.applyNext) { state.applyNext = false; await applyMark(id); }
      } else {
        const mark = await sendJson('POST', api + 'review/marks', { ...data, video: state.version });
        toast('Mark added');
        if (state.applyNext) { state.applyNext = false; await applyMark(mark.id); }
      }
      stopEditing();
      await refresh();
    } catch (error) {
      toast('Could not save: ' + error.message, true);
    }
  });
  for (const chip of $('filter').children) {
    chip.addEventListener('click', () => {
      state.filter = chip.dataset.filter;
      for (const c of $('filter').children) c.setAttribute('aria-pressed', String(c === chip));
      drawMarks();
    });
  }

  return { isDone, setKind, stopEditing, edit, drawMarks, drawJobs, drawHistory };
}
