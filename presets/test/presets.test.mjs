import test from 'node:test';
import assert from 'node:assert/strict';
import { lintPresets, lintNoHardcodedTokens } from '../lint-style.mjs';
import { buildStyleFromBrandKit, buildStoryboardLike } from '../teach-style.mjs';

test('all 6 style presets pass schema, contrast >= 4.5:1, and safe_zones', () => {
  const { files, errors } = lintPresets();
  assert.deepEqual(errors, []);
  assert.ok(files.length >= 6);
  for (const expected of [
    'clean-modern.json',
    'minimal-light.json',
    'realtor-trust.json',
    'aisa-tech.json',
    'autoglass-bold.json',
    'comic-pop.json',
  ]) {
    assert.ok(files.includes(expected), `Missing preset ${expected}`);
  }
});

test('no hard-coded hex colors or font-family literals in engine/bin, presets, runner', () => {
  const errs = lintNoHardcodedTokens();
  assert.deepEqual(errs, []);
});

test('teach-style builds a valid style profile from a brand kit', () => {
  const kit = {
    business_name: 'Saskatoon Homes',
    business_slug: 'saskatoon-homes',
    colors: {
      accent: '#EAB308',
      accent2: '#2563EB',
      accent3: '#FFFFFF',
      ink: '#0A192F',
      paper: '#112240',
    },
    fonts: {
      display: 'Montserrat',
      text: 'Inter',
    },
  };
  const profile = buildStyleFromBrandKit(kit, 'realtor-trust');
  assert.equal(profile.style_id, 'brand:saskatoon-homes:v1');
  assert.equal(profile.safe_zones.cover_center_4x5, true);
});

test('make me a video like that builds a valid storyboard using preset:autoglass-bold', () => {
  const sb = buildStoryboardLike({
    styleId: 'preset:autoglass-bold',
    topic: 'Chip vs Crack: When To Repair Your Windshield',
    businessId: 'biz_wh_01',
  });
  assert.equal(sb.style_id, 'preset:autoglass-bold');
  assert.equal(sb.cover.safe_zone, 'center_4x5_in_9x16');
  assert.ok(sb.hash.startsWith('sha256:'));
});
