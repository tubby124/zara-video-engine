import {stage, clamp} from '../../kit.js';

// Always-on luxury gold scrub/progress bar for vertical Reels.
// Props: x, width, y, height, duration (seconds; defaults to overlay life), trackColor, startColor, endColor.
export const meta = {duration: 43.211, live: true};
export const defaults = {
  x: 48,
  width: 984,
  y: 1888,
  height: 8,
  duration: null,
  trackColor: '#262930',
  startColor: '#D4AF37',
  endColor: '#FFD43B',
};

let seq = 0;

export function mount(el, props = defaults) {
  const p = {...defaults, ...props};
  const st = stage(el, {mode: 'overlay', grain: false});
  const svg = st.svg;
  const id = `prog-bar-${++seq}`;
  const defs = svg.append('defs');

  const grad = defs.append('linearGradient')
    .attr('id', `${id}-grad`)
    .attr('x1', '0%').attr('y1', '0%')
    .attr('x2', '100%').attr('y2', '0%');
  grad.append('stop').attr('offset', '0%').attr('stop-color', p.startColor);
  grad.append('stop').attr('offset', '100%').attr('stop-color', p.endColor);

  const g = st.root.append('g');
  const r = p.height / 2;

  // Track
  g.append('rect')
    .attr('x', p.x)
    .attr('y', p.y)
    .attr('width', p.width)
    .attr('height', p.height)
    .attr('rx', r)
    .attr('fill', p.trackColor)
    .attr('opacity', 0.85);

  // Fill
  const fill = g.append('rect')
    .attr('x', p.x)
    .attr('y', p.y)
    .attr('width', 0)
    .attr('height', p.height)
    .attr('rx', r)
    .attr('fill', `url(#${id}-grad)`);

  // Leading glow dot
  const glow = g.append('circle')
    .attr('cx', p.x)
    .attr('cy', p.y + r)
    .attr('r', p.height * 1.45)
    .attr('fill', p.endColor)
    .attr('opacity', 0.28);

  const dot = g.append('circle')
    .attr('cx', p.x)
    .attr('cy', p.y + r)
    .attr('r', p.height * 0.72)
    .attr('fill', p.endColor);

  const total = Math.max(0.1, Number(p.duration ?? p.life ?? meta.duration));

  return {
    seek(t) {
      const q = clamp(t / total);
      const w = p.width * q;
      const cx = p.x + w;
      fill.attr('width', w.toFixed(2));
      glow.attr('cx', cx.toFixed(2)).attr('opacity', q > 0.002 ? 0.30 : 0);
      dot.attr('cx', cx.toFixed(2)).attr('opacity', q > 0.002 ? 1 : 0);
    },
  };
}
