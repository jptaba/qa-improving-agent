// The canary may only be skipped for PRs that can't change the score. Deny by default.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canaryScope } from './canary-scope.mjs';

test('docs, samples and hand-offs only → skip', () => {
  assert.equal(canaryScope(['README.md', 'docs/roadmap.md', 'samples/README.md', 'escalations/x.yml', 'proposals/p.mjs', 'memory/playbook.md', 'scorecard/README.md', 'reports/latest/trace-report.html', 'agent-sessions/2026-12-01-explorer.json', 'qa-improving-agent.zip']).run, false);
});

test('anything that tests, checks, plants or runs → run', () => {
  for (const f of [
    'tests/checkout.spec.ts', 'skills/fixtures.ts', 'specs/x.md', 'requirements/REQ-110.md', 'requirements/openapi/products.yaml',
    'sealed-acceptance/evaluator/checks.mjs', 'aut/fault-proxy.mjs', 'harness/canary/run-canary.mjs', 'harness/ci/canary-scope.mjs',
    '.github/workflows/qa.yml', '.claude/agents/qa-generator.md', 'playwright.config.ts', 'package.json', 'package-lock.json',
    'inventory/tests.json', 'scripts/contract-fuzz.mjs', 'new-top-level-thing/x.js', 'docs.md', 'tests/README.md', 'reports/trace-report.html',
  ]) assert.equal(canaryScope(['docs/a.md', f]).run, true, f);
});

test('no changed files → run (cannot tell, so check)', () => {
  assert.equal(canaryScope([]).run, true);
  assert.equal(canaryScope(['', '  ']).run, true);
});

test('Windows separators are normalised', () => {
  assert.equal(canaryScope(['docs\\roadmap.md']).run, false);
});
