import {F, stage, snap, span, count, up, presence, clamp} from '../../kit.js';

// Side-by-side luxury comparison scoreboard with wide full-house die-cut showdown stickers.
// Props: kicker, left ({title, image, tag, items, total, tone}), right ({title, image, tag, items, total, tone}),
//        deltaText, subBanner, disclaimer.
export const meta = {duration: 3.7, live: true};

const PAL = {
  obsidian: '#0E0F12',
  card: '#17191E',
  cardHead: '#1F2229',
  rule: '#2A2E36',
  gold: '#FFD43B',
  emerald: '#34D399',
  coral: '#F87171',
  ivory: '#F5F5F2',
  dim: '#9CA3AF',
};

export const defaults = {
  kicker: 'THE VERDICT · OUT-OF-POCKET MATH',
  left: {
    title: '$365K TOWNHOUSE',
    image: '',
    tag: 'ATTACHED TOWNHOUSE',
    items: ['MORTGAGE: $1,984', 'CONDO FEE: $350', 'TAXES: $300', 'TENANT HELP: $0'],
    total: '$2,634/MO',
    tone: PAL.coral,
  },
  right: {
    title: '$550K + LEGAL SUITE',
    image: '',
    tag: 'DETACHED + SUITE',
    items: ['MORTGAGE+TAX: $3,455', 'SUITE RENT: -$1,500', 'LENDER BOOST: VARIES'],
    total: '$1,955/MO',
    tone: PAL.emerald,
  },
  deltaText: 'SAVE $679 / MONTH NET',
  subBanner: 'MORE HOUSE · LOWER MONTHLY OUT-OF-POCKET',
  disclaimer: 'EXAMPLE ONLY · MIN DOWN · 4.44% · 25YR · LENDER RULES VARY',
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
  const st = stage(el, {mode: 'overlay', grain: true});
  const root = st.root.append('g');
  const life = props.life ?? meta.duration;
  const L = props.left ?? defaults.left;
  const R = props.right ?? defaults.right;
  const id = `versus-${++seq}`;
  const defs = st.svg.append('defs');

  const [imgL, imgR] = await Promise.all([preloadImage(L.image), preloadImage(R.image)]);
  const hasPhotos = Boolean(imgL || imgR);

  // Solid obsidian edge-to-edge backdrop
  root.append('rect').attr('x', 0).attr('y', 0).attr('width', 1080).attr('height', 1920).attr('fill', PAL.obsidian);

  // Broadcast-motion inner content group (subtle 1.00 -> 1.03 push)
  const content = root.append('g');

  if (props.kicker) {
    content.append('text').attr('x', 540).attr('y', 222).attr('text-anchor', 'middle')
      .attr('fill', PAL.gold).style('font', `700 21px ${F.mono}`).style('letter-spacing', '0.22em')
      .text(up(props.kicker));
  }

  const colY = 256;
  const colW = 472;
  const colGap = 48; // 44 + 472 + 48 + 472 + 44 = 1080
  const colH = 824;

  const buildCol = (data, x, isRight, imgLoaded) => {
    const g = content.append('g');
    const tone = data.tone ?? PAL.ivory;
    g.append('rect').attr('x', x).attr('y', colY).attr('width', colW).attr('height', colH).attr('rx', 24)
      .attr('fill', PAL.card).attr('stroke', tone).attr('stroke-width', 2.5);
    g.append('rect').attr('x', x).attr('y', colY).attr('width', colW).attr('height', 72).attr('rx', 24)
      .attr('fill', PAL.cardHead);
    g.append('text').attr('x', x + colW / 2).attr('y', colY + 46).attr('text-anchor', 'middle')
      .attr('fill', PAL.ivory).style('font', `900 25px ${F.head}`).style('letter-spacing', '0.02em')
      .text(up(data.title ?? ''));

    let textStartY = colY + 138;
    if (hasPhotos && imgLoaded) {
      const glowId = `${id}-glow-${isRight ? 'r' : 'l'}`;
      const f = defs.append('filter').attr('id', glowId).attr('x', '-22%').attr('y', '-22%').attr('width', '144%').attr('height', '154%');
      f.append('feDropShadow').attr('dx', 0).attr('dy', 8).attr('stdDeviation', 10).attr('flood-color', '#000000').attr('flood-opacity', 0.7);
      f.append('feDropShadow').attr('dx', 0).attr('dy', 0).attr('stdDeviation', 7).attr('flood-color', tone).attr('flood-opacity', 0.55);

      // Wide full-roof sticker preserving 1.30:1 aspect ratio cleanly inside column
      const pw = 388, ph = 298;
      const px = x + (colW - pw) / 2;
      const py = colY + 94;
      const tilt = isRight ? 2 : -2;
      const cx = px + pw / 2, cy = py + ph / 2;

      const sticker = g.append('g')
        .attr('transform', `rotate(${tilt} ${cx} ${cy})`)
        .attr('filter', `url(#${glowId})`);
      // Thick crisp white die-cut sticker border
      sticker.append('rect').attr('x', px - 5).attr('y', py - 5).attr('width', pw + 10).attr('height', ph + 10).attr('rx', 20)
        .attr('fill', '#FFFFFF');
      const clipId = `${id}-clip-${isRight ? 'r' : 'l'}`;
      defs.append('clipPath').attr('id', clipId)
        .append('rect').attr('x', px).attr('y', py).attr('width', pw).attr('height', ph).attr('rx', 15);
      sticker.append('image').attr('href', data.image)
        .attr('x', px).attr('y', py).attr('width', pw).attr('height', ph)
        .attr('preserveAspectRatio', 'xMidYMid meet')
        .attr('clip-path', `url(#${clipId})`);

      // Label pill directly under sticker
      const pillY = py + ph + 18;
      if (data.tag) {
        g.append('rect').attr('x', x + 56).attr('y', pillY).attr('width', colW - 112).attr('height', 38).attr('rx', 10)
          .attr('fill', tone);
        g.append('text').attr('x', x + colW / 2).attr('y', pillY + 26).attr('text-anchor', 'middle')
          .attr('fill', PAL.obsidian).style('font', `900 18px ${F.head}`).style('letter-spacing', '0.07em')
          .text(up(data.tag));
      }
      textStartY = pillY + 80;
    }

    // Extra left padding on right column so text stays completely clear of center VS badge
    const padX = isRight ? 40 : 28;
    const lineStep = hasPhotos ? 46 : 78;
    (data.items ?? []).forEach((line, idx) => {
      g.append('text').attr('x', x + padX).attr('y', textStartY + idx * lineStep)
        .attr('fill', idx === 1 && tone === PAL.emerald ? PAL.emerald : PAL.ivory)
        .style('font', `700 22px ${F.mono}`)
        .text(up(line));
    });

    g.append('line').attr('x1', x + 28).attr('y1', colY + colH - 134).attr('x2', x + colW - 28).attr('y2', colY + colH - 134)
      .attr('stroke', PAL.rule).attr('stroke-width', 1.5);
    g.append('text').attr('x', x + colW / 2).attr('y', colY + colH - 96).attr('text-anchor', 'middle')
      .attr('fill', PAL.dim).style('font', `700 18px ${F.mono}`).style('letter-spacing', '0.18em')
      .text('MONTHLY NET');
    const totNode = g.append('text').attr('x', x + colW / 2).attr('y', colY + colH - 34).attr('text-anchor', 'middle')
      .attr('fill', tone).style('font', `900 50px ${F.mono}`).style('letter-spacing', '-0.02em')
      .text(String(data.total ?? ''));
    return {g, totNode, rawTot: String(data.total ?? '')};
  };

  const colL = buildCol(L, 44, false, imgL);
  const colR = buildCol(R, 44 + colW + colGap, true, imgR);

  // Compact gold VS badge centered between the two wide house stickers (zero text overlap!)
  const vsY = hasPhotos ? colY + 244 : colY + 310;
  const vs = content.append('g');
  vs.append('circle').attr('cx', 540).attr('cy', vsY).attr('r', 30)
    .attr('fill', PAL.obsidian).attr('stroke', PAL.gold).attr('stroke-width', 3);
  vs.append('text').attr('x', 540).attr('y', vsY + 9).attr('text-anchor', 'middle')
    .attr('fill', PAL.gold).style('font', `900 22px ${F.head}`).text('VS');

  // Bottom savings delta pill
  const deltaG = content.append('g');
  if (props.deltaText) {
    deltaG.append('rect').attr('x', 44).attr('y', 1126).attr('width', 992).attr('height', 116).attr('rx', 22)
      .attr('fill', PAL.emerald);
    deltaG.append('text').attr('x', 540).attr('y', 1200).attr('text-anchor', 'middle')
      .attr('fill', PAL.obsidian).style('font', `900 44px ${F.head}`).style('letter-spacing', '0.02em')
      .text(up(props.deltaText));
  }

  const subG = content.append('g');
  if (props.subBanner) {
    subG.append('rect').attr('x', 44).attr('y', 1272).attr('width', 992).attr('height', 78).attr('rx', 16)
      .attr('fill', PAL.card).attr('stroke', PAL.rule).attr('stroke-width', 1.5);
    subG.append('text').attr('x', 540).attr('y', 1320).attr('text-anchor', 'middle')
      .attr('fill', PAL.ivory).style('font', `700 23px ${F.mono}`).style('letter-spacing', '0.06em')
      .text(up(props.subBanner));
  }

  // Disclaimer safely inside IG safe zone (y = 1434 <= 1470)
  if (props.disclaimer) {
    content.append('line').attr('x1', 44).attr('y1', 1396).attr('x2', 1036).attr('y2', 1396)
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
      const pL = snap(span(t, 0, 0.35));
      const pR = snap(span(t, 0.22, 0.35));
      colL.g.attr('opacity', pL).attr('transform', `translate(${((1 - pL) * -100).toFixed(1)} 0)`);
      colR.g.attr('opacity', pR).attr('transform', `translate(${((1 - pR) * 100).toFixed(1)} 0)`);
      colL.totNode.text(count(colL.rawTot, snap(span(t, 0.1, 0.5))));
      colR.totNode.text(count(colR.rawTot, snap(span(t, 0.32, 0.5))));
      vs.attr('opacity', snap(span(t, 0.18, 0.25)));
      const dp = snap(span(t, 0.72, 0.35));
      deltaG.attr('opacity', dp).attr('transform', `translate(0 ${((1 - dp) * 22).toFixed(1)})`);
      subG.attr('opacity', snap(span(t, 0.95, 0.3)));
    },
  };
}
