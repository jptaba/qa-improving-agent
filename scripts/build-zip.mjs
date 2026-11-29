#!/usr/bin/env node
// Builds qa-improving-agent.zip: every file tracked at HEAD (the previous zip excluded) plus samples/output/,
// the sample run artifacts that are git-ignored in the repository.
//
//   npm run zip               zip HEAD + the samples/output/ already on disk
//   npm run zip -- --runs     first rebuild samples/output/ (needs Toolshop in Docker: npm run aut:up)
//
// Dependencies, reports/ and other ignored files are not included; run npm install after unzipping.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ZIP = 'qa-improving-agent.zip';
const OUT = 'samples/output';
const root = process.cwd();

if (process.argv.includes('--runs')) await rebuildSamples();

// ── collect entries ────────────────────────────────────────────────────────────────────────────────────
const git = (args, opts = {}) => execFileSync('git', args, { maxBuffer: 1 << 30, ...opts });
const commitTime = new Date(Number(git(['log', '-1', '--format=%ct']).toString().trim()) * 1000);
const entries = [];
for (const rec of git(['ls-tree', '-r', '-z', 'HEAD']).toString().split('\0').filter(Boolean)) {
  const [meta, file] = rec.split('\t');
  const [, type, sha] = meta.split(' ');
  if (type !== 'blob' || file === ZIP) continue;
  entries.push({ name: file, data: git(['cat-file', 'blob', sha]), time: commitTime });
}
const tracked = entries.length;
if (fs.existsSync(OUT)) {
  (function walk(dir) {
    for (const f of fs.readdirSync(dir).sort()) {
      const p = path.join(dir, f);
      const st = fs.statSync(p);
      if (st.isDirectory()) walk(p);
      else entries.push({ name: p.split(path.sep).join('/'), data: fs.readFileSync(p), time: st.mtime });
    }
  })(OUT);
} else {
  console.warn(`${OUT}/ not found: the zip will have no sample run artifacts (use --runs to make them).`);
}

// ── write the zip (deflate, no zip64; fine below 4 GB) ─────────────────────────────────────────────────
function dosTime(d) {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { time, date };
}
const chunks = [];
const central = [];
let offset = 0;
for (const e of entries) {
  const name = Buffer.from(e.name, 'utf8');
  const crc = zlib.crc32(e.data);
  const deflated = zlib.deflateRawSync(e.data, { level: 9 });
  const stored = deflated.length >= e.data.length; // already-compressed files (png, trace zips)
  const body = stored ? e.data : deflated;
  const { time, date } = dosTime(e.time);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0x0800, 6); // UTF-8 names
  local.writeUInt16LE(stored ? 0 : 8, 8);
  local.writeUInt16LE(time, 10);
  local.writeUInt16LE(date, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(body.length, 18);
  local.writeUInt32LE(e.data.length, 22);
  local.writeUInt16LE(name.length, 26);
  chunks.push(local, name, body);
  const cen = Buffer.alloc(46);
  cen.writeUInt32LE(0x02014b50, 0);
  cen.writeUInt16LE(20, 4);
  cen.writeUInt16LE(20, 6);
  cen.writeUInt16LE(0x0800, 8);
  cen.writeUInt16LE(stored ? 0 : 8, 10);
  cen.writeUInt16LE(time, 12);
  cen.writeUInt16LE(date, 14);
  cen.writeUInt32LE(crc, 16);
  cen.writeUInt32LE(body.length, 20);
  cen.writeUInt32LE(e.data.length, 24);
  cen.writeUInt16LE(name.length, 28);
  cen.writeUInt32LE(offset, 42);
  central.push(cen, name);
  offset += local.length + name.length + body.length;
}
const cenSize = central.reduce((n, b) => n + b.length, 0);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(entries.length, 8);
end.writeUInt16LE(entries.length, 10);
end.writeUInt32LE(cenSize, 12);
end.writeUInt32LE(offset, 16);
fs.writeFileSync(ZIP, Buffer.concat([...chunks, ...central, end]));
const head = git(['rev-parse', '--short', 'HEAD']).toString().trim();
console.log(`${ZIP}: ${tracked} tracked files at ${head} + ${entries.length - tracked} sample artifacts, ${(fs.statSync(ZIP).size / 1e6).toFixed(1)} MB`);

// ── sample runs ────────────────────────────────────────────────────────────────────────────────────────
async function rebuildSamples() {
  fs.rmSync(OUT, { recursive: true, force: true });
  const runs = [
    { dir: '1-healthy-run', args: ['--retries=0'], env: {} },
    { dir: '2-caught-bug-run', args: ['--retries=1'], env: { FAULT: 'demo-cart-total', FAULTS_MODULE: 'samples/faults/demo-faults.mjs' } },
  ];
  for (const r of runs) {
    fs.rmSync('reports', { recursive: true, force: true });
    const res = spawnSync('npx', ['playwright', 'test', ...r.args], { env: { ...process.env, ...r.env }, encoding: 'utf8', shell: true, maxBuffer: 1 << 28 });
    const dest = path.join(OUT, r.dir);
    fs.mkdirSync(dest, { recursive: true });
    for (const f of ['html', 'results.json', 'junit.xml', 'trace-report.html', 'trace-report.json']) {
      if (fs.existsSync(path.join('reports', f))) fs.cpSync(path.join('reports', f), path.join(dest, f), { recursive: true });
    }
    fs.writeFileSync(path.join(dest, 'console.txt'), res.stdout + res.stderr);
    console.log(`${r.dir}: playwright exited ${res.status}`);
  }
  // Contract fuzz needs the healthy fault proxy in front of Toolshop.
  const proxy = spawn(process.execPath, ['aut/fault-proxy.mjs'], { stdio: 'ignore' });
  for (let i = 0; i < 30; i++) {
    const ok = await fetch('http://localhost:8091/__aut/health').then((r) => r.ok).catch(() => false);
    if (ok) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  const fuzz = spawnSync(process.execPath, ['scripts/contract-fuzz.mjs'], { encoding: 'utf8', maxBuffer: 1 << 28 });
  proxy.kill();
  fs.mkdirSync(path.join(OUT, '3-contract-fuzz'), { recursive: true });
  fs.writeFileSync(path.join(OUT, '3-contract-fuzz', 'console.txt'), fuzz.stdout + fuzz.stderr);
  console.log(`3-contract-fuzz: exited ${fuzz.status}`);
  sanitize(OUT);
}

// Replace this machine's absolute repo path (also when a terminal wrapped it over two lines) with <repo>.
function sanitize(dir) {
  const parts = root.split(/[\\/]/).map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const sep = String.raw`(?:[\\/]+|\r?\n\s*)`;
  const loose = new RegExp(parts.map((p) => p.split('').join(String.raw`(?:\r?\n\s*)?`)).join(sep), 'gi');
  (function walk(d) {
    for (const f of fs.readdirSync(d)) {
      const p = path.join(d, f);
      if (fs.statSync(p).isDirectory()) { if (f !== 'html') walk(p); continue; }
      if (!/\.(json|xml|txt|html)$/.test(f)) continue;
      const s = fs.readFileSync(p, 'utf8');
      const out = s.replace(loose, '<repo>');
      if (out !== s) fs.writeFileSync(p, out);
    }
  })(dir);
}
