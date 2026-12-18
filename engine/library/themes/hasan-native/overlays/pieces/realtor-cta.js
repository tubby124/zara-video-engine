import {C, F, stage, snap, span, up, presence} from '../../kit.js';

// Top editorial CTA banner leaving center footage clear.
export const meta = {duration: 4.0, live: true};
export const defaults = {
  keyword: 'DM "SUITE"',
  sub: 'SASKATOON & CALGARY LEGALLY SUITED HOMES',
  brand: 'YOUR NAME · REALTOR® · BROKERAGE',
  y: 200,
};

export function mount(el, props = defaults) {
  const st = stage(el, {mode: 'overlay'});
  const root = st.root.append('g');
  const life = props.life ?? meta.duration;
  const y = props.y ?? defaults.y;

  root.append('rect').attr('x', 48).attr('y', y).attr('width', 984).attr('height', 236).attr('rx', 22)
    .attr('fill', C.coal).attr('stroke', C.signal).attr('stroke-width', 2.5);
  root.append('rect').attr('x', 48).attr('y', y).attr('width', 984).attr('height', 106).attr('rx', 22)
    .attr('fill', C.signal);

  root.append('text').attr('x', 540).attr('y', y + 76).attr('text-anchor', 'middle')
    .attr('fill', C.ink).style('font', `900 62px ${F.head}`).style('letter-spacing', '-0.02em')
    .text(up(props.keyword ?? defaults.keyword));

  root.append('text').attr('x', 540).attr('y', y + 158).attr('text-anchor', 'middle')
    .attr('fill', C.white).style('font', `800 30px ${F.head}`).style('letter-spacing', '0.03em')
    .text(up(props.sub ?? defaults.sub));

  root.append('text').attr('x', 540).attr('y', y + 206).attr('text-anchor', 'middle')
    .attr('fill', C.dim).style('font', `700 20px ${F.mono}`).style('letter-spacing', '0.16em')
    .text(up(props.brand ?? defaults.brand));

  return {
    seek(t) {
      const p = snap(span(t, 0, 0.24));
      const fade = life > 1.2 ? presence(t, life, 0.12) : 1;
      root.attr('opacity', p * fade).attr('transform', `translate(0 ${((1 - p) * -20).toFixed(1)})`);
    },
  };
}
