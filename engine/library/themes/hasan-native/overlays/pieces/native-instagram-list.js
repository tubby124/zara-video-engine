import {stage} from '../../kit.js';

// Deliberately restrained: a single human-typed social-text block, with the
// dark outline native mobile editors use for legibility over phone footage.
export const meta = {duration: 8, live: true};
export const defaults = {
  heading: 'Listing words, in plain English',
  lines: ['Tandem garage = park in a row', 'Rear lane = back alley', 'Open concept = fewer walls', 'Fixer-upper = bring a budget'],
  x: 58, y: 1260, size: 44, leading: 68,
};

export function mount(el, props = defaults) {
  const st = stage(el, {mode: 'overlay'}), root = st.root.append('g');
  const draw = (text, y, size, weight = 700) => root.append('text')
    .attr('x', props.x ?? defaults.x).attr('y', y).text(text)
    .attr('font-family', 'Arial, Helvetica, sans-serif').attr('font-size', size)
    .attr('font-weight', weight).attr('fill', '#fff').attr('stroke', 'rgba(0,0,0,.82)')
    .attr('stroke-width', Math.max(5, size * .13)).attr('paint-order', 'stroke fill')
    .attr('stroke-linejoin', 'round');
  const y = props.y ?? defaults.y, size = props.size ?? defaults.size, leading = props.leading ?? defaults.leading;
  const title = draw(props.heading ?? defaults.heading, y, size + 2, 700)
    .attr('fill', '#121212').attr('stroke', 'none').attr('x', 540).attr('text-anchor', 'middle');
  const box = title.node().getBBox();
  root.insert('rect', 'text').attr('x', box.x - 15).attr('y', box.y - 5)
    .attr('width', box.width + 30).attr('height', box.height + 10)
    .attr('rx', 11).attr('fill', '#fff');
  (props.lines ?? defaults.lines).forEach((line, index) => draw(line, (props.bodyY ?? y) + leading * (index + 1), size, 600));
  return {seek(t) { root.attr('opacity', 1); }};
}
