/*
 * FFmpeg filter_complex builders for transitions, footage trimming, PiP compositing, split layouts, and Ken Burns motion.
 */
import { ASPECT_DIMENSIONS, HOOK_PUNCH_IN, resolvePipGeometry } from './layout-and-constants.mjs';

/*
 * Scene transitions: storyboard.transition (none|fade|crossfade|slide|zoom) maps onto ffmpeg xfade.
 * Single-scene videos and unknown values fall back to a plain concat.
 */
const XFADE_BY_TRANSITION = Object.freeze({
  fade: 'fade',
  crossfade: 'dissolve',
  slide: 'slideleft',
  zoom: 'zoomin',
});
const TRANSITION_KINDS = ['none', ...Object.keys(XFADE_BY_TRANSITION)];

export function resolveTransition(storyboard) {
  const raw = String(storyboard?.transition ?? 'none').toLowerCase();
  const kind = TRANSITION_KINDS.includes(raw) ? raw : 'none';
  const rawDur = Number(storyboard?.transition_seconds ?? storyboard?.transitionSeconds);
  const durationS = Number.isFinite(rawDur) && rawDur > 0 ? Math.min(1.5, rawDur) : 0.35;
  return { kind, xfade: XFADE_BY_TRANSITION[kind] || null, durationS };
}

export function buildTransitionFilterComplex({ transition = 'none', segmentDurations = [], transitionS = 0.35 }) {
  const xfade = XFADE_BY_TRANSITION[transition];
  const durations = segmentDurations.map((d) => Number(d) || 0);
  if (!xfade || durations.length < 2 || durations.some((d) => d <= 0)) return null;
  const minDur = Math.min(...durations);
  // Each xfade needs both neighbours to outlast the blend; never eat more than ~40% of the shortest scene.
  const td = Number(Math.max(0.1, Math.min(transitionS, minDur * 0.4)).toFixed(3));
  if (minDur <= 0.3) return null;

  const videoParts = [];
  const audioParts = [];
  let offset = 0;
  let vIn = '[0:v]';
  let aIn = '[0:a]';
  const n = durations.length;
  for (let i = 1; i < n; i++) {
    offset += durations[i - 1] - td;
    const last = i === n - 1;
    const vOut = last ? '[vout]' : `[vx${i}]`;
    const aOut = last ? '[aout]' : `[ax${i}]`;
    videoParts.push(`${vIn}[${i}:v]xfade=transition=${xfade}:duration=${td.toFixed(3)}:offset=${offset.toFixed(3)}${vOut}`);
    audioParts.push(`${aIn}[${i}:a]acrossfade=d=${td.toFixed(3)}:c1=tri:c2=tri${aOut}`);
    vIn = vOut;
    aIn = aOut;
  }
  const totalDurationS = Number((durations.reduce((s, d) => s + d, 0) - (n - 1) * td).toFixed(3));
  return {
    xfade,
    transitionS: td,
    totalDurationS,
    filterComplex: [...videoParts, ...audioParts].join(';'),
    videoLabel: '[vout]',
    audioLabel: '[aout]',
  };
}

export function resolveFootageTrim(scene) {
  const inMs = scene?.media?.footage_in_ms;
  const outMs = scene?.media?.footage_out_ms;
  const startS = Number.isInteger(inMs) && inMs >= 0
    ? inMs / 1000
    : (Number(scene?.video_start_s) || 0);
  const clipDurS = Number.isInteger(outMs) && outMs > (Number.isInteger(inMs) ? inMs : 0)
    ? (outMs - (Number.isInteger(inMs) ? inMs : 0)) / 1000
    : null;
  return { startS, clipDurS };
}

export function buildPipCompositeTail({ pipInputIndex, maskInputIndex, overlayInputIndex, dims }) {
  const pip = resolvePipGeometry(dims);
  return `[${pipInputIndex}:v]scale=${pip.size}:${pip.size}:force_original_aspect_ratio=increase,crop=${pip.size}:${pip.size},setsar=1,format=rgba[piprgb];[${maskInputIndex}:v]format=gray[pipm];[piprgb][pipm]alphamerge[bubble];[bg][bubble]overlay=W-w-${pip.right}:${pip.top}:shortest=1[bgpip];[bgpip][${overlayInputIndex}:v]overlay=0:0:shortest=1,format=yuv420p[v]`;
}

export function buildSplitFilterComplex({
  layout = 'split_top',
  eqFilter = 'eq=contrast=1:saturation=1',
  fadeIn = '',
  hasPip = false,
  trimFilter = '',
  dims = ASPECT_DIMENSIONS['9:16'],
}) {
  const w = dims.width;
  // Both halves must stay even for yuv420p (1350 -> 676 + 674).
  const primaryH = Math.ceil(dims.height / 4) * 2;
  const secondaryH = dims.height - primaryH;
  const primaryChain = trimFilter
    ? `[0:v]${trimFilter},scale=${w}:${primaryH}:force_original_aspect_ratio=increase,crop=${w}:${primaryH},setsar=1[p]`
    : `[0:v]scale=${w}:${primaryH}:force_original_aspect_ratio=increase,crop=${w}:${primaryH},setsar=1[p]`;
  const secondaryChain = `[1:v]scale=${w}:${secondaryH}:force_original_aspect_ratio=increase,crop=${w}:${secondaryH},setsar=1[s]`;
  const stackOrder = layout === 'split_bottom' ? '[s][p]' : '[p][s]';
  const stackChain = `${stackOrder}vstack=inputs=2,${eqFilter}${fadeIn}[bg]`;
  const tail = hasPip
    ? buildPipCompositeTail({ pipInputIndex: 4, maskInputIndex: 5, overlayInputIndex: 2, dims })
    : `[bg][2:v]overlay=0:0:shortest=1,format=yuv420p[v]`;
  return `${primaryChain};${secondaryChain};${stackChain};${tail}`;
}

export function kenBurnsExpr(sceneN, frames, dims = ASPECT_DIMENSIONS['9:16']) {
  const f = Math.max(frames, 2);
  const size = `${dims.width}x${dims.height}`;
  if (sceneN === 1) {
    // Hook punch-in: ease-out from 1.0 to 1.12 inside the first 2 s (or the whole scene if shorter), then hold.
    const hookFrames = Math.max(2, Math.min(f, HOOK_PUNCH_IN.seconds * HOOK_PUNCH_IN.fps));
    const delta = (HOOK_PUNCH_IN.zoomTo - HOOK_PUNCH_IN.zoomFrom).toFixed(2);
    return `zoompan=z='${HOOK_PUNCH_IN.zoomFrom.toFixed(1)}+${delta}*(1-pow(1-min(on/${hookFrames}\\,1)\\,3))':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${f}:s=${size}:fps=30`;
  }
  switch (sceneN % 4) {
    case 1:
      return `zoompan=z='1.0+0.12*on/${f}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${f}:s=${size}:fps=30`;
    case 2:
      return `zoompan=z='1.12-0.10*on/${f}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${f}:s=${size}:fps=30`;
    case 3:
      return `zoompan=z='1.08':x='(iw-iw/zoom)*on/${f}':y='ih/2-(ih/zoom/2)':d=${f}:s=${size}:fps=30`;
    default:
      return `zoompan=z='1.08':x='(iw-iw/zoom)*(1-on/${f})':y='ih/2-(ih/zoom/2)':d=${f}:s=${size}:fps=30`;
  }
}
