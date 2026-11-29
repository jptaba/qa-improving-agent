#!/usr/bin/env node
// Starts the app under test: Toolshop (Practice Software Testing) in Docker, with a freshly seeded database.
//
//   node aut/start.mjs            stack up + seed, then exit (the canary starts its own fault proxies)
//   node aut/start.mjs --serve    stack up + seed, then run the fault proxy (healthy) in the foreground
//   node aut/start.mjs --down     stop and remove the stack
//   --no-seed                     skip the reseed when the stack is already up (faster local reruns)
//
// The browser talks to the proxy: UI http://localhost:4200, API http://localhost:8091 (aut/fault-proxy.mjs).
// Needs Docker with the compose plugin. First run pulls ~1.5 GB of images.
import { spawnSync } from 'node:child_process';

const argv = process.argv.slice(2);
const COMPOSE = ['compose', '-p', 'toolshop', '-f', 'aut/toolshop/docker-compose.yml'];
const UI = 'http://127.0.0.1:4201';
const API = 'http://127.0.0.1:8092';

function docker(args, { quiet = false, allowFail = false } = {}) {
  const r = spawnSync('docker', [...COMPOSE, ...args], { stdio: quiet ? 'pipe' : 'inherit', encoding: 'utf8' });
  if (r.error) throw new Error(`docker is not available: ${r.error.message}`);
  if (r.status !== 0 && !allowFail) throw new Error(`docker ${args.join(' ')} failed (exit ${r.status})${quiet ? `: ${r.stderr}` : ''}`);
  return r;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(what, fn, timeoutMs) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await fn().catch(() => false)) return;
    await sleep(2000);
  }
  throw new Error(`${what} not ready after ${timeoutMs / 1000}s`);
}
const answers = (url, ok = (s) => s < 500) => fetch(url, { signal: AbortSignal.timeout(10_000) }).then((r) => ok(r.status));

if (argv.includes('--down')) {
  docker(['down', '-v']);
  process.exit(0);
}

const t0 = Date.now();
docker(['up', '-d']);
await waitFor('database', async () => docker(['exec', '-T', 'mariadb', 'mysqladmin', 'ping', '-h', 'localhost', '-uroot', '-proot', '--silent'], { quiet: true, allowFail: true }).status === 0, 180_000);
if (!argv.includes('--no-seed')) {
  // Same database every run: fixed products, prices and the three seeded customers.
  let seeded = false;
  for (let i = 0; i < 5 && !seeded; i++) {
    seeded = docker(['exec', '-T', 'laravel-api', 'php', 'artisan', 'migrate:fresh', '--seed', '--force'], { quiet: true, allowFail: true }).status === 0;
    if (!seeded) await sleep(5000);
  }
  if (!seeded) throw new Error('seeding the database failed 5 times; see `docker compose -p toolshop logs laravel-api`');
  // Re-seeding a running stack gives products new ids; clear Laravel's cache so no stale product list survives.
  docker(['exec', '-T', 'laravel-api', 'php', 'artisan', 'cache:clear'], { quiet: true, allowFail: true });
}
await waitFor('API', () => answers(`${API}/status`, (s) => s === 200), 180_000);
// The UI is an Angular dev server; its first page compiles on demand and can take a while on a cold start.
await waitFor('UI', () => answers(UI, (s) => s === 200), 600_000);
console.log(`Toolshop is up (${Math.round((Date.now() - t0) / 1000)}s): UI ${UI}, API ${API}.`);

if (argv.includes('--serve')) await import('./fault-proxy.mjs');
