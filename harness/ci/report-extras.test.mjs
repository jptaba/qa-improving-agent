import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildHealth, readScorecards, readSessions, sessionSummary } from '../reporters/report-extras.mjs';
import { renderTraceReport } from '../reporters/trace-report-html.mjs';
import { summariseTranscript, buildRecord } from '../../scripts/agent-session/record.mjs';

const SECRET_FAULT = 'zz-secret-fault-id';
const card = (at, holdout = 1) => ({
  at, k: 2, wall_seconds: 100,
  targets: {
    suite: { tpr_holdout: holdout, tpr_all: 0.9, any_failure_rate: 1, tnr: 1, pass_k_healthy: true, impossible_green: 0, missed: [SECRET_FAULT], flagged_not_caught: [SECRET_FAULT], errors: [{ id: SECRET_FAULT }] },
    evaluator: { tpr_holdout: 1, tpr_all: 1, any_failure_rate: 1, tnr: 1, pass_k_healthy: true, impossible_green: 0, missed: [], flagged_not_caught: [], errors: [] },
  },
  jobs: [
    { kind: 'fault', id: SECRET_FAULT, split: 'holdout', target: 'suite', requirement_id: 'REQ-101', outcome: 'MISSED', description: 'hides the login error' },
    { kind: 'fault', id: SECRET_FAULT, split: 'holdout', target: 'evaluator', requirement_id: 'REQ-101', outcome: 'caught' },
  ],
});

test('health keeps aggregate numbers and per-requirement gaps, never fault ids, splits or descriptions', () => {
  const h = buildHealth([card('2026-11-30T06:00:00Z', 0.5), card('2026-12-01T06:00:00Z')], [{ id: 'REQ-101', title: 'Sign in', criteria: [] }]);
  assert.equal(h.latest.at, '2026-12-01T06:00:00Z');
  assert.equal(h.latest.targets.suite.tpr_holdout, 1);
  assert.equal(h.latest.targets.suite.errors, 1);
  assert.deepEqual(h.trend.map((p) => p.targets.suite.tpr_holdout), [0.5, 1]);
  assert.deepEqual(h.gaps, [{ requirement_id: 'REQ-101', title: 'Sign in', uncaught: 1, missed: 1, collateral_only: 0, referee_catches: 1, referee_checked: 1 }]);
  const json = JSON.stringify(h);
  for (const leak of [SECRET_FAULT, '"holdout"', 'hides the login', 'split']) assert.ok(!json.includes(leak), leak);
});

test('trend keeps the newest scorecard per day; no scorecards → no section', () => {
  const h = buildHealth([card('2026-12-01T01:00:00Z', 0.5), card('2026-12-01T06:00:00Z', 1)]);
  assert.equal(h.trend.length, 1);
  assert.equal(h.trend[0].targets.suite.tpr_holdout, 1);
  assert.equal(buildHealth([]), null);
});

test('readScorecards finds latest.json files in artifact folders and dedupes them', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cards-'));
  for (const sub of ['a', 'b', 'c']) fs.mkdirSync(path.join(dir, sub));
  fs.writeFileSync(path.join(dir, 'a', 'latest.json'), JSON.stringify(card('2026-11-30T06:00:00Z')));
  fs.writeFileSync(path.join(dir, 'b', 'latest.json'), JSON.stringify(card('2026-11-30T06:00:00Z')));
  fs.writeFileSync(path.join(dir, 'c', 'latest.json'), '{not json');
  assert.equal(readScorecards(dir).length, 1);
  assert.deepEqual(readScorecards(path.join(dir, 'missing')), []);
});

test('session summary: allow-listed fields only; blind-author keeps numbers and outcome only', () => {
  const base = { started_at: '2026-12-01T06:00:00Z', ended_at: '2026-12-01T06:20:00Z', turns: 40, tool_calls: { Bash: 10, 'bad name<script>': 1 }, tokens: { input: 5, output: 7 }, summary: 'wrote tests', requirement_ids: ['REQ-150', 'nope'], blockers: ['x'], secret_extra: 'leak', pr: 'javascript:alert(1)' };
  const s = sessionSummary({ ...base, role: 'builder', outcome: 'pr_opened' });
  assert.equal(s.summary, 'wrote tests');
  assert.deepEqual(s.requirement_ids, ['REQ-150']);
  assert.deepEqual(Object.keys(s.tool_calls), ['Bash']);
  assert.equal(s.pr, null);
  assert.ok(!JSON.stringify(s).includes('leak'));
  const b = sessionSummary({ ...base, role: 'blind-author', outcome: 'pr_opened', summary: 'planted sealed thing' });
  assert.equal(b.summary, null);
  assert.deepEqual(b.requirement_ids, []);
  assert.deepEqual(b.blockers, []);
  assert.equal(b.turns, 40);
  assert.equal(sessionSummary({ ...base, role: 'someone-else' }), null);
  assert.equal(sessionSummary({ ...base, role: 'builder', outcome: 'weird' }).outcome, 'unknown');
});

test('readSessions keeps the last 14 days, newest first', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sessions-'));
  const w = (name, started_at, role = 'explorer') => fs.writeFileSync(path.join(dir, name), JSON.stringify({ role, outcome: 'no_changes', started_at, ended_at: started_at }));
  w('old.json', '2026-11-01T06:00:00Z');
  w('a.json', '2026-11-30T06:00:00Z');
  w('b.json', '2026-12-01T06:00:00Z', 'builder');
  fs.writeFileSync(path.join(dir, 'broken.json'), '{');
  const list = readSessions(dir, { now: Date.parse('2026-12-01T12:00:00Z') });
  assert.deepEqual(list.map((s) => s.role), ['builder', 'explorer']);
});

test('transcript summary counts turns, tools, errors and tokens once per message', () => {
  const L = (o) => JSON.stringify(o);
  const lines = [
    L({ type: 'user', timestamp: '2026-12-01T06:00:00Z', message: { role: 'user', content: 'go' } }),
    L({ type: 'assistant', timestamp: '2026-12-01T06:00:05Z', message: { id: 'm1', model: 'claude-sonnet-5-5', content: [{ type: 'thinking' }], usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 50 } } }),
    L({ type: 'assistant', timestamp: '2026-12-01T06:00:06Z', message: { id: 'm1', model: 'claude-sonnet-5-5', content: [{ type: 'tool_use', id: 't1', name: 'Bash' }], usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 50 } } }),
    L({ type: 'user', timestamp: '2026-12-01T06:00:07Z', message: { content: [{ type: 'tool_result', tool_use_id: 't1', is_error: true, content: 'SECRET OUTPUT' }] } }),
    L({ type: 'assistant', isSidechain: true, timestamp: '2026-12-01T06:00:08Z', message: { id: 'm2', model: 'claude-sonnet-5-5', content: [{ type: 'tool_use', id: 't2', name: 'Read' }], usage: { input_tokens: 1, output_tokens: 1 } } }),
    'not json',
  ];
  const t = summariseTranscript(lines);
  assert.equal(t.started_at, '2026-12-01T06:00:00Z');
  assert.equal(t.model, 'claude-sonnet-5-5');
  assert.equal(t.turns, 1);
  assert.equal(t.subagent_turns, 1);
  assert.deepEqual(t.tool_calls, { Bash: 1, Read: 1 });
  assert.equal(t.tool_errors, 1);
  assert.deepEqual(t.tokens, { input: 11, output: 6, cache_read: 100, cache_write: 50 });
  const rec = buildRecord({ role: 'explorer', outcome: 'pr_opened', summary: 'ok', req: 'REQ-101, bad', blocker: [] }, lines, new Date('2026-12-01T06:10:00Z'));
  assert.ok(!JSON.stringify(rec).includes('SECRET OUTPUT'));
  assert.deepEqual(rec.requirement_ids, ['REQ-101']);
  assert.equal(rec.transcript_found, true);
  assert.equal(buildRecord({ role: 'builder', outcome: 'x' }, null).outcome, 'failed');
  assert.throws(() => buildRecord({ role: 'nobody' }, null));
});

test('the report renders Health and Agents only when given, and escapes the data', () => {
  const run = { started: 0, baseUrl: 'x', tests: [] };
  const plain = renderTraceReport([run]);
  assert.match(plain, /"health":null,"agents":null/);
  const html = renderTraceReport([run], { health: buildHealth([card('2026-12-01T06:00:00Z')]), agents: [sessionSummary({ role: 'builder', outcome: 'pr_opened', started_at: '2026-12-01T06:00:00Z', summary: '</script><b>' })] });
  assert.ok(!html.includes('</script><b>'));
  assert.ok(!html.includes(SECRET_FAULT));
});
