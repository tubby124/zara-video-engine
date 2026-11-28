/*
 * Zara Video Engine — engine doctor / capabilities probe
 * Derived from ContentSkills (AGPL-3.0-only, commit 6b43068).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ENGINE_ROOT = join(__dirname, '..');

function probeCmd(cmd, args = ['--version']) {
  const res = spawnSync(cmd, args, { encoding: 'utf8', timeout: 5000 });
  if (res.error || res.status !== 0) {
    return { available: false, version: null, path: null };
  }
  const which = spawnSync('which', [cmd], { encoding: 'utf8', timeout: 3000 });
  const firstLine = (res.stdout || res.stderr || '').split(/\r?\n/)[0]?.trim() || null;
  return {
    available: true,
    version: firstLine,
    path: which.status === 0 ? which.stdout.trim() : cmd,
  };
}

function probePythonModule(pythonCmd, moduleName) {
  if (!pythonCmd) return { available: false, version: null };
  const res = spawnSync(
    pythonCmd,
    ['-c', `import ${moduleName}; print(getattr(${moduleName}, '__version__', 'installed'))`],
    { encoding: 'utf8', timeout: 5000 }
  );
  if (res.error || res.status !== 0) return { available: false, version: null };
  return { available: true, version: (res.stdout || '').trim() || 'installed' };
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const p of candidates) {
    if (existsSync(p)) return { available: true, path: p };
  }
  return { available: false, path: null };
}

export function detectCapabilities() {
  const nodeVer = process.version;
  const nodeMajor = Number(nodeVer.replace(/^v/, '').split('.')[0] || 0);
  const ffmpeg = probeCmd(process.env.FFMPEG_PATH || 'ffmpeg', ['-version']);
  const ffprobe = probeCmd(process.env.FFPROBE_PATH || 'ffprobe', ['-version']);
  const python = probeCmd(process.env.CONTENTSKILLS_VOICE_PYTHON || 'python3', ['--version']);
  const pythonBin = python.available ? (python.path || 'python3') : null;
  const opencv = probePythonModule(pythonBin, 'cv2');
  const kokoroPkg = probePythonModule(pythonBin, 'kokoro_onnx');
  const modelsDir = process.env.CONTENTSKILLS_VOICE_MODELS || join(ENGINE_ROOT, '.tools', 'voice-models');
  const kokoroModels = existsSync(join(modelsDir, 'kokoro-v1.1-zh.onnx'));
  const chrome = findChrome();
  const macosSay = existsSync('/usr/bin/say');

  const caps = {
    schema_version: '1.0',
    generated_at: new Date().toISOString(),
    platform: process.platform,
    arch: process.arch,
    tools: {
      node: { available: true, version: nodeVer, supported: nodeMajor >= 20, path: process.execPath },
      ffmpeg,
      ffprobe,
      chrome,
      python,
      opencv,
      kokoro: {
        available: kokoroPkg.available && kokoroModels,
        package_installed: kokoroPkg.available,
        models_present: kokoroModels,
        models_dir: modelsDir,
      },
      macos_say: { available: macosSay, path: macosSay ? '/usr/bin/say' : null },
    },
    modes: {
      faceless: ffmpeg.available && chrome.available,
      footage_effects: ffmpeg.available && python.available && opencv.available,
      story: false,
      voice_kokoro: kokoroPkg.available && kokoroModels,
      voice_draft_fallback: macosSay || ffmpeg.available,
    },
  };
  return caps;
}

export function writeCapabilities(outPath = join(process.cwd(), 'capabilities.json')) {
  const caps = detectCapabilities();
  writeFileSync(outPath, JSON.stringify(caps, null, 2) + '\n', 'utf8');
  return { outPath, caps };
}
