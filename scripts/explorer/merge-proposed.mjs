// Merge memory/app-model.proposed.json into memory/app-model.json.
// Entries marked "new": true are added (flag removed); entries with "fixed" keep that note.
// Usage: node scripts/explorer/merge-proposed.mjs [--write]   (dry run prints the diff summary)
import { readFileSync, writeFileSync } from 'node:fs';

const model = JSON.parse(readFileSync('memory/app-model.json', 'utf8'));
const proposed = JSON.parse(readFileSync('memory/app-model.proposed.json', 'utf8'));
const clean = ({ new: _n, ...rest }) => rest;
const key = (k, e) => (k === 'routes' ? e.path : k === 'api' ? `${e.method} ${e.path}` : JSON.stringify([e.from, e.action, e.to ?? e.what]));
const added = [];
for (const k of ['routes', 'api', 'roles', 'stateGraph', 'missing', 'checkedOk']) {
  const src = proposed[k] ?? [];
  const dst = (model[k] ??= []);
  const keyOf = (e) => (typeof e === 'string' ? e : key(k, e));
  for (const e of src) {
    const i = dst.findIndex((x) => keyOf(x) === keyOf(e));
    const val = typeof e === 'string' ? e : clean(e);
    if (i >= 0) { dst[i] = typeof e === 'string' ? e : { ...dst[i], ...val }; continue; }
    dst.push(val);
    added.push(`${k}: ${keyOf(e)}`);
  }
}
console.log(added.length ? `Would add:\n- ${added.join('\n- ')}` : 'Nothing new to add.');
if (process.argv.includes('--write')) {
  writeFileSync('memory/app-model.json', JSON.stringify(model, null, 2) + '\n');
  console.log('Wrote memory/app-model.json (review the diff; proposed file left untouched).');
}
