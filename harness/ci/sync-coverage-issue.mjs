#!/usr/bin/env node
// Keeps ONE open GitHub issue (label coverage-gap) in step with the nightly canary's coverage gaps, so the
// daily builder finds them (gh issue list --label coverage-gap). Opens it when a gap appears, updates the
// body while gaps remain, and closes it when the suite catches every planted fault again.
// Usage (CI, GH_TOKEN set): node harness/ci/sync-coverage-issue.mjs --gaps scorecard/coverage-gaps.json
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { gapsMarkdown } from '../canary/coverage-gaps.mjs';

const argv = process.argv.slice(2);
const opt = (n, d) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : d);
const LABEL = 'coverage-gap';
const TITLE = 'Coverage gaps: planted faults the suite does not catch yet';

const gh = (...args) => {
  const r = spawnSync('gh', args, { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`gh ${args.join(' ')} failed: ${r.stderr || r.stdout}`);
  return r.stdout.trim();
};

const report = JSON.parse(fs.readFileSync(opt('gaps', 'scorecard/coverage-gaps.json'), 'utf8'));
if (!report.suite_tested) {
  console.log('sync-coverage-issue: the scorecard has no suite fault jobs; leaving the issue as it is.');
  process.exit(0);
}
gh('label', 'create', LABEL, '--color', 'FBCA04', '--description', 'Planted faults the builder suite misses (nightly canary)', '--force');
const open = JSON.parse(gh('issue', 'list', '--label', LABEL, '--state', 'open', '--json', 'number', '--limit', '10'));
const run = process.env.GITHUB_RUN_ID ? `\n[Canary run](${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID})\n` : '';
const body = gapsMarkdown(report) + run;
const bodyFile = 'coverage-gaps-issue.md';
fs.writeFileSync(bodyFile, body);

if (report.gaps.length) {
  if (open.length) {
    gh('issue', 'edit', String(open[0].number), '--body-file', bodyFile);
    console.log(`Updated issue #${open[0].number}: ${report.gaps.map((g) => g.requirement_id).join(', ')}`);
  } else {
    console.log(gh('issue', 'create', '--title', TITLE, '--label', LABEL, '--body-file', bodyFile));
  }
} else {
  for (const { number } of open) {
    gh('issue', 'close', String(number), '--comment', `Closed by the nightly canary: the suite now catches every planted fault on its own requirement.${run}`);
    console.log(`Closed issue #${number}`);
  }
  if (!open.length) console.log('No coverage gaps and no open issue.');
}
