import {C, F, stage, snap, span, up, presence} from '../../kit.js';

// Animated legal-suite compliance checklist + red strike-out warning pill.
// mode: 'header' (top bar y:136..418) or 'cutaway' (full-frame 1080x1920 takeover).
export const meta = {duration: 3.0, live: true};
export const defaults = {
  mode: 'header',
  kicker: 'VERIFY BEFORE YOU BUY',
  items: ['PROPER CITY PERMITS', 'SEPARATE ENTRANCE', 'LEGAL EGRESS WINDOWS'],
  checksAt: [0.05, 0.85, 1.65],
  strikeText: 'NO SKETCHY UNPERMITTED BASEMENT',
  strikeAt: 0.2,
};

export function mount(el, props = defaults) {
  const mode = props.mode === 'cutaway' ? 'cutaway' : 'header';
  const st = stage(el, {mode: 'overlay', grain: mode === 'cutaway'});
  const root = st.root.append('g');
  const life = props.life ?? meta.duration;
  const items = props.items ?? defaults.items;
  const checksAt = props.checksAt ?? defaults.checksAt;

  if (mode === 'cutaway') {
    root.append('rect').attr('x', 0).attr('y', 0).attr('width', 1080).attr('height', 1920).attr('fill', C.ink);
    if (props.kicker) {
      root.append('text').attr('x', 72).attr('y', 290)
        .attr('fill', '#34d399').style('font', `700 22px ${F.mono}`).style('letter-spacing', '0.24em')
        .text(up(props.kicker));
    }
    const rowNodes = items.map((label, i) => {
      const ry = 360 + i * 195;
      const g = root.append('g');
      g.append('rect').attr('x', 72).attr('y', ry).attr('width', 936).attr('height', 152).attr('rx', 22)
        .attr('fill', C.coal).attr('stroke', '#34d399').attr('stroke-width', 2);
      g.append('rect').attr('x', 108).attr('y', ry + 42).attr('width', 68).attr('height', 68).attr('rx', 14)
        .attr('fill', '#34d399');
      g.append('text').attr('x', 142).attr('y', ry + 90).attr('text-anchor', 'middle')
        .attr('fill', C.ink).style('font', `900 38px ${F.head}`).text('✓');
      g.append('text').attr('x', 206).attr('y', ry + 92)
        .attr('fill', C.white).style('font', `800 38px ${F.head}`).style('letter-spacing', '0.02em')
        .text(up(label));
      return {g, at: checksAt[i] ?? i * 0.4};
    });

    const strikeG = root.append('g');
    if (props.strikeText) {
      const sy = 360 + items.length * 195 + 60;
      strikeG.append('rect').attr('x', 72).attr('y', sy).attr('width', 936).attr('height', 164).attr('rx', 24)
        .attr('fill', '#2a1210').attr('stroke', C.signal).attr('stroke-width', 3);
      strikeG.append('text').attr('x', 540).attr('y', sy + 100).attr('text-anchor', 'middle')
        .attr('fill', C.signal).style('font', `900 38px ${F.head}`).style('letter-spacing', '0.04em')
        .text(`✕  ${up(props.strikeText)}`);
    }

    return {
      seek(t) {
        st.tick(t);
        const fade = life > 1.0 ? presence(t, life, 0.12) : 1;
        root.attr('opacity', fade);
        rowNodes.forEach((rn) => {
          const p = snap(span(t, rn.at, 0.24));
          rn.g.attr('opacity', p).attr('transform', `translate(${((1 - p) * -40).toFixed(1)} 0)`);
        });
        const sp = snap(span(t, props.strikeAt ?? 0.2, 0.25));
        strikeG.attr('opacity', sp).attr('transform', `scale(${(0.92 + 0.08 * sp).toFixed(3)})`);
      },
    };
  }

  // Header mode (x:48, y:200, w:984, h:236)
  root.append('rect').attr('x', 48).attr('y', 200).attr('width', 984).attr('height', 236).attr('rx', 22)
    .attr('fill', C.coal).attr('stroke', C.rule).attr('stroke-width', 2);
  root.append('text').attr('x', 86).attr('y', 244)
    .attr('fill', '#34d399').style('font', `700 20px ${F.mono}`).style('letter-spacing', '0.18em')
    .text(up(props.kicker ?? defaults.kicker));

  const rowNodes = items.slice(0, 3).map((label, i) => {
    const ry = 264 + i * 54;
    const g = root.append('g');
    g.append('rect').attr('x', 86).attr('y', ry).attr('width', 36).attr('height', 36).attr('rx', 9)
      .attr('fill', '#34d399');
    g.append('text').attr('x', 104).attr('y', ry + 26).attr('text-anchor', 'middle')
      .attr('fill', C.ink).style('font', `900 22px ${F.head}`).text('✓');
    g.append('text').attr('x', 140).attr('y', ry + 27)
      .attr('fill', C.white).style('font', `800 28px ${F.head}`).style('letter-spacing', '0.02em')
      .text(up(label));
    return {g, at: checksAt[i] ?? i * 0.6};
  });

  return {
    seek(t) {
      const p = snap(span(t, 0, 0.2));
      const fade = life > 1.0 ? presence(t, life, 0.12) : 1;
      root.attr('opacity', p * fade);
      rowNodes.forEach((rn) => {
        const rp = snap(span(t, rn.at, 0.22));
        rn.g.attr('opacity', rp).attr('transform', `translate(${((1 - rp) * -28).toFixed(1)} 0)`);
      });
    },
  };
}
