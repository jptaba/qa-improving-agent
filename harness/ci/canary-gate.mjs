#!/usr/bin/env node
// PR gate: the PR's canary scorecard may not be worse than the base branch's.
// Usage: node harness/ci/canary-gate.mjs --base base.json --head head.json
// Per target (suite, evaluator):
//   - held-out caught rate (tpr_holdout) must not drop
//   - healthy-build TNR must not drop
//   - an impossible build must never pass (impossible_green = 0)
//   - every job must actually have tested its build (no errors)
import fs from 'node:fs';

const argv = process.argv.slice(2);
const opt = (n) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : undefined);
const read = (file, label) => {
  if (!file || !fs.existsSync(file)) {
    console.error(`canary-gate: no ${label} scorecard at ${file ?? '(missing --' + label + ')'}. The canary did not finish; see its log above.`);
    process.exit(1);
  }
  return JSON.parse(fs.readFileSync(file, 'utf8'));
};
const head = read(opt('head'), 'head');
// A base branch without a working canary (e.g. the first PR into a bare scaffold) has nothing to compare
// against. The head still has to pass the absolute checks below.
let base = { targets: {} };
if (opt('base') && fs.existsSync(opt('base'))) base = read(opt('base'), 'base');
else console.warn(`canary-gate: WARNING no base scorecard at ${opt('base')}; comparing nothing, checking the PR's own scorecard only.`);

const pct = (x) => (x == null ? '—' : `${Math.round(x * 100)}%`);
const problems = [];
const notes = [];

// Held-out detection is compared on the planted faults that already exist on the base branch, using the
// base's split. A PR that plants a NEW fault the suite doesn't catch yet has found a coverage gap; that is
// reported for the builder, not counted as a regression. Removing a held-out fault, or moving it out of the
// held-out split, still fails: that would raise the score without catching anything.
const faultJobs = (card, t) => (card.jobs ?? []).filter((j) => j.kind === 'fault' && j.target === t);
function heldOutOnBase(t) {
  const bj = faultJobs(base, t);
  const hj = faultJobs(head, t);
  if (!bj.length || !hj.length) return null; // older scorecards without per-job data: fall back to the totals
  const held = bj.filter((j) => j.split === 'holdout');
  const byId = new Map(hj.map((j) => [j.id, j]));
  const rate = (arr) => (arr.length ? arr.filter((j) => j.outcome === 'caught').length / arr.length : null);
  const headSame = held.map((j) => byId.get(j.id)).filter(Boolean);
  for (const j of held) {
    const h = byId.get(j.id);
    if (!h) problems.push(`${t}: held-out planted fault ${j.id} (${j.requirement_id}) was removed. Held-out faults may not be dropped.`);
    else if (h.split !== 'holdout') problems.push(`${t}: planted fault ${j.id} was moved out of the held-out split.`);
  }
  const added = hj.filter((j) => !bj.some((b) => b.id === j.id));
  for (const j of added) {
    if (j.outcome !== 'caught') notes.push(`${t}: new planted fault ${j.id} (${j.requirement_id}, ${j.split}) is not caught yet (${j.outcome}). Coverage gap for the builder; not counted as a regression.`);
  }
  return { base: rate(held), head: rate(headSame) };
}

console.log('target     metric        base   head');
for (const [t, h] of Object.entries(head.targets ?? {})) {
  const b = base.targets?.[t];
  const same = heldOutOnBase(t);
  const values = {
    tpr_holdout: same ? [same.base, same.head] : [b?.tpr_holdout, h.tpr_holdout],
    tnr: [b?.tnr, h.tnr],
  };
  for (const [m, [bv, hv]] of Object.entries(values)) {
    const label = m === 'tpr_holdout' && same ? 'tpr_holdout*' : m;
    console.log(`${t.padEnd(10)} ${label.padEnd(13)} ${pct(bv).padEnd(6)} ${pct(hv)}`);
    if (bv != null && hv != null && hv < bv) {
      problems.push(`${t}: ${m} dropped from ${pct(bv)} to ${pct(hv)}. Find what this PR changed that makes the ${m === 'tnr' ? 'healthy build fail' : 'held-out faults go undetected'} (scorecard/runs/*/ in the job artifact).`);
    }
  }
  if (h.impossible_green > 0) problems.push(`${t}: an impossible build PASSED (${h.impossible_green}). The checks are not testing the app; do not merge.`);
  if (h.errors?.length) problems.push(`${t}: ${h.errors.length} canary job(s) never tested their build: ${h.errors.join('; ')}`);
}
if (!Object.keys(head.targets ?? {}).length) problems.push('head scorecard has no targets.');
if (Object.keys(head.targets ?? {}).some((t) => faultJobs(base, t).length && faultJobs(head, t).length))
  console.log('* held-out rate over the planted faults that exist on the base branch, using its split');
if (notes.length) console.warn('\ncanary-gate notes:\n  - ' + notes.join('\n  - '));

if (problems.length) {
  console.error('\ncanary-gate FAILED:\n  - ' + problems.join('\n  - '));
  process.exit(1);
}
console.log('\ncanary-gate passed: nothing got worse than the base branch.');
