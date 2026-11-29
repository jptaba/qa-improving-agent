#!/usr/bin/env node
// Fault proxy: sits in front of Toolshop on the ports the browser uses, and can plant ONE bug at a time.
//
//   browser ──► :4200 (UI)  ──► Toolshop Angular  :4201
//           └─► :8091 (API) ──► Toolshop Laravel  :8092
//
// The Toolshop UI is built to call its API at http://localhost:8091, so the proxy owns that port and the
// app's real API moves to 8092 (aut/toolshop/docker-compose.yml). With FAULT empty the proxy is a plain
// pass-through, so the healthy app is Toolshop exactly as shipped.
//
// FAULT=<id> plants a bug. Fault definitions live with the sealed evaluator (FAULTS_MODULE, default
// sealed-acceptance/seeded-faults/faults.mjs), so the builder never sees what the bugs are. A module
// default-exports { [id]: fault }, where a fault may have:
//   request(req)        → undefined to pass on, or { status, json } to answer instead of Toolshop.
//                          req = { method, path, query: URLSearchParams, headers, json }
//   response(res, req)  → undefined to keep the body, or a replacement JSON body (res.status may be changed).
//                          res = { status, json }; only JSON API responses go through it.
//   ui                  → JavaScript source injected into the UI's index.html; runs in the page.
// FAULT=impossible is built in: every request answers HTTP 500, so no check may pass.
//
// GET :8091/__aut/health → { ok, pid, fault }: 200 when both upstreams answer, else 503.
// Usage: node aut/fault-proxy.mjs   (env: FAULT, FAULTS_MODULE, UI_PORT, API_PORT, UI_UPSTREAM, API_UPSTREAM)
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const FAULT = process.env.FAULT || '';
const UI_PORT = Number(process.env.UI_PORT || 4200);
const API_PORT = Number(process.env.API_PORT || 8091);
const UI_UPSTREAM = new URL(process.env.UI_UPSTREAM || 'http://127.0.0.1:4201');
const API_UPSTREAM = new URL(process.env.API_UPSTREAM || 'http://127.0.0.1:8092');
const FAULTS_MODULE = path.resolve(process.env.FAULTS_MODULE || 'sealed-acceptance/seeded-faults/faults.mjs');

let fault = {};
if (FAULT === 'impossible') fault = { request: () => ({ status: 500, json: { message: 'impossible build' } }), ui: 'document.documentElement.innerHTML = "<h1>500</h1>";' };
else if (FAULT) {
  if (!fs.existsSync(FAULTS_MODULE)) throw new Error(`FAULT=${FAULT} but no fault module at ${FAULTS_MODULE}`);
  const all = (await import(pathToFileURL(FAULTS_MODULE).href)).default;
  if (!all[FAULT]) throw new Error(`FAULT=${FAULT} is not defined in ${FAULTS_MODULE}`);
  fault = all[FAULT];
}

const readBody = (stream) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    stream.on('data', (c) => chunks.push(c));
    stream.on('end', () => resolve(Buffer.concat(chunks)));
    stream.on('error', reject);
  });
const parseJson = (buf) => {
  try {
    return buf.length ? JSON.parse(buf.toString('utf8')) : undefined;
  } catch {
    return undefined;
  }
};
const hopByHop = new Set(['connection', 'keep-alive', 'transfer-encoding', 'content-length', 'content-encoding', 'upgrade']);
const copyHeaders = (h) => Object.fromEntries(Object.entries(h).filter(([k]) => !hopByHop.has(k.toLowerCase())));

function forward(upstream, req, body) {
  return new Promise((resolve, reject) => {
    const headers = { ...req.headers, host: upstream.host, 'accept-encoding': 'identity' };
    delete headers['content-length'];
    if (body.length) headers['content-length'] = String(body.length);
    const up = http.request({ host: upstream.hostname, port: upstream.port, method: req.method, path: req.url, headers }, async (res) => {
      resolve({ status: res.statusCode, headers: res.headers, body: await readBody(res) });
    });
    up.on('error', reject);
    up.end(body);
  });
}

function send(res, status, headers, body) {
  res.writeHead(status, { ...copyHeaders(headers), 'content-length': Buffer.byteLength(body) });
  res.end(body);
}
const cors = (req) => ({
  'access-control-allow-origin': req.headers.origin || '*',
  'access-control-allow-credentials': 'true',
  'content-type': 'application/json',
});

async function healthy() {
  const ok = async (u) => {
    try {
      return (await fetch(u, { signal: AbortSignal.timeout(5000) })).status < 500;
    } catch {
      return false;
    }
  };
  const [ui, api] = await Promise.all([ok(UI_UPSTREAM.href), ok(new URL('/status', API_UPSTREAM).href)]);
  return ui && api;
}

const api = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/__aut/health') {
      const ok = await healthy();
      return send(res, ok ? 200 : 503, { 'content-type': 'application/json' }, JSON.stringify({ ok, pid: process.pid, fault: FAULT || null }));
    }
    const body = await readBody(req);
    const info = { method: req.method, path: url.pathname, query: url.searchParams, headers: req.headers, json: parseJson(body) };
    if (req.method !== 'OPTIONS') {
      const short = fault.request?.(info);
      if (short) return send(res, short.status ?? 200, cors(req), JSON.stringify(short.json ?? {}));
    }
    const up = await forward(API_UPSTREAM, req, body);
    if (fault.response && /json/.test(up.headers['content-type'] ?? '')) {
      const r = { status: up.status, json: parseJson(up.body) };
      const replaced = r.json === undefined ? undefined : fault.response(r, info);
      if (replaced !== undefined || r.status !== up.status) return send(res, r.status, up.headers, JSON.stringify(replaced ?? r.json));
    }
    send(res, up.status, up.headers, up.body);
  } catch (e) {
    send(res, 502, { 'content-type': 'text/plain' }, `fault-proxy: ${e.message}`);
  }
});

const ui = http.createServer(async (req, res) => {
  try {
    if (FAULT === 'impossible') return send(res, 500, { 'content-type': 'text/html' }, '<h1>500</h1>');
    const body = await readBody(req);
    const up = await forward(UI_UPSTREAM, req, body);
    if (fault.ui && /text\/html/.test(up.headers['content-type'] ?? '')) {
      const html = up.body.toString('utf8').replace('</head>', () => `<script>${fault.ui}</script></head>`); // function form: `$&`, `$'` in the script stay literal
      return send(res, up.status, up.headers, html);
    }
    send(res, up.status, up.headers, up.body);
  } catch (e) {
    send(res, 502, { 'content-type': 'text/plain' }, `fault-proxy: ${e.message}`);
  }
});
// The Angular dev server keeps a websocket open (Vite client). Pass upgrades straight through.
ui.on('upgrade', (req, socket, head) => {
  const up = net.connect(Number(UI_UPSTREAM.port), UI_UPSTREAM.hostname, () => {
    up.write(`${req.method} ${req.url} HTTP/1.1\r\n` + Object.entries(req.headers).map(([k, v]) => `${k}: ${v}`).join('\r\n') + '\r\n\r\n');
    up.write(head);
    socket.pipe(up).pipe(socket);
  });
  up.on('error', () => socket.destroy());
  socket.on('error', () => up.destroy());
});

api.listen(API_PORT, () => ui.listen(UI_PORT, () => console.log(`fault-proxy pid ${process.pid}: UI :${UI_PORT} → ${UI_UPSTREAM.host}, API :${API_PORT} → ${API_UPSTREAM.host}, fault: ${FAULT || 'none'}`)));
