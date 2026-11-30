#!/usr/bin/env node
// Combines the scorecards of a sharded canary (run-canary.mjs --shard i/n, one per CI runner) into one
// scorecard, scored exactly as if it had run on one machine. Fails if any shard is missing.
//
// Usage: node harness/canary/merge-shards.mjs --out merged.json shard-1.json shard-2.json ...
//        [--history scorecard/history.jsonl]   also append the merged result to the history file
import fs from 'node:fs';
import path from 'node:path';
import { exitCode, historyLine, mergeShards, printScorecard } from './scorecard.mjs';

const argv = process.argv.slice(2);
const takes = new Set(['--out', '--history']);
const opts = {};
const files = [];
for (let i = 0; i < argv.length; i++) {
  if (takes.has(argv[i])) opts[argv[i].slice(2)] = argv[++i];
  else files.push(argv[i]);
}
if (!opts.out) {
  console.error('merge-shards: --out <file> is required');
  process.exit(64);
}

let merged;
try {
  merged = mergeShards(files.map((f) => JSON.parse(fs.readFileSync(f, 'utf8'))));
} catch (e) {
  console.error(`merge-shards: ${e.message} (files: ${files.join(', ') || 'none'})`);
  process.exit(1);
}
fs.mkdirSync(path.dirname(path.resolve(opts.out)), { recursive: true });
fs.writeFileSync(opts.out, JSON.stringify(merged, null, 2));
if (opts.history) fs.appendFileSync(opts.history, historyLine(merged) + '\n');
printScorecard(merged);
console.log(`\nMerged ${files.length} scorecard(s) into ${opts.out} (canary exit code would be ${exitCode(merged)}).`);
