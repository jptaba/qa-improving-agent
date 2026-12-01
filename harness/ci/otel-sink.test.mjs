import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { startSink, flattenLogs } from '../../scripts/agent-session/otel-sink.mjs';
import { summariseTelemetry, buildRecord } from '../../scripts/agent-session/record.mjs';
import { sessionSummary } from '../reporters/report-extras.mjs';
import { renderTraceReport } from '../reporters/trace-report-html.mjs';

const kv = (key, v) => ({ key, value: typeof v === 'number' ? (Number.isInteger(v) ? { intValue: String(v) } : { doubleValue: v }) : typeof v === 'boolean' ? { boolValue: v } : { stringValue: String(v) } });
const rec = (name, a, viaBody = false) => ({
  timeUnixNano: '1764572400000000000',
  body: { stringValue: viaBody ? `claude_code.${name}` : 'ignored' },
  attributes: [...(viaBody ? [] : [kv('event.name', name)]), kv('user.email', 'someone@example.com'), ...Object.entries(a).map(([k, v]) => kv(k, v))],
});
const logs = (records) => ({ resourceLogs: [{ resource: { attributes: [kv('service.name', 'claude-code')] }, scopeLogs: [{ logRecords: records }] }] });

const SAMPLE = logs([
  rec('api_request', { model: 'claude-sonnet-5-5', cost_usd: 0.0123, duration_ms: 2000, input_tokens: 10 }),
  rec('api_request', { model: 'claude-sonnet-5-5', cost_usd: 0.02, duration_ms: 3500 }, true),
  rec('api_error', { status_code: 529, error: 'overloaded: SECRET-ERR' }),
  rec('tool_result', { tool_name: 'Bash', success: 'true', duration_ms: 120000, tool_parameters: '{"command":"cat SECRET-FILE"}' }),
  rec('tool_result', { tool_name: 'Bash', success: 'false', duration_ms: 3000, error_type: 'exit_code' }),
  rec('tool_result', { tool_name: 'Read', success: true, duration_ms: 15 }),
  rec('tool_decision', { tool_name: 'Edit', decision: 'reject', source: 'hook' }),
  rec('tool_decision', { tool_name: 'Read', decision: 'accept', source: 'config' }),
  rec('user_prompt', { prompt_length: 20, prompt: 'SECRET-PROMPT' }),
]);

test('flattenLogs reads event names from event.name or the body, and decodes OTLP values', () => {
  const ev = flattenLogs(SAMPLE);
  assert.deepEqual(ev.map((e) => e.name), ['api_request', 'api_request', 'api_error', 'tool_result', 'tool_result', 'tool_result', 'tool_decision', 'tool_decision', 'user_prompt']);
  assert.equal(ev[0].attributes.cost_usd, 0.0123);
  assert.equal(ev[2].attributes.status_code, 529);
  assert.equal(ev[0].time, '2025-12-01T07:00:00.000Z');
});

test('the sink accepts OTLP/HTTP JSON (plain and gzip) and appends one line per event', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sink-')), 'events.jsonl');
  const server = await startSink({ port: 0, file });
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    let r = await fetch(`${url}/v1/logs`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(SAMPLE) });
    assert.equal(r.status, 200);
    r = await fetch(`${url}/v1/logs`, { method: 'POST', headers: { 'content-type': 'application/json', 'content-encoding': 'gzip' }, body: zlib.gzipSync(JSON.stringify(logs([rec('api_refusal', {})]))) });
    assert.equal(r.status, 200);
    r = await fetch(`${url}/v1/metrics`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"resourceMetrics":[]}' });
    assert.equal(r.status, 200);
    r = await fetch(`${url}/v1/logs`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'not json' });
    assert.equal(r.status, 200, 'a bad batch never makes the exporter retry forever');
    const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
    assert.equal(lines.length, 10);
  } finally {
    server.close();
  }
});

test('telemetry summary: cost, tool timings, failures, API errors, blocked calls; never content', () => {
  const lines = flattenLogs(SAMPLE).map((e) => JSON.stringify(e));
  const t = summariseTelemetry(lines);
  assert.equal(t.cost_usd, 0.0323);
  assert.equal(t.api_requests, 2);
  assert.equal(t.api_seconds, 6);
  assert.deepEqual(t.api_errors, { 529: 1 });
  assert.deepEqual(t.tools.Bash, { calls: 2, failures: 1, total_ms: 123000, max_ms: 120000 });
  assert.deepEqual(t.tool_error_types, { exit_code: 1 });
  assert.equal(t.blocked_tool_calls, 1);
  assert.deepEqual(t.blocked_by, { hook: 1 });
  const json = JSON.stringify(t);
  for (const leak of ['SECRET', 'someone@example.com']) assert.ok(!json.includes(leak), leak);
  assert.equal(summariseTelemetry([]), null);
});

test('session record carries telemetry; the report shows cost and a telemetry line, allow-listed', () => {
  const lines = flattenLogs(SAMPLE).map((e) => JSON.stringify(e));
  const r = buildRecord({ role: 'explorer', outcome: 'no_changes' }, null, new Date('2026-12-02T06:30:00Z'), lines);
  assert.equal(r.telemetry.cost_usd, 0.0323);
  const s = sessionSummary({ ...r, telemetry: { ...r.telemetry, tools: { ...r.telemetry.tools, '<img>': { calls: 1 } }, extra: 'SECRET' } });
  assert.ok(!('<img>' in s.telemetry.tools));
  assert.ok(!JSON.stringify(s).includes('SECRET'));
  const html = renderTraceReport([{ started: 0, baseUrl: 'x', tests: [] }], { agents: [s] });
  assert.ok(html.includes('"cost_usd":0.0323'));
  assert.equal(buildRecord({ role: 'builder', outcome: 'failed' }, null).telemetry, null);
});
