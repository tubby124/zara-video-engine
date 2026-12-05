/*
 * HTML builders for cover frames, scene cards/backdrops, and animated caption overlays.
 */
import { existsSync } from 'node:fs';
import { resolveThemeVisualMeta } from '../contract-check.mjs';
import {
  NEUTRAL,
  resolveAspectDimensions,
  scaleSafeZones,
  resolvePipGeometry,
  buildCombinedFontCss,
  buildCardLookCss,
  contrastRatio,
  pickHighContrast,
  hexToRgba,
  escapeHtml,
} from './layout-and-constants.mjs';
import {
  resolveCaptionPosition,
  resolveHighlightColor,
  resolveCaptionPreset,
  buildCaptionPresetCss,
} from './caption-presets.mjs';

export function buildCoverHtml({ storyboard, styleProfile }) {
  const c = styleProfile.colors;
  const f = styleProfile.fonts;
  const cap = styleProfile.captions;
  const cover = storyboard.cover;
  const visualMeta = resolveThemeVisualMeta(styleProfile.style_id, styleProfile.theme);
  const fontFaceCss = buildCombinedFontCss(visualMeta?.theme || styleProfile.theme, styleProfile);
  const textColor = pickHighContrast(c.paper, [c.accent3, c.ink, cap.color]);
  const cardCss = buildCardLookCss(visualMeta?.look?.card, visualMeta?.look?.radius, c, textColor);
  const isFullTheme = String(styleProfile.style_id || '').startsWith('theme:');
  const outerBg = isFullTheme && visualMeta?.frame?.background
    ? visualMeta.frame.background
    : `radial-gradient(circle at 50% 25%, ${hexToRgba(c.accent2, 0.32)}, ${c.paper} 68%)`;
  const badgeRadius = styleProfile.cover_style.badge_style === 'bold_pill' ? '999px' : '14px';
  const badgeText = storyboard.platform.replace(/_/g, ' ').toUpperCase();
  const badgeTextColor = pickHighContrast(c.accent, [c.ink, c.accent3, c.paper, cap.color]);
  const subtitleColor = pickHighContrast(c.paper, [cap.highlight_color, textColor]);
  const bgPath = cover.background_image && existsSync(cover.background_image)
    ? cover.background_image
    : (storyboard.scenes?.[0]?.background_image && existsSync(storyboard.scenes[0].background_image)
      ? storyboard.scenes[0].background_image
      : null);

  const safeBg = bgPath
    ? `linear-gradient(160deg, ${hexToRgba(c.paper, 0.62)}, ${hexToRgba(c.paper, 0.80)})`
    : cardCss.bg;
  const dims = resolveAspectDimensions(storyboard);
  const safe = scaleSafeZones(styleProfile.safe_zones, dims);
  // center_4x5 safe zone: tallest 4:5 box that fits the canvas, vertically centered (285/1350 on 9:16).
  const safeH = Math.min(dims.height, Math.round(dims.width * 1.25));
  const safeTop = Math.round((dims.height - safeH) / 2);

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  ${fontFaceCss}
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: ${dims.width}px;
    height: ${dims.height}px;
    overflow: hidden;
    position: relative;
    background: ${outerBg};
    color: ${textColor};
    font-family: "${f.text}", system-ui, sans-serif;
  }
  .bg-art {
    position: absolute;
    inset: 0;
    width: ${dims.width}px;
    height: ${dims.height}px;
    object-fit: cover;
  }
  .bg-scrim {
    position: absolute;
    inset: 0;
    background: radial-gradient(circle at 50% 45%, ${hexToRgba(c.paper, 0.34)}, ${hexToRgba(c.paper, 0.82)} 78%);
  }
  .safe-4x5 {
    position: absolute;
    left: ${safe.left_px}px;
    right: ${safe.right_px}px;
    top: ${safeTop}px;
    height: ${safeH}px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    text-align: center;
    padding: 48px;
    border-radius: ${cardCss.radius};
    background: ${safeBg};
    border: ${bgPath ? `4px solid ${hexToRgba(c.accent, 0.72)}` : cardCss.border};
    box-shadow: ${cardCss.shadow};
    ${bgPath ? '' : cardCss.extra}
  }
  .badge {
    display: inline-block;
    padding: 14px 34px;
    border-radius: ${badgeRadius};
    background: ${c.accent};
    color: ${badgeTextColor};
    font-family: "${f.display}", system-ui, sans-serif;
    font-weight: 900;
    font-size: 32px;
    letter-spacing: 2px;
    margin-bottom: 44px;
    box-shadow: 0 8px 24px ${hexToRgba(c.paper, 0.5)};
  }
  .title {
    font-family: "${f.display}", system-ui, sans-serif;
    font-weight: 900;
    font-size: 104px;
    line-height: 1.02;
    color: ${textColor};
    margin-bottom: 32px;
    text-shadow: 0 8px 30px ${hexToRgba(c.paper, 0.85)};
  }
  .subtitle {
    font-family: "${f.text}", system-ui, sans-serif;
    font-weight: 700;
    font-size: 46px;
    line-height: 1.28;
    color: ${subtitleColor};
    max-width: 820px;
    text-shadow: 0 4px 18px ${hexToRgba(c.paper, 0.8)};
  }
  .accent-bar {
    width: 200px;
    height: 12px;
    border-radius: 6px;
    background: ${c.accent2};
    margin-top: 48px;
  }
</style>
</head>
<body>
  ${bgPath ? `<img class="bg-art" src="file://${bgPath}" /><div class="bg-scrim"></div>` : ''}
  <div class="safe-4x5">
    <div class="badge">${escapeHtml(badgeText)}</div>
    <h1 class="title">${escapeHtml(cover.title)}</h1>
    ${cover.subtitle ? `<p class="subtitle">${escapeHtml(cover.subtitle)}</p>` : ''}
    <div class="accent-bar"></div>
  </div>
</body>
</html>`;
}

/*
 * variant: 'card' (legacy full card: HUD + headline + static caption box, used as split secondary)
 *          'backdrop' (faceless base layer: headline + motion card only; HUD and animated word-pop
 *          captions are composited on top by the caption overlay timeline).
 */
export function buildSceneHtml({ scene, totalScenes, storyboard, styleProfile, variant = 'card' }) {
  const c = styleProfile.colors;
  const f = styleProfile.fonts;
  const cap = styleProfile.captions;
  const dims = resolveAspectDimensions(storyboard);
  const safe = scaleSafeZones(styleProfile.safe_zones, dims);
  const isBackdrop = variant === 'backdrop';
  const highlight = resolveHighlightColor(storyboard, styleProfile).color;
  const captionPosition = resolveCaptionPosition(storyboard, styleProfile);
  const sy = dims.height / 1920;
  // Backdrop: keep the headline card clear of wherever the animated captions will land.
  const stageJustify = !isBackdrop
    ? 'space-between'
    : captionPosition === 'center'
      ? 'flex-start'
      : captionPosition === 'top'
        ? 'flex-end'
        : 'center';
  const heroOffsetCss = isBackdrop && captionPosition === 'center' ? `margin-top: ${Math.round(40 * sy)}px;` : '';
  const progressPct = Math.round((scene.n / totalScenes) * 100);
  const textColor = pickHighContrast(c.paper, [c.accent3, c.ink, cap.color]);
  const captionBgColor = pickHighContrast(cap.color, [c.ink, c.paper, c.accent3]);
  const bgCaption = cap.background_box ? hexToRgba(captionBgColor, 0.85) : 'transparent';
  const visualMeta = resolveThemeVisualMeta(styleProfile.style_id, styleProfile.theme);
  const fontFaceCss = buildCombinedFontCss(visualMeta?.theme || styleProfile.theme, styleProfile);
  const cardCss = buildCardLookCss(visualMeta?.look?.card, visualMeta?.look?.radius, c, textColor);
  const isFullTheme = String(styleProfile.style_id || '').startsWith('theme:');
  const outerBg = isFullTheme && visualMeta?.frame?.background
    ? visualMeta.frame.background
    : `linear-gradient(175deg, ${c.paper} 0%, ${hexToRgba(c.paper, 0.96)} 100%)`;

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  ${fontFaceCss}
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: ${dims.width}px;
    height: ${dims.height}px;
    overflow: hidden;
    background: ${outerBg};
    color: ${textColor};
    font-family: "${f.text}", system-ui, sans-serif;
  }
  .glow {
    position: absolute;
    inset: 0;
    background: radial-gradient(circle at 50% 35%, ${hexToRgba(c.accent, 0.22)}, transparent 62%);
  }
  .stage {
    position: relative;
    width: 100%;
    height: 100%;
    padding: ${safe.top_px}px ${safe.right_px}px ${safe.bottom_px}px ${safe.left_px}px;
    display: flex;
    flex-direction: column;
    justify-content: ${stageJustify};
  }
  .top-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 24px;
  }
  .pill {
    display: inline-block;
    padding: 12px 28px;
    border-radius: 999px;
    background: ${hexToRgba(c.accent2, 0.22)};
    border: 2px solid ${c.accent2};
    color: ${textColor};
    font-family: "${f.display}", system-ui, sans-serif;
    font-weight: 700;
    font-size: 28px;
    letter-spacing: 1px;
  }
  .progress-track {
    flex: 1;
    height: 10px;
    border-radius: 999px;
    background: ${hexToRgba(textColor, 0.16)};
    overflow: hidden;
  }
  .progress-fill {
    width: ${progressPct}%;
    height: 100%;
    background: ${c.accent};
  }
  .hero-card {
    background: ${cardCss.bg};
    border: ${cardCss.border};
    border-radius: ${cardCss.radius};
    padding: 56px 48px;
    box-shadow: ${cardCss.shadow};
    ${cardCss.extra}
    ${heroOffsetCss}
    text-align: center;
  }
  .on-screen {
    font-family: "${f.display}", system-ui, sans-serif;
    font-weight: 900;
    font-size: 76px;
    line-height: 1.08;
    color: ${textColor};
  }
  .caption-box {
    background: ${bgCaption};
    border-left: 8px solid ${highlight};
    border-radius: 20px;
    padding: 28px 34px;
  }
  .caption-text {
    font-family: "${cap.font}", system-ui, sans-serif;
    font-weight: ${cap.weight};
    font-size: 40px;
    line-height: 1.3;
    color: ${cap.color};
  }
  .motion-card {
    margin-top: 24px;
    padding: 22px 26px;
    border-radius: 18px;
    background: ${hexToRgba(c.paper, 0.92)};
    border: 2px solid ${c.accent2};
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .motion-card-title {
    font-family: "${f.display}", system-ui, sans-serif;
    font-size: 26px;
    font-weight: 800;
    letter-spacing: 1px;
    text-transform: uppercase;
    color: ${c.accent2};
  }
  .motion-card-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 16px;
    font-size: 28px;
    font-weight: 700;
    color: ${textColor};
    padding: 8px 0;
    border-bottom: 1px solid ${hexToRgba(textColor, 0.14)};
  }
  .motion-card-row:last-child { border-bottom: none; }
  .motion-card-val { color: ${c.accent}; font-weight: 800; }
  .watermark-tag {
    font-size: 22px;
    font-weight: 700;
    letter-spacing: 1px;
    color: ${hexToRgba(textColor, 0.65)};
  }
</style>
</head>
<body>
  <div class="glow"></div>
  <div class="stage">
    ${isBackdrop ? '' : `<div class="top-bar">
      ${storyboard?.hud_mode === 'cinematic'
        ? (scene.source_badge ? `<span class="pill">${escapeHtml(scene.source_badge)}</span>` : '')
        : `<span class="pill">SCENE ${scene.n} / ${totalScenes}</span>`}
      <div class="progress-track"><div class="progress-fill"></div></div>
      ${storyboard?.watermark ? `<span class="watermark-tag">${escapeHtml(storyboard.watermark)}</span>` : ''}
    </div>`}
    <div class="hero-card">
      <div class="on-screen">${escapeHtml(scene.on_screen_text || storyboard.cover.title)}</div>
      ${scene.motion_card ? `<div class="motion-card">
        <div class="motion-card-title">${escapeHtml(scene.motion_card.title || scene.motion_card.type || 'TELEMETRY')}</div>
        ${(scene.motion_card.items || []).map((it) => `<div class="motion-card-row"><span>${it.checked === true ? '✓ ' : it.checked === false ? '✕ ' : ''}${escapeHtml(it.label || '')}</span><span class="motion-card-val">${escapeHtml(it.value || '')}</span></div>`).join('')}
      </div>` : ''}
    </div>
    ${isBackdrop ? '' : `<div class="caption-box">
      <div class="caption-text">${escapeHtml(scene.script)}</div>
    </div>`}
  </div>
</body>
</html>`;
}

export function buildCaptionOverlayHtml({
  scene,
  totalScenes,
  storyboard = {},
  styleProfile,
  chunkWords = [],
  activeWordIndex = -1,
  hasPip = false,
  showHeadline = true,
}) {
  const c = styleProfile.colors;
  const f = styleProfile.fonts;
  const cap = styleProfile.captions;
  const dims = resolveAspectDimensions(storyboard);
  const sy = dims.height / 1920;
  const safe = scaleSafeZones(styleProfile.safe_zones, dims);
  const pip = resolvePipGeometry(dims);
  const captionPosition = resolveCaptionPosition(storyboard, styleProfile);
  const highlight = resolveHighlightColor(storyboard, styleProfile);
  const progressPct = Math.round((scene.n / totalScenes) * 100);
  const textColor = pickHighContrast(c.paper, [c.accent3, c.ink, cap.color]);
  const badgeTextColor = pickHighContrast(c.accent, [c.ink, c.accent3, c.paper, cap.color]);
  const outlineColor = pickHighContrast(cap.color, [c.ink, c.paper]);
  const captionPreset = resolveCaptionPreset(storyboard, styleProfile);
  // An explicit storyboard highlightColor is honored verbatim; otherwise keep the preset highlight (then accent)
  // as long as it reads at WCAG 4.5:1 against the near-black stroke every viral preset sits on, else fall back to white.
  const legibleHighlight = [highlight.color, c.accent].find((hex) => hex && contrastRatio(NEUTRAL.nearBlack, hex) >= 4.5);
  const activeTextColor = highlight.explicit ? highlight.color : (legibleHighlight || NEUTRAL.white);
  const presetCss = buildCaptionPresetCss({ captionPreset, cap, f, highlightColor: highlight.color, activeTextColor, outlineColor, dims });
  const captionStageCss = captionPosition === 'top'
    ? `top: ${safe.top_px + Math.round(200 * sy)}px;`
    : captionPosition === 'center'
      ? 'top: 50%; transform: translateY(-50%);'
      : `bottom: ${safe.bottom_px + Math.round(60 * sy)}px;`;
  const visualMeta = resolveThemeVisualMeta(styleProfile.style_id, styleProfile.theme);
  const fontFaceCss = buildCombinedFontCss(visualMeta?.theme || styleProfile.theme, styleProfile);
  const headline = showHeadline ? (scene.on_screen_text || '').trim() : '';

  const wordsHtml = chunkWords.map((w, idx) => {
    const isActive = idx === activeWordIndex;
    return `<span class="word${isActive ? ' active' : ''}">${escapeHtml(w.text)}</span>`;
  }).join(' ');

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  ${fontFaceCss}
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: ${dims.width}px;
    height: ${dims.height}px;
    overflow: hidden;
    background: transparent;
    font-family: "${f.text}", system-ui, sans-serif;
  }
  .top-scrim {
    position: absolute;
    left: 0;
    right: 0;
    top: 0;
    height: ${safe.top_px + Math.round(220 * sy)}px;
    background: linear-gradient(to bottom, ${hexToRgba(c.paper, 0.82)} 0%, ${hexToRgba(c.paper, 0.38)} 60%, transparent 100%);
  }
  .bottom-scrim {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: ${safe.bottom_px + Math.round(420 * sy)}px;
    background: linear-gradient(to top, ${hexToRgba(c.paper, 0.88)} 0%, ${hexToRgba(c.paper, 0.52)} 58%, transparent 100%);
  }
  .top-hud {
    position: absolute;
    left: ${safe.left_px}px;
    right: ${safe.right_px}px;
    top: ${Math.max(48, safe.top_px - 36)}px;
    display: flex;
    flex-direction: column;
    gap: 20px;
  }
  .top-bar {
    display: flex;
    align-items: center;
    gap: 20px;
  }
  .pill {
    display: inline-block;
    padding: 10px 24px;
    border-radius: 999px;
    background: ${hexToRgba(c.paper, 0.84)};
    border: 2px solid ${c.accent2};
    color: ${textColor};
    font-family: "${f.display}", system-ui, sans-serif;
    font-weight: 800;
    font-size: 26px;
    letter-spacing: 1px;
  }
  .progress-track {
    flex: 1;
    height: 10px;
    border-radius: 999px;
    background: ${hexToRgba(textColor, 0.22)};
    overflow: hidden;
  }
  .progress-fill {
    width: ${progressPct}%;
    height: 100%;
    background: ${c.accent};
  }
  .headline-wrap {
    display: flex;
    justify-content: center;
  }
  .headline-pill {
    display: inline-block;
    padding: 14px 30px;
    border-radius: 16px;
    background: ${c.accent};
    color: ${badgeTextColor};
    border: 4px solid ${outlineColor};
    box-shadow: 6px 6px 0 ${outlineColor};
    font-family: "${f.display}", system-ui, sans-serif;
    font-weight: 900;
    font-size: 40px;
    letter-spacing: 1.5px;
    text-transform: uppercase;
    text-align: center;
  }
  .caption-stage {
    position: absolute;
    left: ${safe.left_px}px;
    right: ${safe.right_px}px;
    ${captionStageCss}
    display: flex;
    justify-content: center;
    align-items: center;
    text-align: center;
    min-height: 180px;
  }
${presetCss}
  .pip-ring {
    position: absolute;
    right: ${pip.right}px;
    top: ${pip.top}px;
    width: ${pip.size}px;
    height: ${pip.size}px;
    border-radius: 50%;
    border: 8px solid ${c.accent};
    box-shadow: 0 12px 32px ${hexToRgba(outlineColor, 0.75)};
    pointer-events: none;
  }
  .hud-telemetry {
    align-self: flex-end;
    padding: 14px 22px;
    border-radius: 14px;
    background: ${hexToRgba(c.paper, 0.88)};
    border: 2px solid ${c.accent2};
    color: ${textColor};
    display: flex;
    flex-direction: column;
    gap: 4px;
    max-width: 440px;
  }
  .hud-telemetry-label {
    font-size: 20px;
    font-weight: 700;
    letter-spacing: 1px;
    text-transform: uppercase;
    color: ${c.accent2};
  }
  .hud-telemetry-value {
    font-family: "${f.display}", system-ui, sans-serif;
    font-size: 32px;
    font-weight: 900;
    color: ${c.accent};
  }
  .hud-motion-card {
    padding: 16px 22px;
    border-radius: 16px;
    background: ${hexToRgba(c.paper, 0.88)};
    border: 2px solid ${c.accent2};
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .hud-motion-title {
    font-family: "${f.display}", system-ui, sans-serif;
    font-size: 22px;
    font-weight: 800;
    letter-spacing: 1px;
    text-transform: uppercase;
    color: ${c.accent2};
  }
  .hud-motion-row {
    display: flex;
    justify-content: space-between;
    gap: 16px;
    font-size: 24px;
    font-weight: 700;
    color: ${textColor};
  }
  .hud-motion-val { color: ${c.accent}; font-weight: 800; }
  .watermark-hud {
    font-size: 22px;
    font-weight: 700;
    letter-spacing: 1px;
    color: ${hexToRgba(textColor, 0.65)};
  }
</style>
</head>
<body>
  <div class="top-scrim"></div>
  <div class="bottom-scrim"></div>
  ${hasPip ? '<div class="pip-ring"></div>' : ''}
  <div class="top-hud">
    <div class="top-bar">
      ${storyboard?.hud_mode === 'cinematic'
        ? (scene.source_badge ? `<span class="pill">${escapeHtml(scene.source_badge)}</span>` : '')
        : `<span class="pill">SCENE ${scene.n} / ${totalScenes}</span>`}
      <div class="progress-track"><div class="progress-fill"></div></div>
      ${storyboard?.watermark ? `<span class="watermark-hud">${escapeHtml(storyboard.watermark)}</span>` : ''}
    </div>
    ${headline ? `<div class="headline-wrap"><div class="headline-pill">${escapeHtml(headline)}</div></div>` : ''}
    ${scene.hud_metric ? `<div class="hud-telemetry">
      <div class="hud-telemetry-label">${escapeHtml(scene.hud_metric.label || 'TELEMETRY')}</div>
      <div class="hud-telemetry-value">${escapeHtml(scene.hud_metric.value || '')}${scene.hud_metric.status ? ` · ${escapeHtml(scene.hud_metric.status)}` : ''}</div>
    </div>` : ''}
    ${scene.motion_card ? `<div class="hud-motion-card">
      <div class="hud-motion-title">${escapeHtml(scene.motion_card.title || scene.motion_card.type || 'CHECKLIST')}</div>
      ${(scene.motion_card.items || []).map((it) => `<div class="hud-motion-row"><span>${it.checked === true ? '✓ ' : it.checked === false ? '✕ ' : ''}${escapeHtml(it.label || '')}</span><span class="hud-motion-val">${escapeHtml(it.value || '')}</span></div>`).join('')}
    </div>` : ''}
  </div>
  <div class="caption-stage" data-position="${captionPosition}" data-preset="${captionPreset}" data-aspect="${dims.aspect}">
    ${chunkWords.length > 0 ? `<div class="caption-line">${wordsHtml}</div>` : ''}
  </div>
</body>
</html>`;
}
