import {F, stage, snap, span, up, presence} from '../../kit.js';

// High-contrast top editorial CTA banner with MASSIVE gold #FFD43B pill and clean brokerage compliance line.
// Public defaults are sanitized (zero PII). Props: keyword, sub, brand, y.
export const meta = {duration: 4.0, live: true};

const PAL = {
  obsidian: '#0E0F12',
  card: '#17191E',
  rule: '#2A2E36',
  gold: '#FFD43B',
  goldMuted: '#D4AF37',
  ivory: '#F5F5F2',
  dim: '#9CA3AF',
};

export const defaults = {
  keyword: 'COMMENT "KEYWORD" ↓',
  sub: 'GET THE FULL SUITED LIST',
  brand: 'YOUR NAME · REALTOR® · BROKERAGE',
  y: 200,
};

let seq = 0;

export function mount(el, props = defaults) {
  const st = stage(el, {mode: 'overlay'});
  const root = st.root.append('g');
  const life = props.life ?? meta.duration;
  const y = props.y ?? defaults.y;
  const id = `realtor-cta-${++seq}`;
  const defs = st.svg.append('defs');

  // Subtle gold glow under pill
  const glow = defs.append('filter').attr('id', `${id}-glow`).attr('x', '-10%').attr('y', '-20%').attr('width', '120%').attr('height', '150%');
  glow.append('feDropShadow').attr('dx', 0).attr('dy', 6).attr('stdDeviation', 10).attr('flood-color', PAL.gold).attr('flood-opacity', 0.35);

  // Outer dark glass container (safe header bounds y..y+236)
  root.append('rect').attr('x', 48).attr('y', y).attr('width', 984).attr('height', 236).attr('rx', 24)
    .attr('fill', PAL.card).attr('stroke', PAL.gold).attr('stroke-width', 2.5);

  // MASSIVE gold rounded pill button
  const kwText = up(props.keyword ?? defaults.keyword);
  const kwSize = kwText.length > 18 ? 46 : (kwText.length > 14 ? 52 : 58);
  const pillG = root.append('g').attr('filter', `url(#${id}-glow)`);
  pillG.append('rect').attr('x', 68).attr('y', y + 18).attr('width', 944).attr('height', 106).attr('rx', 20)
    .attr('fill', PAL.gold);
  pillG.append('text').attr('x', 540).attr('y', y + 89).attr('text-anchor', 'middle')
    .attr('fill', PAL.obsidian).style('font', `900 ${kwSize}px ${F.head}`).style('letter-spacing', '-0.015em')
    .text(kwText);

  // 1-line crisp reward subtext
  root.append('text').attr('x', 540).attr('y', y + 168).attr('text-anchor', 'middle')
    .attr('fill', PAL.ivory).style('font', `800 30px ${F.head}`).style('letter-spacing', '0.03em')
    .text(up(props.sub ?? defaults.sub));

  // Brokerage compliance line
  root.append('text').attr('x', 540).attr('y', y + 210).attr('text-anchor', 'middle')
    .attr('fill', PAL.dim).style('font', `700 20px ${F.mono}`).style('letter-spacing', '0.14em')
    .text(up(props.brand ?? defaults.brand));

  return {
    seek(t) {
      const p = snap(span(t, 0, 0.24));
      const fade = life > 1.2 ? presence(t, life, 0.12) : 1;
      root.attr('opacity', p * fade).attr('transform', `translate(0 ${((1 - p) * -20).toFixed(1)})`);
    },
  };
}
