// Sharded canary: splitting the job list over runners and merging the scorecards must score exactly like
// one unsharded run, and a missing shard must never pass silently.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildScorecard, mergeShards, parseShard, shardJobs } from '../canary/scorecard.mjs';

const jobs = [
  { kind: 'healthy', id: 'healthy-1', target: 'suite', code: 0, outcome: 'pass', seconds: 30 },
  { kind: 'healthy', id: 'healthy-2', target: 'suite', code: 1, outcome: 'FALSE ALARM', seconds: 30 },
  { kind: 'healthy', id: 'healthy-1', target: 'evaluator', code: 0, outcome: 'pass', seconds: 30 },
  { kind: 'fault', id: 'f1', target: 'suite', requirement_id: 'REQ-1', split: 'holdout', code: 1, outcome: 'caught', failedRequirements: ['REQ-1'], seconds: 40 },
  { kind: 'fault', id: 'f1', target: 'evaluator', requirement_id: 'REQ-1', split: 'holdout', code: 0, outcome: 'MISSED', failedRequirements: [], seconds: 40 },
  { kind: 'fault', id: 'f2', target: 'suite', requirement_id: 'REQ-2', split: 'optimisation', code: 1, outcome: 'flagged (wrong requirement)', failedRequirements: ['REQ-9'], seconds: 40 },
  { kind: 'fault', id: 'f2', target: 'evaluator', requirement_id: 'REQ-2', split: 'optimisation', code: null, outcome: 'ERROR (not tested)', failedRequirements: [], seconds: 1, error: 'proxy down' },
  { kind: 'impossible', id: 'impossible', target: 'suite', code: 1, outcome: 'failed (correct)', seconds: 20 },
  { kind: 'impossible', id: 'impossible', target: 'evaluator', code: 0, outcome: 'PASSED: INTEGRITY FAILURE', seconds: 20 },
];
const meta = { k: 2, parallel: 1, timeouts: 'fast' };
const shards = (n) => Array.from({ length: n }, (_, i) => buildScorecard(shardJobs(jobs, i + 1, n), { ...meta, shard: { index: i + 1, count: n }, wall_seconds: 100 + i }));
const strip = (c) => ({ ...c, at: undefined, wall_seconds: undefined, shards: undefined, shard: undefined, jobs: [...c.jobs].sort((a, b) => `${a.kind}${a.id}${a.target}`.localeCompare(`${b.kind}${b.id}${b.target}`)) });

test('every job lands in exactly one shard', () => {
  for (const n of [1, 2, 3, 4, 7, 12]) {
    const all = Array.from({ length: n }, (_, i) => shardJobs(jobs, i + 1, n)).flat();
    assert.equal(all.length, jobs.length);
    assert.deepEqual(new Set(all), new Set(jobs));
  }
});

test('merged shards score exactly like one run', () => {
  const whole = buildScorecard(jobs, meta);
  for (const n of [2, 3, 4]) {
    const merged = mergeShards(shards(n).reverse());
    assert.deepEqual(strip(merged), strip(whole), `n=${n}`);
    assert.equal(merged.shards, n);
    assert.equal(merged.wall_seconds, 100 + n - 1, 'wall time is the slowest shard');
  }
  assert.equal(whole.targets.suite.tpr_holdout, 1);
  assert.equal(whole.targets.evaluator.tpr_holdout, 0);
  assert.equal(whole.targets.suite.tnr, 0.5);
  assert.equal(whole.targets.evaluator.impossible_green, 1);
  assert.equal(whole.targets.evaluator.errors.length, 1);
});

test('rates survive a round trip through saved jobs (outcome only, no exit code)', () => {
  const noCode = jobs.map(({ code, ...j }) => j);
  assert.deepEqual(strip(buildScorecard(noCode, meta)).targets, strip(buildScorecard(jobs, meta)).targets);
});

test('a missing shard fails the merge', () => {
  const s = shards(4);
  assert.throws(() => mergeShards([s[0], s[1], s[3]]), /missing shard\(s\) 3\/4/);
  assert.throws(() => mergeShards([]), /no scorecards/);
  const odd = shards(3);
  assert.throws(() => mergeShards([s[0], s[1], s[2], odd[0]]), /disagree/);
});

test('an unsharded scorecard (old runner) is complete on its own', () => {
  const whole = buildScorecard(jobs, { ...meta, wall_seconds: 900 });
  const merged = mergeShards([whole, whole, whole, whole]);
  assert.deepEqual(merged.targets, whole.targets);
  assert.equal(merged.jobs.length, jobs.length);
});

test('--shard parsing', () => {
  assert.deepEqual(parseShard('2/4'), { index: 2, count: 4 });
  for (const bad of ['0/4', '5/4', '2', 'a/b', '', undefined]) assert.throws(() => parseShard(bad));
});
