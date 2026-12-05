import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  clock,
  ago,
  plural,
  snapTime,
  pctOf,
  mergeRanges,
  moveTimeAfterTrims,
  isMarkDone,
  isMarkLocked,
  formatVersionLabel,
  sanitizeDownloadName,
  chooseRulerStep,
  computeTrimBarSummary,
} from '../pipeline/review/helpers.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REVIEW_DIR = join(__dirname, '..', 'pipeline', 'review');

test('review modules contain zero Node-only imports', () => {
  const jsFiles = readdirSync(REVIEW_DIR).filter((f) => f.endsWith('.js'));
  assert.ok(jsFiles.includes('review.js'));
  assert.ok(jsFiles.includes('helpers.js'));
  for (const f of jsFiles) {
    const src = readFileSync(join(REVIEW_DIR, f), 'utf8');
    assert.doesNotMatch(src, /from\s+['"]node:/, `${f} must not import node:*`);
  }
});

test('review helpers: clock, ago, plural, snapTime, pctOf', () => {
  assert.equal(clock(0), '0:00.0');
  assert.equal(clock(65.24), '1:05.2');
  assert.equal(plural(1, 'note'), '1 note');
  assert.equal(plural(3, 'note'), '3 notes');
  assert.equal(snapTime(1.01, 10, 30), 1);
  assert.equal(snapTime(-2, 10, 30), 0);
  assert.equal(snapTime(15, 10, 30), 10);
  assert.equal(pctOf(2.5, 10), '25%');

  const now = Date.parse('2026-12-05T12:00:00Z');
  assert.equal(ago('2026-12-05T11:59:30Z', now), 'now');
  assert.equal(ago('2026-12-05T11:45:00Z', now), '15m');
  assert.equal(ago('2026-12-05T09:00:00Z', now), '3h');
  assert.equal(ago('2026-12-03T12:00:00Z', now), '2d');
});

test('review helpers: mergeRanges and moveTimeAfterTrims', () => {
  assert.deepEqual(mergeRanges([[4, 6], [1, 3], [2.9995, 4.1]]), [[1, 6]]);
  const trims = [[1, 2], [5, 7]];
  assert.equal(moveTimeAfterTrims(0.5, trims), 0.5);
  assert.equal(moveTimeAfterTrims(1.5, trims), 1);
  assert.equal(moveTimeAfterTrims(3.5, trims), 2.5);
  assert.equal(moveTimeAfterTrims(6.2, trims), 4);
  assert.equal(moveTimeAfterTrims(9, trims), 6);
});

test('review helpers: isMarkDone and isMarkLocked', () => {
  const mDone = { id: 'm1', status: 'done', created: '2026-12-05T10:00:00Z' };
  assert.equal(isMarkDone(mDone, null), true);

  const mOpen = { id: 'm2', status: 'open', created: '2026-12-05T10:00:00Z' };
  const jobDone = { state: 'done', marks: ['m2'], finished: Date.parse('2026-12-05T10:05:00Z') };
  assert.equal(isMarkDone(mOpen, jobDone), true);
  assert.equal(isMarkLocked(mOpen, jobDone, new Set()), false);

  const mReopened = { id: 'm2', status: 'open', created: '2026-12-05T10:00:00Z', updated: '2026-12-05T10:10:00Z' };
  assert.equal(isMarkDone(mReopened, jobDone), false);
  assert.equal(isMarkLocked(mReopened, { state: 'editing' }, new Set()), true);
  assert.equal(isMarkLocked(mReopened, null, new Set(['m2'])), true);
});

test('review helpers: formatVersionLabel, sanitizeDownloadName, chooseRulerStep, computeTrimBarSummary', () => {
  assert.equal(formatVersionLabel('cut.mp4'), 'Latest version');
  assert.equal(formatVersionLabel('cut-v3.mp4'), 'Earlier: version 3');
  assert.equal(sanitizeDownloadName('My: Video / Test?', 'proj'), 'My Video  Test.mp4');
  assert.equal(sanitizeDownloadName('///', 'fallback'), 'fallback.mp4');
  assert.equal(chooseRulerStep(500), 0.1);
  assert.equal(chooseRulerStep(5), 10);
  assert.equal(chooseRulerStep(0.5), 60);

  const summary = computeTrimBarSummary([
    { a: 1, b: 2.5, state: 'running' },
    { a: 4, b: 5, state: 'queued' },
    { a: 6, b: 7, state: 'done' },
    { a: 8, b: 9, state: 'failed' },
  ]);
  assert.equal(summary.openCount, 2);
  assert.equal(summary.total, 2.5);
  assert.equal(summary.running, 1);
  assert.equal(summary.waiting, 1);
  assert.equal(summary.text, '✂ 2.50 s · cutting 1 · 1 waiting');
});
