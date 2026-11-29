#!/usr/bin/env node
// Coverage gaps for the builder: requirements where a planted fault got past the builder's suite.
//
// Reads a canary scorecard and lists, per requirement, how many planted faults the suite did not catch on
// that requirement's own tests. It deliberately leaves out the fault ids, which split a fault is in and
// what each fault does: the builder must close a gap from the requirement text, not by learning the bug.
//
// Usage: node harness/canary/coverage-gaps.mjs [--scorecard scorecard/latest.json]
//                                              [--out scorecard/coverage-gaps.json] [--md gaps.md]
// Exit code is always 0; a gap is work for the builder, not a failure.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRequirements } from '../lib/requirements.mjs';

export function coverageGaps(card, requirements = []) {
  const reqs = new Map(requirements.map((r) => [r.id, r]));
  const faults = (card.jobs ?? []).filter((j) => j.kind === 'fault');
  const byReq = new Map();
  for (const j of faults.filter((x) => x.target === 'suite' && x.outcome !== 'caught' && !x.error)) {
    const g = byReq.get(j.requirement_id) ?? { requirement_id: j.requirement_id, uncaught: 0, missed: 0, collateral_only: 0, referee_catches: 0, referee_checked: 0 };
    g.uncaught++;
    if (j.outcome === 'MISSED') g.missed++;
    else g.collateral_only++;
    // The blind evaluator checks the same build from the requirement text alone. If it catches the fault,
    // the requirement as written is enough to write a test that catches it too.
    const ref = faults.find((e) => e.target === 'evaluator' && e.id === j.id && !e.error);
    if (ref) g.referee_checked++;
    if (ref?.outcome === 'caught') g.referee_catches++;
    byReq.set(j.requirement_id, g);
  }
  const gaps = [...byReq.values()]
    .map((g) => {
      const r = reqs.get(g.requirement_id);
      return { ...g, title: r?.title ?? null, requirement_file: r?.file ?? null, criteria: r?.criteria.map((c) => c.id) ?? [] };
    })
    .sort((a, b) => a.requirement_id.localeCompare(b.requirement_id));
  return { scorecard_at: card.at ?? null, suite_tested: faults.some((j) => j.target === 'suite'), gaps };
}

export function gapsMarkdown(report) {
  if (!report.gaps.length) return `No coverage gaps: the suite caught every planted fault on its own requirement (canary ${report.scorecard_at}).\n`;
  const rows = report.gaps.map(
    (g) =>
      `| ${g.requirement_id} | ${g.title ?? '?'} | ${g.uncaught} | ${g.missed} | ${g.collateral_only} | ${!g.referee_checked ? 'not run' : g.referee_catches ? `yes, ${g.referee_catches} of ${g.referee_checked}` : 'no'} | \`${g.requirement_file ?? '?'}\` |`,
  );
  return [
    `The nightly canary planted faults that the builder suite did not catch on the requirement they break (canary ${report.scorecard_at}).`,
    '',
    '| Requirement | Title | Not caught | Nothing failed | Only other tests failed | Blind evaluator catches it | File |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
    '**For the builder:** for each requirement above, read the requirement and the tests tagged with it, and add',
    'tests for whatever the acceptance criteria say that the tests do not check yet (every AC, boundary values,',
    'both sides of each rule). Work from the requirement text only: do not try to find out what the planted fault',
    'is. If the blind evaluator catches it, the requirement as written is enough to catch it.',
    '',
    'This issue is updated by the nightly canary and closes itself once the suite catches every planted fault.',
    '',
  ].join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const opt = (n, d) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : d);
  const file = opt('scorecard', 'scorecard/latest.json');
  if (!fs.existsSync(file)) {
    console.error(`coverage-gaps: no scorecard at ${file}. Run npm run canary first.`);
    process.exit(1);
  }
  const card = JSON.parse(fs.readFileSync(file, 'utf8'));
  const report = { at: new Date().toISOString(), ...coverageGaps(card, loadRequirements()) };
  const out = opt('out', 'scorecard/coverage-gaps.json');
  fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
  if (opt('md')) fs.writeFileSync(opt('md'), gapsMarkdown(report));
  if (!report.suite_tested) console.warn('coverage-gaps: this scorecard has no suite fault jobs; nothing to report.');
  console.log(gapsMarkdown(report));
  console.log(`Written to ${out}`);
}
