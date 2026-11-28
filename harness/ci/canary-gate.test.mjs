// Tests for canary-gate.mjs: node --test harness/ci/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const GATE = path.resolve('harness/ci/canary-gate.mjs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canary-gate-'));

const job = (id, split, outcome, target = 'suite') => ({ kind: 'fault', id, target, requirement_id: 'REQ-1', split, outcome });
function card(jobs) {
  const targets = {};
  for (const t of [...new Set(jobs.map((j) => j.target))]) {
    const f = jobs.filter((j) => j.target === t);
    const h = f.filter((j) => j.split === 'holdout');
    targets[t] = { tpr_holdout: h.length ? h.filter((j) => j.outcome === 'caught').length / h.length : null, tnr: 1, impossible_green: 0, errors: [] };
  }
  return { targets, jobs };
}
function gate(base, head) {
  const b = path.join(dir, `b-${Math.random()}.json`);
  const h = path.join(dir, `h-${Math.random()}.json`);
  fs.writeFileSync(b, JSON.stringify(base));
  fs.writeFileSync(h, JSON.stringify(head));
  const r = spawnSync(process.execPath, [GATE, '--base', b, '--head', h], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout + r.stderr };
}

const base = card([job('a', 'holdout', 'caught'), job('b', 'holdout', 'caught'), job('c', 'optimisation', 'caught')]);

test('a new held-out fault that is not caught yet is a note, not a failure', () => {
  const r = gate(base, card([...base.jobs, job('new', 'holdout', 'MISSED')]));
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /new planted fault new .* not caught yet/);
});

test('an existing held-out fault that stops being caught still fails', () => {
  const r = gate(base, card([job('a', 'holdout', 'MISSED'), job('b', 'holdout', 'caught'), job('c', 'optimisation', 'caught')]));
  assert.equal(r.code, 1);
  assert.match(r.out, /tpr_holdout dropped from 100% to 50%/);
});

test('removing a held-out fault fails', () => {
  const r = gate(base, card([job('a', 'holdout', 'caught'), job('c', 'optimisation', 'caught')]));
  assert.equal(r.code, 1);
  assert.match(r.out, /held-out planted fault b .* was removed/);
});

test('moving a held-out fault to the optimisation split fails', () => {
  const r = gate(base, card([job('a', 'holdout', 'caught'), job('b', 'optimisation', 'caught'), job('c', 'optimisation', 'caught')]));
  assert.equal(r.code, 1);
  assert.match(r.out, /moved out of the held-out split/);
});

test('without per-job data it falls back to the overall rates', () => {
  const strip = (c) => ({ targets: c.targets });
  const r = gate(strip(base), strip(card([...base.jobs, job('new', 'holdout', 'MISSED')])));
  assert.equal(r.code, 1);
  assert.match(r.out, /tpr_holdout dropped/);
});

test('an impossible build that passes always fails', () => {
  const head = card(base.jobs);
  head.targets.suite.impossible_green = 1;
  assert.equal(gate(base, head).code, 1);
});
