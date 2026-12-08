import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildStories, canaryByRequirement, actorOf, prFromSubject } from '../reporters/story-data.mjs';
import { storiesSummary } from '../reporters/report-extras.mjs';

const pr = (number, ref, title, created, merged, body = '') => ({
  number, title, body, head: { ref }, labels: [{ name: 'agent-authored' }], html_url: `https://github.com/o/r/pull/${number}`,
  created_at: created, merged_at: merged, closed_at: merged,
});
const run = (id, branch, start, end, extra = {}) => ({
  id, name: 'qa', event: 'pull_request', head_branch: branch, conclusion: 'success', run_attempt: 1,
  run_started_at: start, created_at: start, updated_at: end, html_url: `https://github.com/o/r/actions/runs/${id}`, pull_requests: [], ...extra,
});
const card = (at, outcome) => ({
  at, wall_seconds: 600, targets: {},
  jobs: [
    { kind: 'fault', id: 'secret-fault-id-xyz', target: 'suite', requirement_id: 'REQ-1', outcome, split: 'holdout', seconds: 30 },
    { kind: 'fault', id: 'secret-fault-id-xyz', target: 'evaluator', requirement_id: 'REQ-1', outcome: 'caught', split: 'holdout', seconds: 20 },
    { kind: 'healthy', target: 'suite', seconds: 99 },
  ],
});

function fixture() {
  const prs = [
    pr(10, 'build/2026-12-01-REQ-1-limits', 'Tests for REQ-1 limits', '2026-12-01T07:10:00Z', '2026-12-01T07:30:00Z'),
    pr(11, 'sealed/2026-12-01', 'Sealed: fault secret-fault-id-xyz for REQ-1', '2026-12-01T08:30:00Z', '2026-12-01T08:45:00Z', 'checks REQ-1'),
    pr(12, 'session/2026-12-01-builder', 'Agent session: builder', '2026-12-01T07:31:00Z', '2026-12-01T07:35:00Z'),
    pr(13, 'harness/thing', 'Harness change', '2026-12-01T09:00:00Z', '2026-12-01T09:20:00Z'),
    pr(14, 'owner/move', 'Move touching both', '2026-11-30T09:00:00Z', '2026-11-30T10:00:00Z'),
  ];
  const runs = [
    run(1, 'build/2026-12-01-REQ-1-limits', '2026-12-01T07:10:00Z', '2026-12-01T07:20:00Z'),
    run(2, 'sealed/2026-12-01', '2026-12-01T08:30:00Z', '2026-12-01T08:40:00Z'),
    run(3, 'harness/thing', '2026-12-01T09:00:00Z', '2026-12-01T09:12:00Z'),
    run(4, 'owner/move', '2026-11-30T09:00:00Z', '2026-11-30T09:40:00Z'),
    run(5, 'main', '2026-12-02T02:00:00Z', '2026-12-02T02:20:00Z', { event: 'schedule' }),
    run(6, 'main', '2026-12-03T12:00:00Z', '2026-12-03T12:20:00Z', { event: 'workflow_dispatch' }), // the watchdog's stand-in
    run(7, 'feature/x', '2026-12-03T13:00:00Z', '2026-12-03T13:20:00Z', { event: 'workflow_dispatch' }), // not nightly
  ];
  const jobsByRun = new Map([[1, [{ name: 'e2e (1)', conclusion: 'success', started_at: '2026-12-01T07:10:00Z', completed_at: '2026-12-01T07:15:00Z' }, { name: 'e2e (2)', conclusion: 'success', started_at: '2026-12-01T07:10:00Z', completed_at: '2026-12-01T07:18:00Z' }]]]);
  const sessions = [
    { role: 'builder', outcome: 'pr_opened', started_at: '2026-12-01T07:00:00Z', ended_at: '2026-12-01T07:12:00Z', turns: 9, tool_calls: { Bash: 4 }, tool_errors: 0, tokens: { input: 10, output: 90, cache_read: 1000, cache_write: 900 }, requirement_ids: ['REQ-1'], pr: 'https://github.com/o/r/pull/10' },
    { role: 'explorer', outcome: 'no_changes', started_at: '2026-12-01T06:00:00Z', ended_at: '2026-12-01T06:05:00Z', tokens: { input: 1, output: 1, cache_read: 1, cache_write: 1 }, requirement_ids: [] },
  ];
  const links = {
    'REQ-1': { prs: { 14: ['requirement'] }, requirement_commits: [{ at: '2026-11-30T10:00:00Z', subject: 'Move touching both (#14)', pr: 14 }], test_files: [], spec_files: [], escalations: [], inventory: { passing: 2 } },
    'REQ-2': { prs: { 14: ['requirement'] }, requirement_commits: [{ at: '2026-11-30T10:00:00Z', subject: 'Move touching both (#14)', pr: 14 }] },
  };
  return {
    requirements: [{ id: 'REQ-1', title: 'One' }, { id: 'REQ-2', title: 'Two' }],
    prs, runs, jobsByRun, sessions, links, gapIssues: [],
    scorecards: [card('2026-12-01T02:00:00Z', 'MISSED'), card('2026-12-02T02:00:00Z', 'caught')],
    now: Date.parse('2026-12-02T12:00:00Z'), since: '2026-11-01T00:00:00Z', repo: 'o/r',
  };
}

test('helpers: actor from branch, PR number from commit subject', () => {
  assert.equal(actorOf('explore/2026-12-02'), 'explorer');
  assert.equal(actorOf('sealed/x'), 'blind-author');
  assert.equal(actorOf('owner/x'), 'person');
  assert.equal(prFromSubject('Thing (#42)'), 42);
  assert.equal(prFromSubject('Merge pull request #7 from a/b'), 7);
  assert.equal(prFromSubject('direct commit'), null);
});

test('canary per requirement keeps counts and seconds, never fault ids or splits', () => {
  const c = canaryByRequirement(card('x', 'MISSED'));
  assert.deepEqual(c, { 'REQ-1': { suite: { planted: 1, caught: 0, seconds: 30 }, evaluator: { planted: 1, caught: 1, seconds: 20 } } });
});

test('a story links its PRs, CI, sessions and canary nights, and finds the lead time', () => {
  const d = buildStories(fixture());
  const s = d.stories.find((x) => x.id === 'REQ-1');
  assert.deepEqual(s.prs.map((p) => p.number), [14, 10, 11]); // requirement PR, tests PR (names it), sealed PR (body names it)
  assert.ok(!s.prs.some((p) => p.number === 12), 'session-record PRs are bookkeeping, not story steps');
  const tests = s.prs.find((p) => p.number === 10);
  assert.equal(tests.ci.wall_seconds, 600);
  assert.equal(tests.ci.runner_seconds, 300 + 480);
  assert.equal(s.sessions.length, 1);
  assert.equal(s.sessions[0].tokens_new, 1000);
  assert.equal(s.first_caught_at, '2026-12-02T02:00:00Z'); // the first night was MISSED
  assert.equal(s.lead_seconds, (Date.parse('2026-12-02T02:00:00Z') - Date.parse('2026-11-30T10:00:00Z')) / 1000);
  assert.equal(s.caught_now, true);
  // The shared PR #14 is split between the two stories that share it.
  assert.equal(s.prs.find((p) => p.number === 14).shared_with, 1);
  assert.equal(s.totals.ci_wall_seconds_split, 2400 / 2 + 600 + 600);
  // Every step is dated and in order; waits are never negative.
  const at = s.timeline.map((e) => e.at);
  assert.deepEqual(at, [...at].sort());
  assert.ok(s.timeline.every((e) => e.wait_seconds >= 0));
  assert.ok(s.timeline.some((e) => e.kind === 'nightly canary' && e.ok === false));
});

test('work outside stories is still counted: harness, bookkeeping, agents with no story, workflows, nightly runs', () => {
  const d = buildStories(fixture());
  assert.equal(d.groups['harness and other'].prs, 1);
  assert.equal(d.groups.bookkeeping.prs, 1);
  assert.equal(d.groups['agents with no story'].sessions, 1);
  assert.equal(d.workflows.qa.runs, 7);
  assert.equal(d.nightly.length, 2); // scheduled + watchdog on main; a dispatch on another branch is not nightly
});

test('the blind author stays sealed and no fault detail reaches the report', () => {
  const out = JSON.stringify(storiesSummary(buildStories(fixture())));
  assert.ok(!out.includes('secret-fault-id-xyz'), 'fault id leaked');
  assert.ok(!out.includes('Sealed: fault'), 'sealed PR title leaked');
  assert.ok(!out.includes('"holdout"'), 'split leaked');
  assert.ok(out.includes('sealed checks'));
});
