import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { writeCapabilities } from '../bin/capabilities.mjs';
import { validateStoryboardContract, resolveStyleProfile } from '../bin/contract-check.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, '..', '..');

test('engine doctor writes capabilities.json with expected tool & mode keys', () => {
  const out = join(tmpdir(), `caps-${Date.now()}.json`);
  try {
    const { caps } = writeCapabilities(out);
    assert.equal(existsSync(out), true);
    assert.equal(caps.tools.node.available, true);
    assert.equal(typeof caps.modes.faceless, 'boolean');
    assert.equal(typeof caps.modes.footage_effects, 'boolean');
    assert.equal(typeof caps.modes.voice_kokoro, 'boolean');
  } finally {
    rmSync(out, { force: true });
  }
});

test('validateStoryboardContract accepts valid Saskatoon & AISA storyboards', () => {
  const sask = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-saskatoon-faceless.json'), 'utf8'));
  const aisa = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/storyboard-aisa-footage.json'), 'utf8'));
  assert.deepEqual(validateStoryboardContract(sask), []);
  assert.deepEqual(validateStoryboardContract(aisa), []);
});

test('validateStoryboardContract rejects banned phrases and missing cover', () => {
  const banned = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/invalid-banned-caption.json'), 'utf8'));
  const noCover = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts/examples/invalid-missing-cover.json'), 'utf8'));
  const bannedErrs = validateStoryboardContract(banned);
  assert.ok(bannedErrs.some((e) => e.includes('shared for fun')));
  assert.ok(bannedErrs.some((e) => e.includes('ai-written lines')));
  assert.ok(bannedErrs.some((e) => e.includes('claude opus 5.5')));

  const noCoverErrs = validateStoryboardContract(noCover);
  assert.ok(noCoverErrs.length > 0);
});

test('resolveStyleProfile resolves preset:realtor-trust and preset:autoglass-bold', () => {
  const re = resolveStyleProfile('preset:realtor-trust');
  assert.equal(re.style_id, 'preset:realtor-trust');
  const ag = resolveStyleProfile('preset:autoglass-bold');
  assert.equal(ag.style_id, 'preset:autoglass-bold');
});
