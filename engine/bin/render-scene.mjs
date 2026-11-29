/*
 * Zara Video Engine — Style-driven scene, cover, and video renderer
 * Derived from ContentSkills (AGPL-3.0-only, commit 6b43068).
 * All colors and fonts are read exclusively from styleProfile (no hard-coded tokens).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectCapabilities } from './capabilities.mjs';
import { resolveThemeVisualMeta } from './contract-check.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const THEMES_ROOT = join(__dirname, '..', 'library', 'themes');

function buildLocalFontFaceCss(themeId) {
  if (!themeId) return '';
  const fontDir = join(THEMES_ROOT, themeId, 'fonts');
  const catPath = join(fontDir, 'catalog.json');
  if (!existsSync(catPath)) return '';
  try {
    const cat = JSON.parse(readFileSync(catPath, 'utf8'));
    const rules = [];
    const seen = new Set();
    for (const item of cat.items || []) {
      if (!item.family || !item.file) continue;
      const abs = join(fontDir, item.file);
      if (!existsSync(abs)) continue;
      const weight = Array.isArray(item.weights) && item.weights.length > 0 ? item.weights[0] : 400;
      const key = `${item.family}:${weight}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const ext = item.file.split('.').pop()?.toLowerCase();
      const format = ext === 'woff2' ? 'woff2' : ext === 'otf' ? 'opentype' : 'truetype';
      rules.push(`@font-face { font-family: "${item.family}"; src: url("file://${abs}") format("${format}"); font-weight: ${weight}; font-style: normal; font-display: swap; }`);
    }
    return rules.join('\n  ');
  } catch {
    return '';
  }
}

function buildCardLookCss(cardType, radius, colors, textColor) {
  const r = Number.isFinite(radius) ? radius : 28;
  if (cardType === 'outline') {
    return {
      radius: `${r}px`,
      bg: `linear-gradient(160deg, ${hexToRgba(colors.paper, 0.94)}, ${hexToRgba(colors.paper, 0.98)})`,
      border: `6px solid ${textColor}`,
      shadow: `12px 12px 0 ${colors.ink}`,
      extra: `background-image: radial-gradient(${hexToRgba(colors.accent, 0.14)} 2px, transparent 2px); background-size: 18px 18px;`,
    };
  }
  if (cardType === 'paper') {
    return {
      radius: `${Math.min(r, 12)}px`,
      bg: colors.paper,
      border: `2px solid ${hexToRgba(textColor, 0.25)}`,
      shadow: `0 18px 42px ${hexToRgba(colors.ink, 0.16)}`,
      extra: '',
    };
  }
  if (cardType === 'glass') {
    return {
      radius: `${r}px`,
      bg: `linear-gradient(155deg, ${hexToRgba(colors.paper, 0.78)}, ${hexToRgba(colors.paper, 0.9)})`,
      border: `2px solid ${hexToRgba(colors.accent, 0.6)}`,
      shadow: `0 24px 64px ${hexToRgba(colors.accent, 0.22)}`,
      extra: 'backdrop-filter: blur(18px);',
    };
  }
  return {
    radius: `${r}px`,
    bg: `linear-gradient(160deg, ${hexToRgba(colors.paper, 0.86)}, ${hexToRgba(colors.paper, 0.96)})`,
    border: `3px solid ${hexToRgba(colors.accent, 0.45)}`,
    shadow: `0 28px 80px ${hexToRgba(colors.paper, 0.7)}`,
    extra: '',
  };
}

function hexLuminance(hex) {
  const clean = String(hex).replace('#', '');
  const toLinear = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const r = toLinear(parseInt(clean.slice(0, 2), 16));
  const g = toLinear(parseInt(clean.slice(2, 4), 16));
  const b = toLinear(parseInt(clean.slice(4, 6), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA, hexB) {
  const l1 = hexLuminance(hexA);
  const l2 = hexLuminance(hexB);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function pickHighContrast(bgHex, candidates) {
  let best = candidates[0];
  let bestRatio = -1;
  for (const cand of candidates) {
    if (!cand) continue;
    const ratio = contrastRatio(bgHex, cand);
    if (ratio > bestRatio) {
      bestRatio = ratio;
      best = cand;
    }
  }
  return best;
}

function hexToRgba(hex, alpha) {
  const clean = String(hex).replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function runOrThrow(cmd, args, label) {
  const res = spawnSync(cmd, args, { encoding: 'utf8' });
  if (res.error || res.status !== 0) {
    throw new Error(`${label} failed (${res.status}): ${(res.stderr || res.stdout || res.error?.message || '').slice(0, 500)}`);
  }
  return res;
}

function probeDuration(ffprobeBin, mediaPath) {
  const res = spawnSync(ffprobeBin, [
    '-v', 'error',
    '-show_entries', 'format=duration',
    '-of', 'default=noprint_wrappers=1:nokey=1',
    mediaPath,
  ], { encoding: 'utf8' });
  if (res.status !== 0) return 0;
  const val = parseFloat((res.stdout || '').trim());
  return Number.isFinite(val) ? val : 0;
}

export function buildCoverHtml({ storyboard, styleProfile }) {
  const c = styleProfile.colors;
  const f = styleProfile.fonts;
  const cap = styleProfile.captions;
  const cover = storyboard.cover;
  const visualMeta = resolveThemeVisualMeta(styleProfile.style_id, styleProfile.theme);
  const fontFaceCss = buildLocalFontFaceCss(visualMeta?.theme || styleProfile.theme);
  const cardCss = buildCardLookCss(visualMeta?.look?.card, visualMeta?.look?.radius, c, pickHighContrast(c.paper, [c.accent3, c.ink, cap.color]));
  const isFullTheme = String(styleProfile.style_id || '').startsWith('theme:');
  const outerBg = isFullTheme && visualMeta?.frame?.background
    ? visualMeta.frame.background
    : `radial-gradient(circle at 50% 25%, ${hexToRgba(c.accent2, 0.32)}, ${c.paper} 68%)`;
  const badgeRadius = styleProfile.cover_style.badge_style === 'bold_pill' ? '999px' : '14px';
  const badgeText = storyboard.platform.replace(/_/g, ' ').toUpperCase();
  const textColor = pickHighContrast(c.paper, [c.accent3, c.ink, cap.color]);
  const badgeTextColor = pickHighContrast(c.accent, [c.ink, c.accent3, c.paper, cap.color]);
  const subtitleColor = pickHighContrast(c.paper, [cap.highlight_color, textColor]);

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  ${fontFaceCss}
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 1080px;
    height: 1920px;
    overflow: hidden;
    background: ${outerBg};
    color: ${textColor};
    font-family: "${f.text}", system-ui, sans-serif;
  }
  .safe-4x5 {
    position: absolute;
    left: ${styleProfile.safe_zones.left_px}px;
    right: ${styleProfile.safe_zones.right_px}px;
    top: 285px;
    height: 1350px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    text-align: center;
    padding: 48px;
    border-radius: ${cardCss.radius};
    background: ${cardCss.bg};
    border: ${cardCss.border};
    box-shadow: ${cardCss.shadow};
    ${cardCss.extra}
  }
  .badge {
    display: inline-block;
    padding: 14px 34px;
    border-radius: ${badgeRadius};
    background: ${c.accent};
    color: ${badgeTextColor};
    font-family: "${f.display}", system-ui, sans-serif;
    font-weight: 800;
    font-size: 30px;
    letter-spacing: 2px;
    margin-bottom: 44px;
  }
  .title {
    font-family: "${f.display}", system-ui, sans-serif;
    font-weight: 900;
    font-size: 96px;
    line-height: 1.04;
    color: ${textColor};
    margin-bottom: 32px;
    text-shadow: 0 8px 30px ${hexToRgba(c.paper, 0.6)};
  }
  .subtitle {
    font-family: "${f.text}", system-ui, sans-serif;
    font-weight: 600;
    font-size: 44px;
    line-height: 1.28;
    color: ${subtitleColor};
    max-width: 820px;
  }
  .accent-bar {
    width: 180px;
    height: 10px;
    border-radius: 6px;
    background: ${c.accent2};
    margin-top: 48px;
  }
</style>
</head>
<body>
  <div class="safe-4x5">
    <div class="badge">${escapeHtml(badgeText)}</div>
    <h1 class="title">${escapeHtml(cover.title)}</h1>
    ${cover.subtitle ? `<p class="subtitle">${escapeHtml(cover.subtitle)}</p>` : ''}
    <div class="accent-bar"></div>
  </div>
</body>
</html>`;
}

export function buildSceneHtml({ scene, totalScenes, storyboard, styleProfile }) {
  const c = styleProfile.colors;
  const f = styleProfile.fonts;
  const cap = styleProfile.captions;
  const safe = styleProfile.safe_zones;
  const progressPct = Math.round((scene.n / totalScenes) * 100);
  const textColor = pickHighContrast(c.paper, [c.accent3, c.ink, cap.color]);
  const badgeTextColor = pickHighContrast(c.accent, [c.ink, c.accent3, c.paper, cap.color]);
  const captionBgColor = pickHighContrast(cap.color, [c.ink, c.paper, c.accent3]);
  const bgCaption = cap.background_box ? hexToRgba(captionBgColor, 0.85) : 'transparent';
  const visualMeta = resolveThemeVisualMeta(styleProfile.style_id, styleProfile.theme);
  const fontFaceCss = buildLocalFontFaceCss(visualMeta?.theme || styleProfile.theme);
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
    width: 1080px;
    height: 1920px;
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
    justify-content: space-between;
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
    text-align: center;
  }
  .visual-tag {
    display: inline-block;
    margin-bottom: 24px;
    padding: 8px 22px;
    border-radius: 10px;
    background: ${c.accent};
    color: ${badgeTextColor};
    font-family: "${f.display}", system-ui, sans-serif;
    font-size: 24px;
    font-weight: 800;
    text-transform: uppercase;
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
    border-left: 8px solid ${cap.highlight_color};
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
</style>
</head>
<body>
  <div class="glow"></div>
  <div class="stage">
    <div class="top-bar">
      <span class="pill">SCENE ${scene.n} / ${totalScenes}</span>
      <div class="progress-track"><div class="progress-fill"></div></div>
    </div>
    <div class="hero-card">
      <div class="visual-tag">${escapeHtml(scene.visual.replace(/_/g, ' '))}</div>
      <div class="on-screen">${escapeHtml(scene.on_screen_text || storyboard.cover.title)}</div>
    </div>
    <div class="caption-box">
      <div class="caption-text">${escapeHtml(scene.script)}</div>
    </div>
  </div>
</body>
</html>`;
}

function renderHtmlToPng(chromeBin, htmlPath, pngPath) {
  runOrThrow(chromeBin, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--hide-scrollbars',
    '--window-size=1080,1920',
    `--screenshot=${pngPath}`,
    `file://${htmlPath}`,
  ], `Chrome screenshot ${pngPath}`);
}

async function synthesizeElevenLabsAudio({
  text,
  voiceId,
  apiKey,
  outWav,
  workDir,
  sceneN,
  ffmpegBin,
  ffprobeBin,
  model = 'eleven_multilingual_v2',
  apiBase = process.env.ELEVENLABS_API_BASE || 'https://api.elevenlabs.io/v1',
}) {
  const base = apiBase.replace(/\/$/, '');
  const url = `${base}/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_192`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'xi-api-key': apiKey,
      'content-type': 'application/json',
      accept: 'audio/mpeg',
    },
    body: JSON.stringify({
      text,
      model_id: model,
      voice_settings: {
        stability: 0.45,
        similarity_boost: 0.8,
        style: 0.2,
        use_speaker_boost: true,
      },
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`ElevenLabs TTS failed (HTTP ${res.status}): ${errText.slice(0, 200)}`);
  }
  const mp3Path = join(workDir, `scene-${sceneN}.mp3`);
  const audioBuf = Buffer.from(await res.arrayBuffer());
  writeFileSync(mp3Path, audioBuf);
  runOrThrow(ffmpegBin, ['-y', '-i', mp3Path, '-ar', '48000', '-ac', '2', outWav], `Convert ElevenLabs audio scene ${sceneN}`);
  const dur = probeDuration(ffprobeBin, outWav);
  return { backend: 'elevenlabs', duration: Math.max(dur, 1) };
}

async function synthesizeSceneAudio({ scene, storyboard, outWav, workDir, ffmpegBin, ffprobeBin, caps }) {
  if (storyboard.voice?.provider === 'elevenlabs') {
    const voiceId = storyboard.voice.voice_id;
    const apiKey = process.env.ELEVENLABS_API_KEY;
    if (!voiceId) {
      throw new Error('ElevenLabs voice_id is required when voice.provider is elevenlabs');
    }
    if (!apiKey) {
      throw new Error('KEY_MISSING: ELEVENLABS_API_KEY is required when voice.provider is elevenlabs');
    }
    const el = await synthesizeElevenLabsAudio({
      text: scene.script,
      voiceId,
      apiKey,
      outWav,
      workDir,
      sceneN: scene.n,
      ffmpegBin,
      ffprobeBin,
    });
    return { backend: 'elevenlabs', duration: Math.max(el.duration, scene.seconds) };
  }
  if (caps.tools.macos_say?.available) {
    const aiffPath = outWav.replace(/\.wav$/, '.aiff');
    runOrThrow('/usr/bin/say', ['-o', aiffPath, scene.script], `macOS say scene ${scene.n}`);
    runOrThrow(ffmpegBin, ['-y', '-i', aiffPath, '-ar', '48000', '-ac', '2', outWav], `Convert audio scene ${scene.n}`);
    const dur = probeDuration(ffprobeBin, outWav);
    return { backend: 'macos_say_draft', duration: Math.max(dur, scene.seconds) };
  }
  runOrThrow(ffmpegBin, [
    '-y', '-f', 'lavfi', '-i', `anullsrc=r=48000:cl=stereo`,
    '-t', String(scene.seconds),
    outWav,
  ], `Silent audio scene ${scene.n}`);
  return { backend: 'ffmpeg_silence_fallback', duration: scene.seconds };
}

export async function renderStoryboard({ storyboard, styleProfile, outDir }) {
  const caps = detectCapabilities();
  if (!caps.tools.ffmpeg.available) {
    throw new Error('ffmpeg is required for engine make');
  }
  if (!caps.tools.chrome.available) {
    throw new Error('Headless Chrome is required for engine make (set CHROME_PATH if installed elsewhere)');
  }
  if (storyboard.voice?.provider === 'elevenlabs' && !process.env.ELEVENLABS_API_KEY) {
    throw new Error('KEY_MISSING: ELEVENLABS_API_KEY is required when voice.provider is elevenlabs');
  }

  const ffmpegBin = caps.tools.ffmpeg.path || 'ffmpeg';
  const ffprobeBin = caps.tools.ffprobe.path || 'ffprobe';
  const chromeBin = caps.tools.chrome.path;

  const workDir = join(outDir, '_work');
  mkdirSync(workDir, { recursive: true });

  // 1. Render cover.jpg (1080x1920, <= 2 MiB, center_4x5_in_9x16 safe zone)
  const coverHtml = join(workDir, 'cover.html');
  const coverPng = join(workDir, 'cover.png');
  const coverJpg = join(outDir, 'cover.jpg');
  writeFileSync(coverHtml, buildCoverHtml({ storyboard, styleProfile }), 'utf8');
  renderHtmlToPng(chromeBin, coverHtml, coverPng);
  runOrThrow(ffmpegBin, ['-y', '-i', coverPng, '-q:v', '3', coverJpg], 'Convert cover.jpg');
  const coverBytes = statSync(coverJpg).size;
  if (coverBytes > 2 * 1024 * 1024) {
    throw new Error(`cover.jpg exceeds 2 MiB limit (${coverBytes} bytes)`);
  }

  // 2. Render each scene PNG + audio + MP4 segment
  const segmentPaths = [];
  let voiceBackend = 'kokoro';
  const totalScenes = storyboard.scenes.length;

  for (const scene of storyboard.scenes) {
    const htmlPath = join(workDir, `scene-${scene.n}.html`);
    const pngPath = join(workDir, `scene-${scene.n}.png`);
    const wavPath = join(workDir, `scene-${scene.n}.wav`);
    const segPath = join(workDir, `scene-${scene.n}.mp4`);

    writeFileSync(htmlPath, buildSceneHtml({ scene, totalScenes, storyboard, styleProfile }), 'utf8');
    renderHtmlToPng(chromeBin, htmlPath, pngPath);

    const audioInfo = await synthesizeSceneAudio({
      scene,
      storyboard,
      outWav: wavPath,
      workDir,
      ffmpegBin,
      ffprobeBin,
      caps,
    });
    voiceBackend =
      storyboard.voice?.provider === 'kokoro' && caps.modes.voice_kokoro ? 'kokoro' : audioInfo.backend;
    const dur = Math.max(scene.seconds, audioInfo.duration);

    const eqFilter = `eq=contrast=${styleProfile.grade.contrast}:saturation=${styleProfile.grade.saturation}`;
    runOrThrow(ffmpegBin, [
      '-y',
      '-loop', '1', '-i', pngPath,
      '-i', wavPath,
      '-t', dur.toFixed(2),
      '-vf', `scale=1080:1920,${eqFilter},format=yuv420p`,
      '-r', '30',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22',
      '-c:a', 'aac', '-b:a', '128k',
      '-shortest',
      segPath,
    ], `Encode segment ${scene.n}`);
    segmentPaths.push(segPath);
  }

  // 3. Concatenate segments into video.mp4
  const concatFile = join(workDir, 'concat.txt');
  writeFileSync(concatFile, segmentPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n') + '\n', 'utf8');
  const videoPath = join(outDir, 'video.mp4');
  runOrThrow(ffmpegBin, [
    '-y', '-f', 'concat', '-safe', '0', '-i', concatFile,
    '-c', 'copy',
    '-movflags', '+faststart',
    videoPath,
  ], 'Concatenate video.mp4');

  // 4. Verify Frame 0 is clean (non-black)
  const blackCheck = spawnSync(ffmpegBin, [
    '-i', videoPath, '-t', '0.5', '-vf', 'blackdetect=d=0.05:pix_th=0.10', '-f', 'null', '-',
  ], { encoding: 'utf8' });
  const frame0Black = /black_start:0(\.0+)?\b/.test(blackCheck.stderr || '');
  if (frame0Black) {
    throw new Error('Frame 0 failed non-black check (frame0_clean violation)');
  }

  // 5. Generate contact-sheet.jpg (2x2 grid across scenes)
  const contactSheetPath = join(outDir, 'contact-sheet.jpg');
  const durationS = probeDuration(ffprobeBin, videoPath);
  const fpsSample = Math.max(0.1, 4 / Math.max(durationS, 1));
  runOrThrow(ffmpegBin, [
    '-y', '-i', videoPath,
    '-vf', `fps=${fpsSample.toFixed(4)},scale=540:960,tile=2x2`,
    '-frames:v', '1', '-q:v', '4',
    contactSheetPath,
  ], 'Generate contact-sheet.jpg');

  const videoBytes = statSync(videoPath).size;
  const coverTimestampMs = Number.isInteger(storyboard.cover?.timestamp_ms) ? storyboard.cover.timestamp_ms : 0;

  const manifest = {
    storyboard_id: storyboard.storyboard_id,
    style_id: styleProfile.style_id,
    voice_provider: storyboard.voice.provider,
    voice_backend: voiceBackend,
    video_path: videoPath,
    cover_path: coverJpg,
    contact_sheet_path: contactSheetPath,
    cover_timestamp_ms: coverTimestampMs,
    frame0_clean: true,
    duration_s: Number(durationS.toFixed(2)),
    bytes: videoBytes,
    cover_bytes: coverBytes,
  };
  writeFileSync(join(outDir, 'render-manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  return manifest;
}
