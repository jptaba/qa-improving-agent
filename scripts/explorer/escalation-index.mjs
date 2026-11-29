// One-line-per-escalation index so agents can check for duplicates in a single read.
// Usage: node scripts/explorer/escalation-index.mjs [--open]
import { readdirSync, readFileSync } from 'node:fs';
import { parse } from 'yaml';

const dir = 'escalations';
const onlyOpen = process.argv.includes('--open');
for (const f of readdirSync(dir).filter((n) => n.endsWith('.yml')).sort()) {
  const d = parse(readFileSync(`${dir}/${f}`, 'utf8')) ?? {};
  if (onlyOpen && d.status !== 'open') continue;
  const headline = String(d.summary ?? '').split('\n')[0].trim();
  console.log(`${f}\t${d.requirement_id ?? '-'}\t${d.type ?? '-'}\t${d.status ?? '-'}\t${headline}`);
}
