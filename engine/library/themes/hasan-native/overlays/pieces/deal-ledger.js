import {C, F, stage, snap, span, count, up, presence} from '../../kit.js';

// Luxury dark-editorial real estate ledger card.
// mode: 'header' (compact top stage x:48, y:140, w:984, h:280) or 'cutaway' (full-frame 1080x1920 #121213 takeover).
// Props: mode, kicker, title, rows ([{label, value, note, tone, at}]), totalLabel, totalValue, totalTone, badge, disclaimer.
export const meta = {duration: 4.0, live: true};
export const defaults = {
  mode: 'header',
  kicker: 'SASKATOON CASHFLOW REALITY',
  title: '$365K TOWNHOUSE',
  rows: [],
  totalLabel: '',
  totalValue: '',
  totalTone: 'ember',
  badge: '',
  disclaimer: '',
};

const TONE_COLOR = {
  ember: '#ff5a1f',
  emerald: '#34d399',
  gold: '#e8c56b',
  white: C.white,
  bone: C.bone,
  dim: C.dim,
};

export function mount(el, props = defaults) {
  const mode = props.mode === 'cutaway' ? 'cutaway' : 'header';
  const st = stage(el, {mode: 'overlay', grain: mode === 'cutaway'});
  const root = st.root.append('g');
  const life = props.life ?? meta.duration;

  if (mode === 'cutaway') {
    root.append('rect').attr('x', 0).attr('y', 0).attr('width', 1080).attr('height', 1920).attr('fill', C.ink);
    // Subtle architectural grid lines
    root.append('line').attr('x1', 72).attr('y1', 210).attr('x2', 1008).attr('y2', 210).attr('stroke', C.rule).attr('stroke-width', 1.5);
    root.append('line').attr('x1', 72).attr('y1', 1730).attr('x2', 1008).attr('y2', 1730).attr('stroke', C.rule).attr('stroke-width', 1.5);

    const kGroup = root.append('g');
    if (props.kicker) {
      kGroup.append('text').attr('x', 72).attr('y', 278)
        .attr('fill', C.signal).style('font', `700 22px ${F.mono}`).style('letter-spacing', '0.24em')
        .text(up(props.kicker));
    }
    const titleNode = root.append('text').attr('x', 72).attr('y', 368)
      .attr('fill', C.white).style('font', `900 64px ${F.head}`).style('letter-spacing', '-0.02em')
      .text(up(props.title ?? ''));

    const rows = props.rows ?? [];
    const rowNodes = rows.map((r, i) => {
      const ry = 480 + i * 168;
      const g = root.append('g');
      g.append('rect').attr('x', 72).attr('y', ry).attr('width', 936).attr('height', 138).attr('rx', 20)
        .attr('fill', C.coal).attr('stroke', C.rule).attr('stroke-width', 1.5);
      g.append('text').attr('x', 108).attr('y', ry + 56)
        .attr('fill', C.bone).style('font', `700 26px ${F.sans}`).style('letter-spacing', '0.06em')
        .text(up(r.label ?? ''));
      if (r.note) {
        g.append('text').attr('x', 108).attr('y', ry + 98)
          .attr('fill', C.dim).style('font', `600 20px ${F.sans}`)
          .text(up(r.note));
      }
      const valNode = g.append('text').attr('x', 972).attr('y', ry + 84).attr('text-anchor', 'end')
        .attr('fill', TONE_COLOR[r.tone] ?? C.white).style('font', `700 52px ${F.mono}`)
        .text(String(r.value ?? ''));
      return {g, valNode, rawVal: String(r.value ?? ''), at: r.at ?? i * 0.65};
    });

    const totY = 480 + Math.max(1, rows.length) * 168 + 24;
    const totGroup = root.append('g');
    const totAccent = TONE_COLOR[props.totalTone] ?? C.signal;
    let totValNode = null;
    if (props.totalValue) {
      totGroup.append('rect').attr('x', 72).attr('y', totY).attr('width', 936).attr('height', 200).attr('rx', 24)
        .attr('fill', '#19191c').attr('stroke', totAccent).attr('stroke-width', 2.5);
      if (props.totalLabel) {
        totGroup.append('text').attr('x', 112).attr('y', totY + 62)
          .attr('fill', C.dim).style('font', `700 22px ${F.mono}`).style('letter-spacing', '0.18em')
          .text(up(props.totalLabel));
      }
      totValNode = totGroup.append('text').attr('x', 112).attr('y', totY + 148)
        .attr('fill', totAccent).style('font', `900 76px ${F.mono}`).style('letter-spacing', '-0.02em')
        .text(String(props.totalValue));
    }

    const badgeGroup = root.append('g');
    if (props.badge) {
      const by = props.totalValue ? totY + 236 : totY + 20;
      badgeGroup.append('rect').attr('x', 72).attr('y', by).attr('width', 936).attr('height', 72).attr('rx', 14)
        .attr('fill', totAccent);
      badgeGroup.append('text').attr('x', 540).attr('y', by + 46).attr('text-anchor', 'middle')
        .attr('fill', C.ink).style('font', `900 28px ${F.head}`).style('letter-spacing', '0.06em')
        .text(up(props.badge));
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
        const tIn = snap(span(t, 0, 0.28));
        titleNode.attr('opacity', tIn);
        kGroup.attr('opacity', tIn);
        rowNodes.forEach((rn) => {
          const p = snap(span(t, rn.at, 0.28));
          rn.g.attr('opacity', p).attr('transform', `translate(0 ${((1 - p) * 26).toFixed(1)})`);
          const c = snap(span(t, rn.at, 0.45));
          rn.valNode.text(count(rn.rawVal, c));
        });
        const totAt = props.totalAt ?? Math.max(0.4, (rows.length ? rows[rows.length - 1].at + 0.5 : 0.4));
        const tp = snap(span(t, totAt, 0.32));
        totGroup.attr('opacity', tp).attr('transform', `translate(0 ${((1 - tp) * 24).toFixed(1)})`);
        if (totValNode) totValNode.text(count(String(props.totalValue), snap(span(t, totAt, 0.5))));
        badgeGroup.attr('opacity', snap(span(t, totAt + 0.25, 0.25)));
      },
    };
  }

  // Header mode: compact luxury top card inside IG safe zone (y=200..436) above the 1008x1030 clean video viewport
  const cardX = 48, cardY = 200, cardW = 984, cardH = 236;
  const accent = TONE_COLOR[props.totalTone] ?? C.signal;
  root.append('rect').attr('x', cardX).attr('y', cardY).attr('width', cardW).attr('height', cardH).attr('rx', 22)
    .attr('fill', C.coal).attr('stroke', C.rule).attr('stroke-width', 2);
  root.append('rect').attr('x', cardX).attr('y', cardY).attr('width', 10).attr('height', cardH).attr('rx', 5)
    .attr('fill', accent);

  if (props.kicker) {
    root.append('text').attr('x', cardX + 36).attr('y', cardY + 42)
      .attr('fill', accent).style('font', `700 20px ${F.mono}`).style('letter-spacing', '0.18em')
      .text(up(props.kicker));
  }
  const hasRightTotal = Boolean(props.totalValue);
  const titleStr = up(props.title ?? '');
  const titleSz = hasRightTotal ? 44 : (titleStr.length > 22 ? 40 : 48);
  root.append('text').attr('x', cardX + 36).attr('y', cardY + 102)
    .attr('fill', C.white).style('font', `900 ${titleSz}px ${F.head}`).style('letter-spacing', '-0.02em')
    .text(titleStr);

  let hTotalNode = null;
  if (hasRightTotal) {
    if (props.totalLabel) {
      root.append('text').attr('x', cardX + cardW - 34).attr('y', cardY + 42).attr('text-anchor', 'end')
        .attr('fill', C.dim).style('font', `700 18px ${F.mono}`).style('letter-spacing', '0.14em')
        .text(up(props.totalLabel));
    }
    hTotalNode = root.append('text').attr('x', cardX + cardW - 34).attr('y', cardY + 106).attr('text-anchor', 'end')
      .attr('fill', accent).style('font', `900 48px ${F.mono}`).style('letter-spacing', '-0.02em')
      .text(String(props.totalValue));
  }

  root.append('line').attr('x1', cardX + 36).attr('y1', cardY + 130).attr('x2', cardX + cardW - 34).attr('y2', cardY + 130)
    .attr('stroke', C.rule).attr('stroke-width', 1.5);

  const hRows = (props.rows ?? []).slice(0, 3);
  const hRowNodes = hRows.map((r, i) => {
    const colW = (cardW - 70) / Math.max(1, hRows.length);
    const rx = cardX + 36 + i * colW;
    const g = root.append('g');
    g.append('text').attr('x', rx).attr('y', cardY + 168)
      .attr('fill', C.dim).style('font', `700 18px ${F.mono}`).style('letter-spacing', '0.12em')
      .text(up(r.label ?? ''));
    const vn = g.append('text').attr('x', rx).attr('y', cardY + 210)
      .attr('fill', TONE_COLOR[r.tone] ?? C.white).style('font', `700 32px ${F.mono}`)
      .text(String(r.value ?? ''));
    return {g, vn, rawVal: String(r.value ?? ''), at: r.at ?? i * 0.45};
  });

  const badgeNode = root.append('g');
  if (!hRows.length && props.badge) {
    badgeNode.append('rect').attr('x', cardX + 36).attr('y', cardY + 150).attr('width', cardW - 70).attr('height', 62).attr('rx', 12)
      .attr('fill', '#252529').attr('stroke', accent).attr('stroke-width', 1.5);
    badgeNode.append('text').attr('x', cardX + cardW / 2).attr('y', cardY + 190).attr('text-anchor', 'middle')
      .attr('fill', C.white).style('font', `800 25px ${F.head}`).style('letter-spacing', '0.05em')
      .text(up(props.badge));
  }

  return {
    seek(t) {
      const p = snap(span(t, 0, 0.22));
      const fade = life > 1.2 ? presence(t, life, 0.12) : 1;
      root.attr('opacity', p * fade).attr('transform', `translate(0 ${((1 - p) * -18).toFixed(1)})`);
      if (hTotalNode) {
        hTotalNode.text(count(String(props.totalValue), snap(span(t, props.totalAt ?? 0.15, 0.45))));
      }
      hRowNodes.forEach((rn) => {
        const rp = snap(span(t, rn.at, 0.25));
        rn.g.attr('opacity', rp);
        rn.vn.text(count(rn.rawVal, snap(span(t, rn.at, 0.4))));
      });
      badgeNode.attr('opacity', snap(span(t, 0.2, 0.25)));
    },
  };
}
