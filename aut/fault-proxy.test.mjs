// Tests for aut/fault-proxy.mjs against two fake upstreams (no Docker needed): node --test "aut/*.test.mjs"
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fault-proxy-'));
const faults = path.join(dir, 'faults.mjs');
fs.writeFileSync(
  faults,
  `export default {
    'price-up': { response(res, req) { if (req.path === '/products/1') { res.json.price = 99; return res.json; } } },
    'deny-invoice': { request(req) { if (req.path.startsWith('/invoices/')) return { status: 404, json: { message: 'nope' } }; } },
    'ui-script': { ui: "window.__planted = '$&$'';" },
  };`,
);

const listen = (handler) =>
  new Promise((resolve) => {
    const s = http.createServer(handler).listen(0, () => resolve(s));
  });
const ui = await listen((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end('<html><head><title>t</title></head><body>ok</body></html>');
});
const api = await listen((req, res) => {
  if (req.url === '/status') return res.end('{}');
  res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
  res.end(JSON.stringify(req.url === '/products/1' ? { id: '1', price: 14.15 } : { id: req.url }));
});
// Free ports from the OS (fixed numbers could collide with another test file's servers on a busy runner).
const freePort = () =>
  new Promise((resolve) => {
    const s = http.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
const procs = [];
after(() => {
  for (const p of procs) p.kill();
  ui.close();
  api.close();
});

async function proxy(fault) {
  const UI_PORT = await freePort();
  const API_PORT = await freePort();
  const child = spawn(process.execPath, ['aut/fault-proxy.mjs'], {
    env: { ...process.env, FAULT: fault, FAULTS_MODULE: faults, UI_PORT, API_PORT, UI_UPSTREAM: `http://127.0.0.1:${ui.address().port}`, API_UPSTREAM: `http://127.0.0.1:${api.address().port}` },
    stdio: 'ignore',
  });
  procs.push(child);
  const base = { ui: `http://127.0.0.1:${UI_PORT}`, api: `http://127.0.0.1:${API_PORT}`, pid: child.pid };
  for (let i = 0; i < 100; i++) {
    const r = await fetch(`${base.api}/__aut/health`).catch(() => null);
    if (r?.ok) return base;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`proxy for ${fault || 'healthy'} did not start`);
}

test('healthy: a plain pass-through, and health names the proxy pid', async () => {
  const p = await proxy('');
  assert.deepEqual(await (await fetch(`${p.api}/products/1`)).json(), { id: '1', price: 14.15 });
  assert.match(await (await fetch(p.ui)).text(), /<head><title>t<\/title><\/head>/);
  assert.deepEqual(await (await fetch(`${p.api}/__aut/health`)).json(), { ok: true, pid: p.pid, fault: null });
});

test('a response fault changes the JSON body', async () => {
  const p = await proxy('price-up');
  assert.equal((await (await fetch(`${p.api}/products/1`)).json()).price, 99);
  assert.deepEqual(await (await fetch(`${p.api}/carts/2`)).json(), { id: '/carts/2' });
});

test('a request fault answers instead of the app', async () => {
  const p = await proxy('deny-invoice');
  const r = await fetch(`${p.api}/invoices/abc`);
  assert.equal(r.status, 404);
  assert.deepEqual(await r.json(), { message: 'nope' });
});

test('a ui fault is injected into the page', async () => {
  const p = await proxy('ui-script');
  assert.match(await (await fetch(p.ui)).text(), /<script>window.__planted = '\$&\$'';<\/script><\/head>/);
});

test('impossible: every request fails', async () => {
  const p = await proxy('impossible');
  assert.equal((await fetch(`${p.api}/products/1`)).status, 500);
  assert.equal((await fetch(p.ui)).status, 500);
});
