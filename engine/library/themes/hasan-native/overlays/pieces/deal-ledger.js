import {C, F, stage, snap, span, count, up, presence, clamp} from '../../kit.js';

// Luxury dark-editorial real estate ledger card.
// mode: 'header' (compact top stage x:48, y:200, w:984, h:236) or 'cutaway' (full-frame 1080x1920 #0E0F12 takeover).
// Props: mode, kicker, title, image, rows ([{label, value, note, tone, at}]), totalLabel, totalValue, totalTone, badge, disclaimer.
export const meta = {duration: 4.0, live: true};
export const defaults = {
  mode: 'header',
  kicker: 'SASKATOON CASHFLOW REALITY',
  title: '$365K TOWNHOUSE',
  image: '',
  imageTag: '',
  imageNote: '',
  imageTilt: -2,
  rows: [],
  totalLabel: '',
  totalValue: '',
  totalTone: 'ember',
  badge: '',
  disclaimer: '',
};

const PAL = {
  obsidian: '#0E0F12',
  card: '#17191E',
  cardDeep: '#121418',
  rule: '#2A2E36',
  gold: '#FFD43B',
  goldMuted: '#D4AF37',
  emerald: '#34D399',
  coral: '#F87171',
  ivory: '#F5F5F2',
  dim: '#9CA3AF',
};

const TONE_COLOR = {
  ember: PAL.coral,
  coral: PAL.coral,
  emerald: PAL.emerald,
  gold: PAL.gold,
  white: PAL.ivory,
  bone: '#E5E7EB',
  dim: PAL.dim,
};

let seq = 0;

async function preloadImage(src) {
  if (!src) return null;
  const img = new Image();
  img.src = src;
  try {
    await img.decode();
    return img.naturalWidth > 0 ? img : null;
  } catch {
    return null;
  }
}

export async function mount(el, props = defaults) {
  const mode = props.mode === 'cutaway' ? 'cutaway' : 'header';
  const st = stage(el, {mode: 'overlay', grain: mode === 'cutaway'});
  const root = st.root.append('g');
  const life = props.life ?? meta.duration;
  const id = `deal-ledger-${++seq}`;
  const defs = st.svg.append('defs');

  if (mode === 'cutaway') {
    const totAccent = TONE_COLOR[props.totalTone] ?? PAL.gold;
    const loadedImg = await preloadImage(props.image);
    const hasImg = Boolean(loadedImg);

    // Solid obsidian edge-to-edge backdrop (never drifts or exposes gaps)
    root.append('rect').attr('x', 0).attr('y', 0).attr('width', 1080).attr('height', 1920).attr('fill', PAL.obsidian);

    // Broadcast-motion inner content group (subtle 1.00 -> 1.03 push)
    const content = root.append('g');

    // Top hairline accent
    content.append('line').attr('x1', 72).attr('y1', 165).attr('x2', 1008).attr('y2', 165)
      .attr('stroke', PAL.rule).attr('stroke-width', 1.5);

    const kGroup = content.append('g');
    if (props.kicker) {
      kGroup.append('text').attr('x', 72).attr('y', 222)
        .attr('fill', totAccent).style('font', `700 21px ${F.mono}`).style('letter-spacing', '0.22em')
        .text(up(props.kicker));
    }
    const titleNode = content.append('text').attr('x', 72).attr('y', 298)
      .attr('fill', PAL.ivory).style('font', `900 58px ${F.head}`).style('letter-spacing', '-0.02em')
      .text(up(props.title ?? ''));

    let cursorY = 336;

    // Optional die-cut showdown sticker (wide full-house silhouette, thick white border, colored glow shadow, pill tag)
    const imgGroup = content.append('g');
    if (hasImg) {
      const glowId = `${id}-sticker-glow`;
      const f = defs.append('filter').attr('id', glowId).attr('x', '-20%').attr('y', '-20%').attr('width', '140%').attr('height', '150%');
      f.append('feDropShadow').attr('dx', 0).attr('dy', 10).attr('stdDeviation', 12).attr('flood-color', '#000000').attr('flood-opacity', 0.65);
      f.append('feDropShadow').attr('dx', 0).attr('dy', 0).attr('stdDeviation', 8).attr('flood-color', totAccent).attr('flood-opacity', 0.55);

      const ix = 92, iy = cursorY + 4, iw = 416, ih = 318; // ~1.30:1 exact aspect ratio, full roof visible
      const tilt = Number(props.imageTilt ?? -2);
      const cx = ix + iw / 2, cy = iy + ih / 2;
      const sticker = imgGroup.append('g')
        .attr('transform', `rotate(${tilt} ${cx} ${cy})`)
        .attr('filter', `url(#${glowId})`);

      // Thick white die-cut sticker contour
      sticker.append('rect')
        .attr('x', ix - 6).attr('y', iy - 6).attr('width', iw + 12).attr('height', ih + 12).attr('rx', 24)
        .attr('fill', '#FFFFFF');
      const clip = defs.append('clipPath').attr('id', `${id}-img-clip`);
      clip.append('rect').attr('x', ix).attr('y', iy).attr('width', iw).attr('height', ih).attr('rx', 18);
      sticker.append('image')
        .attr('href', props.image)
        .attr('x', ix).attr('y', iy)
        .attr('width', iw).attr('height', ih)
        .attr('preserveAspectRatio', 'xMidYMid meet')
        .attr('clip-path', `url(#${id}-img-clip)`);

      // Right-side sticker label pill + callout note
      const tagX = 548, tagY = cursorY + 72;
      if (props.imageTag) {
        const pillG = imgGroup.append('g');
        pillG.append('rect').attr('x', tagX).attr('y', tagY).attr('width', 456).attr('height', 58).attr('rx', 14)
          .attr('fill', totAccent);
        pillG.append('text').attr('x', tagX + 228).attr('y', tagY + 38).attr('text-anchor', 'middle')
          .attr('fill', PAL.obsidian).style('font', `900 26px ${F.head}`).style('letter-spacing', '0.06em')
          .text(up(props.imageTag));
      }
      if (props.imageNote) {
        imgGroup.append('text').attr('x', tagX + 4).attr('y', tagY + 104)
          .attr('fill', PAL.ivory).style('font', `800 32px ${F.head}`).style('letter-spacing', '-0.01em')
          .text(up(props.imageNote));
      }
      imgGroup.append('text').attr('x', tagX + 4).attr('y', tagY + 148)
        .attr('fill', PAL.dim).style('font', `600 20px ${F.mono}`).style('letter-spacing', '0.08em')
        .text('FULL-SILHOUETTE COMPARISON');

      cursorY += ih + 34;
    } else {
      cursorY += 28;
    }

    const rows = props.rows ?? [];
    const rowH = hasImg ? 102 : 138;
    const rowGap = hasImg ? 14 : 24;
    const rowNodes = rows.map((r, i) => {
      const ry = cursorY + i * (rowH + rowGap);
      const g = content.append('g');
      g.append('rect').attr('x', 72).attr('y', ry).attr('width', 936).attr('height', rowH).attr('rx', 18)
        .attr('fill', PAL.card).attr('stroke', PAL.rule).attr('stroke-width', 1.5);
      g.append('text').attr('x', 106).attr('y', ry + (hasImg ? 48 : 56))
        .attr('fill', PAL.ivory).style('font', `700 ${hasImg ? 25 : 26}px ${F.sans}`).style('letter-spacing', '0.05em')
        .text(up(r.label ?? ''));
      if (r.note) {
        g.append('text').attr('x', 106).attr('y', ry + (hasImg ? 84 : 96))
          .attr('fill', PAL.dim).style('font', `600 19px ${F.sans}`)
          .text(up(r.note));
      }
      const valNode = g.append('text').attr('x', 974).attr('y', ry + (hasImg ? 70 : 84)).attr('text-anchor', 'end')
        .attr('fill', TONE_COLOR[r.tone] ?? PAL.ivory).style('font', `700 ${hasImg ? 46 : 52}px ${F.mono}`)
        .text(String(r.value ?? ''));
      return {g, valNode, rawVal: String(r.value ?? ''), at: r.at ?? i * 0.55};
    });

    const totY = cursorY + Math.max(1, rows.length) * (rowH + rowGap) + 12;
    const totH = hasImg ? 156 : 186;
    const totGroup = content.append('g');
    let totValNode = null;
    if (props.totalValue) {
      totGroup.append('rect').attr('x', 72).attr('y', totY).attr('width', 936).attr('height', totH).attr('rx', 22)
        .attr('fill', PAL.cardDeep).attr('stroke', totAccent).attr('stroke-width', 2.5);
      if (props.totalLabel) {
        totGroup.append('text').attr('x', 110).attr('y', totY + (hasImg ? 48 : 58))
          .attr('fill', PAL.dim).style('font', `700 21px ${F.mono}`).style('letter-spacing', '0.18em')
          .text(up(props.totalLabel));
      }
      totValNode = totGroup.append('text').attr('x', 110).attr('y', totY + (hasImg ? 120 : 140))
        .attr('fill', totAccent).style('font', `900 ${hasImg ? 66 : 74}px ${F.mono}`).style('letter-spacing', '-0.02em')
        .text(String(props.totalValue));
    }

    const badgeGroup = content.append('g');
    if (props.badge) {
      const by = props.totalValue ? totY + totH + 22 : totY + 20;
      badgeGroup.append('rect').attr('x', 72).attr('y', by).attr('width', 936).attr('height', 68).attr('rx', 14)
        .attr('fill', totAccent);
      badgeGroup.append('text').attr('x', 540).attr('y', by + 43).attr('text-anchor', 'middle')
        .attr('fill', PAL.obsidian).style('font', `900 26px ${F.head}`).style('letter-spacing', '0.05em')
        .text(up(props.badge));
    }

    // Disclaimer pinned inside IG safe zone (y = 1435 <= 1470)
    if (props.disclaimer) {
      content.append('line').attr('x1', 72).attr('y1', 1398).attr('x2', 1008).attr('y2', 1398)
        .attr('stroke', PAL.rule).attr('stroke-width', 1.2);
      content.append('text').attr('x', 540).attr('y', 1434).attr('text-anchor', 'middle')
        .attr('fill', PAL.dim).style('font', `600 18px ${F.mono}`).style('letter-spacing', '0.05em')
        .text(up(props.disclaimer));
    }

    return {
      seek(t) {
        st.tick(t);
        const fade = life > 1.2 ? presence(t, life, 0.14) : 1;
        root.attr('opacity', fade);
        // Subtle continuous broadcast drift 1.00 -> 1.03
        const drift = 1 + 0.03 * clamp(t / Math.max(0.5, life));
        content.attr('transform', `translate(540 800) scale(${drift.toFixed(4)}) translate(-540 -800)`);
        const tIn = snap(span(t, 0, 0.28));
        titleNode.attr('opacity', tIn);
        kGroup.attr('opacity', tIn);
        imgGroup.attr('opacity', snap(span(t, 0, 0.35)));
        rowNodes.forEach((rn) => {
          const p = snap(span(t, rn.at, 0.28));
          rn.g.attr('opacity', p).attr('transform', `translate(0 ${((1 - p) * 24).toFixed(1)})`);
          const c = snap(span(t, rn.at, 0.4));
          rn.valNode.text(count(rn.rawVal, c));
        });
        const totAt = props.totalAt ?? Math.max(0.4, (rows.length ? rows[rows.length - 1].at + 0.5 : 0.4));
        const tp = snap(span(t, totAt, 0.32));
        totGroup.attr('opacity', tp).attr('transform', `translate(0 ${((1 - tp) * 22).toFixed(1)})`);
        if (totValNode) totValNode.text(count(String(props.totalValue), snap(span(t, totAt, 0.45))));
        badgeGroup.attr('opacity', snap(span(t, totAt + 0.22, 0.25)));
      },
    };
  }

  // Header mode: compact luxury top card inside IG safe zone (y=200..436)
  const cardX = 48, cardY = 200, cardW = 984, cardH = 236;
  const accent = TONE_COLOR[props.totalTone] ?? PAL.gold;
  root.append('rect').attr('x', cardX).attr('y', cardY).attr('width', cardW).attr('height', cardH).attr('rx', 22)
    .attr('fill', PAL.card).attr('stroke', PAL.rule).attr('stroke-width', 2);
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
    .attr('fill', PAL.ivory).style('font', `900 ${titleSz}px ${F.head}`).style('letter-spacing', '-0.02em')
    .text(titleStr);

  let hTotalNode = null;
  if (hasRightTotal) {
    if (props.totalLabel) {
      root.append('text').attr('x', cardX + cardW - 34).attr('y', cardY + 42).attr('text-anchor', 'end')
        .attr('fill', PAL.dim).style('font', `700 18px ${F.mono}`).style('letter-spacing', '0.14em')
        .text(up(props.totalLabel));
    }
    hTotalNode = root.append('text').attr('x', cardX + cardW - 34).attr('y', cardY + 106).attr('text-anchor', 'end')
      .attr('fill', accent).style('font', `900 48px ${F.mono}`).style('letter-spacing', '-0.02em')
      .text(String(props.totalValue));
  }

  root.append('line').attr('x1', cardX + 36).attr('y1', cardY + 130).attr('x2', cardX + cardW - 34).attr('y2', cardY + 130)
    .attr('stroke', PAL.rule).attr('stroke-width', 1.5);

  const hRows = (props.rows ?? []).slice(0, 3);
  const hRowNodes = hRows.map((r, i) => {
    const colW = (cardW - 70) / Math.max(1, hRows.length);
    const rx = cardX + 36 + i * colW;
    const g = root.append('g');
    g.append('text').attr('x', rx).attr('y', cardY + 168)
      .attr('fill', PAL.dim).style('font', `700 18px ${F.mono}`).style('letter-spacing', '0.12em')
      .text(up(r.label ?? ''));
    const vn = g.append('text').attr('x', rx).attr('y', cardY + 210)
      .attr('fill', TONE_COLOR[r.tone] ?? PAL.ivory).style('font', `700 32px ${F.mono}`)
      .text(String(r.value ?? ''));
    return {g, vn, rawVal: String(r.value ?? ''), at: r.at ?? i * 0.45};
  });

  const badgeNode = root.append('g');
  if (!hRows.length && props.badge) {
    badgeNode.append('rect').attr('x', cardX + 36).attr('y', cardY + 150).attr('width', cardW - 70).attr('height', 62).attr('rx', 12)
      .attr('fill', PAL.cardDeep).attr('stroke', accent).attr('stroke-width', 1.5);
    badgeNode.append('text').attr('x', cardX + cardW / 2).attr('y', cardY + 190).attr('text-anchor', 'middle')
      .attr('fill', PAL.ivory).style('font', `800 24px ${F.head}`).style('letter-spacing', '0.05em')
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
