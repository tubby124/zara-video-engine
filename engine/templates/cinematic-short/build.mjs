// Derived from ContentSkills fork tubby124/contentskills@bb05037 (AGPL-3.0-only).
// cinematic-short: a SHORT-FACTORY timeline rendered straight to projects/<project>/out/cut.mp4 by render.py
// (trims, title cards, glow pulses, VO + ducked music + SFX, then the separate -14 LUFS / TP -2 loudness pass).
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';

// Every file path in the spec is made absolute (relative to the spec file) before render.py sees it.
function absolutise(spec, resolve) {
  const s = structuredClone(spec);
  for (const c of s.clips ?? []) if (c.src) c.src = resolve(c.src);
  for (const c of s.cards ?? []) { if (c.png) c.png = resolve(c.png); if (c.font) c.font = resolve(c.font); }
  const a = s.audio ?? {};
  for (const k of ['vo', 'sfx']) for (const e of a[k] ?? []) if (e.file) e.file = resolve(e.file);
  if (a.music?.file) a.music.file = resolve(a.music.file);
  return s;
}

export default async function build({spec, resolve, dir, templateDir, run, python}) {
  if (!Array.isArray(spec.clips) || !spec.clips.length) throw Error('The spec needs "clips": [{shot, src, in, out}, …] in story order');
  const timeline = join(dir, 'timeline.json');
  writeFileSync(timeline, JSON.stringify(absolutise(spec, resolve), null, 2));
  const render = join(templateDir, 'render.py');
  run(python(), [render, timeline, '--check'], 'The timeline check');
  run(python(), [render, timeline, '--out', join(dir, 'out')], 'The cinematic-short render');
  run(python(), [join(templateDir, 'gate_d.py'), join(dir, 'out', 'cut.mp4'), '--out', join(dir, 'out', 'gate-d'), '--report-only'], 'Gate D (machine checks)');
  writeFileSync(join(dir, 'template.json'), JSON.stringify({template: 'cinematic-short', kind: 'direct', spec}, null, 2));
}
