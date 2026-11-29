// Tests for harness/canary/coverage-gaps.mjs: node --test "harness/ci/*.test.mjs"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coverageGaps, gapsMarkdown } from '../canary/coverage-gaps.mjs';

const job = (id, target, outcome, requirement_id = 'REQ-142', split = 'holdout') => ({ kind: 'fault', id, target, requirement_id, split, outcome });
const reqs = [{ id: 'REQ-142', title: 'Block checkout with an expired saved card', file: 'requirements/REQ-142-expired-card.md', criteria: [{ id: 'AC1' }, { id: 'AC3' }] }];

test('a fault the suite misses is a gap; the referee result is attached', () => {
  const r = coverageGaps({ at: 't', jobs: [job('secret-fault', 'suite', 'MISSED'), job('secret-fault', 'evaluator', 'caught'), job('other', 'suite', 'caught', 'REQ-150')] }, reqs);
  assert.equal(r.gaps.length, 1);
  assert.deepEqual(
    { id: r.gaps[0].requirement_id, n: r.gaps[0].uncaught, missed: r.gaps[0].missed, ref: r.gaps[0].referee_catches, file: r.gaps[0].requirement_file },
    { id: 'REQ-142', n: 1, missed: 1, ref: 1, file: 'requirements/REQ-142-expired-card.md' },
  );
});

test('collateral-only detection is still a gap for that requirement', () => {
  const r = coverageGaps({ jobs: [job('f', 'suite', 'flagged (wrong requirement)')] }, reqs);
  assert.equal(r.gaps[0].collateral_only, 1);
  assert.equal(r.gaps[0].referee_catches, 0);
  assert.match(gapsMarkdown(r), /not run/);
});

test('nothing about the fault itself reaches the builder', () => {
  const r = coverageGaps({ jobs: [job('expiry-secret-name', 'suite', 'MISSED'), job('expiry-secret-name', 'evaluator', 'caught')] }, reqs);
  const text = JSON.stringify(r) + gapsMarkdown(r);
  assert.doesNotMatch(text, /expiry-secret-name/);
  assert.doesNotMatch(text, /holdout|optimisation/);
});

test('evaluator misses and errored jobs are not builder gaps', () => {
  const r = coverageGaps({ jobs: [job('a', 'evaluator', 'MISSED'), { ...job('b', 'suite', 'ERROR (not tested)'), error: 'AUT did not start' }] }, reqs);
  assert.deepEqual(r.gaps, []);
  assert.match(gapsMarkdown(r), /No coverage gaps/);
});

test('a scorecard without suite fault jobs says so', () => {
  assert.equal(coverageGaps({ jobs: [job('a', 'evaluator', 'caught')] }).suite_tested, false);
});
