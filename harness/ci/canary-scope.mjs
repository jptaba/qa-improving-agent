#!/usr/bin/env node
// Does this PR need the canary? Only when it changes something that could change what the checks catch.
//
// Deny by default: the canary is skipped only when EVERY changed file is on the safe list below (prose,
// samples, hand-offs, generated output). Anything else, including files that don't exist yet, runs it.
// CI runs the BASE branch's copy of this file, so a PR can't widen its own skip list.
//
// Usage: node harness/ci/canary-scope.mjs changed-files.txt   → prints "true" (run) or "false" (skip)
// Self-contained on purpose (node:fs only): CI runs it from a temp path, outside the repo.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

// Folders whose contents no check, test, fault or runner reads.
const SAFE_DIRS = ['docs/', 'samples/', 'escalations/', 'proposals/', 'memory/', 'evidence/', 'scorecard/', 'reports/latest/', 'agent-sessions/'];
// Single files at the repo root.
const SAFE_FILES = new Set(['README.md', 'AGENTS.md', 'LICENSE', '.gitignore', 'qa-improving-agent.zip']);

export const isSafe = (file) => SAFE_FILES.has(file) || SAFE_DIRS.some((d) => file.startsWith(d));

/** → { run: boolean, reason: string } */
export function canaryScope(files) {
  const changed = files.map((f) => f.trim().replace(/\\/g, '/')).filter(Boolean);
  if (!changed.length) return { run: true, reason: 'no changed files found; running to be safe' };
  const risky = changed.filter((f) => !isSafe(f));
  if (risky.length) return { run: true, reason: `${risky.length} changed file(s) can affect the score, e.g. ${risky.slice(0, 3).join(', ')}` };
  return { run: false, reason: `all ${changed.length} changed file(s) are docs, samples or hand-offs` };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2];
  const files = file && fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n') : [];
  const { run, reason } = canaryScope(files);
  console.error(`canary-scope: ${run ? 'run' : 'skip'}: ${reason}`);
  console.log(String(run));
}
