// Project listing view for /pipeline/review/ when no ?project=<name> is selected.
import { $, h, getJson } from './helpers.js';

export async function listProjects() {
  document.body.classList.add('listing');
  const projects = await getJson('/api/projects');
  $('title').textContent = 'Finished videos';
  $('all-link').hidden = true;
  $('list').hidden = false;
  const fact = (text, cls) => h('span', { class: cls }, text);
  $('list').replaceChildren(
    h('h1', {}, 'Review a video'),
    h('p', {}, 'Open a project to watch its finished video, see what is where on the timeline, and mark the parts you want changed. Marks are saved in the project folder as review.json.'),
    h('div', { class: 'grid' }, projects
      .sort((a, b) => (b.review?.open ?? 0) - (a.review?.open ?? 0) || Number(b.review?.video ?? 0) - Number(a.review?.video ?? 0) || a.name.localeCompare(b.name))
      .map(p => h('a', { class: 'project' + (p.review?.video ? '' : ' novideo'), href: `?project=${p.name}` },
        h('b', {}, p.title || p.name),
        h('span', { class: 'id' }, `projects/${p.name}/`),
        p.error
          ? h('span', { class: 'facts' }, fact('cannot read: ' + p.error))
          : h('span', { class: 'facts' },
            fact(p.footage ? `footage · ${p.duration.toFixed(1)}s` : `${p.shots} shots`),
            fact(p.review.video ? (p.review.versions > 1 ? `${p.review.versions} versions` : 'video ready') : 'no video yet'),
            p.review.open ? fact(`${p.review.open} to do`, 'todo') : p.review.marks ? fact(`${p.review.marks} marks, all done`) : null,
          )))),
  );
}
