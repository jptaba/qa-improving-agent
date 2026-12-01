#!/usr/bin/env node
// A tiny OpenTelemetry receiver that keeps an agent's Claude Code telemetry INSIDE its own sandbox.
//
// Claude Code exports events (tool results, API requests, permission decisions) when the cloud environment
// sets CLAUDE_CODE_ENABLE_TELEMETRY=1, OTEL_LOGS_EXPORTER=otlp, OTEL_EXPORTER_OTLP_PROTOCOL=http/json and
// OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318. This script listens there and appends one JSON line
// per event to a file outside the repo. scripts/agent-session/record.mjs summarises that file at the end
// of the run (numbers and tool names only) into the session record.
//
//   node scripts/agent-session/otel-sink.mjs            run in the background as the agent's first command
//   --port 4318  --out <file>                           defaults: OTEL_SINK_PORT / OTEL_SINK_FILE, else
//                                                       4318 and <tmpdir>/claude-otel/events.jsonl
// Accepts OTLP/HTTP JSON (optionally gzip) on /v1/logs, /v1/metrics and /v1/traces; only log records are kept.
// If the port is taken (a sink is already running) it exits quietly.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

export const DEFAULT_FILE = path.join(os.tmpdir(), 'claude-otel', 'events.jsonl');

/** OTLP AnyValue → plain JS value. */
export function anyValue(v) {
  if (!v || typeof v !== 'object') return null;
  if ('stringValue' in v) return v.stringValue;
  if ('intValue' in v) return Number(v.intValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('boolValue' in v) return !!v.boolValue;
  if ('arrayValue' in v) return (v.arrayValue.values ?? []).map(anyValue);
  if ('kvlistValue' in v) return attrs(v.kvlistValue.values);
  return null;
}
const attrs = (list) => Object.fromEntries((list ?? []).map((a) => [a.key, anyValue(a.value)]));

/** An OTLP logs request (JSON) → flat events { name, time, attributes }. */
export function flattenLogs(body) {
  const out = [];
  for (const rl of body?.resourceLogs ?? []) {
    for (const sl of rl.scopeLogs ?? []) {
      for (const r of sl.logRecords ?? []) {
        const a = attrs(r.attributes);
        const raw = a['event.name'] ?? anyValue(r.body) ?? '';
        const name = String(raw).replace(/^claude_code\./, '');
        const ns = Number(r.timeUnixNano ?? r.observedTimeUnixNano ?? 0);
        const time = a['event.timestamp'] ?? (ns ? new Date(ns / 1e6).toISOString() : null);
        out.push({ name, time, attributes: a });
      }
    }
  }
  return out;
}

export function startSink({ port = 4318, file = DEFAULT_FILE, host = '127.0.0.1' } = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        let buf = Buffer.concat(chunks);
        if (/gzip/i.test(req.headers['content-encoding'] ?? '')) buf = zlib.gunzipSync(buf);
        if (req.method === 'POST' && req.url?.startsWith('/v1/logs') && /json/i.test(req.headers['content-type'] ?? 'json')) {
          const events = flattenLogs(JSON.parse(buf.toString('utf8') || '{}'));
          if (events.length) fs.appendFileSync(file, events.map((e) => JSON.stringify(e)).join('\n') + '\n');
        }
      } catch {
        /* a bad batch is dropped; the session goes on */
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{}');
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve(server));
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const opt = (n, d) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : d);
  const port = Number(opt('port', process.env.OTEL_SINK_PORT ?? 4318));
  const file = opt('out', process.env.OTEL_SINK_FILE ?? DEFAULT_FILE);
  startSink({ port, file })
    .then(() => console.log(`otel-sink: listening on http://127.0.0.1:${port}, writing ${file}`))
    .catch((e) => {
      console.log(e.code === 'EADDRINUSE' ? `otel-sink: port ${port} is in use (already running?); nothing to do` : `otel-sink: ${e.message}`);
      process.exit(0);
    });
}
