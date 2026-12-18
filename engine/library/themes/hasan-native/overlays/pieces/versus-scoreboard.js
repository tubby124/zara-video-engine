import {C, F, stage, snap, span, count, up, presence} from '../../kit.js';

// Side-by-side luxury comparison scoreboard for two housing options.
// Props: kicker, left ({title, items, total, tone}), right ({title, items, total, tone}),
//        deltaText, subBanner, disclaimer.
export const meta = {duration: 3.5, live: true};
export const defaults = {
  kicker: 'MONTHLY OUT-OF-POCKET COMPARISON',
  left: {
    title: '$365K TOWNHOUSE',
    items: ['MORTGAGE: $1,984', 'CONDO FEE: $350', 'TAXES: $300', 'TENANT HELP: $0'],
    total: '$2,634/MO',
    tone: '#ff5a1f',
  },
  right: {
    title: '$550K + LEGAL SUITE',
    items: ['MORTGAGE+TAX: $3,455', 'SUITE RENT: -$1,500', 'LENDER BOOST: YES'],
    total: '$1,955/MO',
    tone: '#34d399',
  },
  deltaText: 'SAVE $679 / MONTH NET',
  subBanner: 'LEGAL SUITE RENT HELPS YOU QUALIFY FOR MORE',
  disclaimer: 'EXAMPLE ONLY · MIN DOWN · 4.44% · 25YR · LENDER RULES VARY',
};

export function mount(el, props = defaults) {
  const st = stage(el, {mode: 'overlay', grain: true});
  const root = st.root.append('g');
  const life = props.life ?? meta.duration;
  const L = props.left ?? defaults.left;
  const R = props.right ?? defaults.right;

  root.append('rect').attr('x', 0).attr('y', 0).attr('width', 1080).attr('height', 1920).attr('fill', C.ink);

  if (props.kicker) {
    root.append('text').attr('x', 540).attr('y', 258).attr('text-anchor', 'middle')
      .attr('fill', C.dim).style('font', `700 22px ${F.mono}`).style('letter-spacing', '0.22em')
      .text(up(props.kicker));
  }

  const buildCol = (data, x, y, w, h) => {
    const g = root.append('g');
    const tone = data.tone ?? C.white;
    g.append('rect').attr('x', x).attr('y', y).attr('width', w).attr('height', h).attr('rx', 24)
      .attr('fill', C.coal).attr('stroke', tone).attr('stroke-width', 2.5);
    g.append('rect').attr('x', x).attr('y', y).attr('width', w).attr('height', 96).attr('rx', 24)
      .attr('fill', '#242429');
    g.append('text').attr('x', x + w / 2).attr('y', y + 60).attr('text-anchor', 'middle')
      .attr('fill', C.white).style('font', `900 28px ${F.head}`).style('letter-spacing', '0.02em')
      .text(up(data.title ?? ''));

    (data.items ?? []).forEach((line, idx) => {
      g.append('text').attr('x', x + 28).attr('y', y + 168 + idx * 78)
        .attr('fill', idx === 1 && tone === '#34d399' ? '#34d399' : C.bone)
        .style('font', `700 24px ${F.mono}`)
        .text(up(line));
    });

    g.append('line').attr('x1', x + 28).attr('y1', y + h - 168).attr('x2', x + w - 28).attr('y2', y + h - 168)
      .attr('stroke', C.rule).attr('stroke-width', 1.5);
    g.append('text').attr('x', x + w / 2).attr('y', y + h - 122).attr('text-anchor', 'middle')
      .attr('fill', C.dim).style('font', `700 18px ${F.mono}`).style('letter-spacing', '0.18em')
      .text('MONTHLY NET');
    const totNode = g.append('text').attr('x', x + w / 2).attr('y', y + h - 46).attr('text-anchor', 'middle')
      .attr('fill', tone).style('font', `900 54px ${F.mono}`).style('letter-spacing', '-0.02em')
      .text(String(data.total ?? ''));
    return {g, totNode, rawTot: String(data.total ?? '')};
  };

  const colL = buildCol(L, 52, 330, 472, 740);
  const colR = buildCol(R, 556, 330, 472, 740);

  // Center VS pill
  const vs = root.append('g');
  vs.append('circle').attr('cx', 540).attr('cy', 670).attr('r', 42).attr('fill', C.ink).attr('stroke', C.white).attr('stroke-width', 2.5);
  vs.append('text').attr('x', 540).attr('y', 682).attr('text-anchor', 'middle')
    .attr('fill', C.white).style('font', `900 28px ${F.head}`).text('VS');

  // Bottom savings delta pill
  const deltaG = root.append('g');
  if (props.deltaText) {
    deltaG.append('rect').attr('x', 52).attr('y', 1126).attr('width', 976).attr('height', 120).attr('rx', 22)
      .attr('fill', '#34d399');
    deltaG.append('text').attr('x', 540).attr('y', 1202).attr('text-anchor', 'middle')
      .attr('fill', C.ink).style('font', `900 44px ${F.head}`).style('letter-spacing', '0.02em')
      .text(up(props.deltaText));
  }

  const subG = root.append('g');
  if (props.subBanner) {
    subG.append('rect').attr('x', 52).attr('y', 1280).attr('width', 976).attr('height', 86).attr('rx', 16)
      .attr('fill', C.coal).attr('stroke', C.rule).attr('stroke-width', 1.5);
    subG.append('text').attr('x', 540).attr('y', 1334).attr('text-anchor', 'middle')
      .attr('fill', C.white).style('font', `700 24px ${F.mono}`).style('letter-spacing', '0.06em')
      .text(up(props.subBanner));
  }

  if (props.disclaimer) {
    root.append('text').attr('x', 540).attr('y', 1785).attr('text-anchor', 'middle')
      .attr('fill', C.dim).style('font', `600 18px ${F.mono}`).style('letter-spacing', '0.05em')
      .text(up(props.disclaimer));
  }

  return {
    seek(t) {
      st.tick(t);
      const fade = life > 1.2 ? presence(t, life, 0.14) : 1;
      root.attr('opacity', fade);
      const pL = snap(span(t, 0, 0.35));
      const pR = snap(span(t, 0.25, 0.35));
      colL.g.attr('opacity', pL).attr('transform', `translate(${((1 - pL) * -120).toFixed(1)} 0)`);
      colR.g.attr('opacity', pR).attr('transform', `translate(${((1 - pR) * 120).toFixed(1)} 0)`);
      colL.totNode.text(count(colL.rawTot, snap(span(t, 0.1, 0.55))));
      colR.totNode.text(count(colR.rawTot, snap(span(t, 0.35, 0.55))));
      vs.attr('opacity', snap(span(t, 0.18, 0.25)));
      const dp = snap(span(t, 0.75, 0.35));
      deltaG.attr('opacity', dp).attr('transform', `translate(0 ${((1 - dp) * 24).toFixed(1)})`);
      subG.attr('opacity', snap(span(t, 1.0, 0.3)));
    },
  };
}
