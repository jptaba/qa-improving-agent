#!/usr/bin/env node
// Writes one agent-session record (agent-sessions/<date>-<role>.json) for the nightly report's Agents section.
// The cloud agents run this as their last step. The numbers (turns, tool calls, tool errors, tokens, model,
// start time) are MEASURED from the session's own Claude Code transcript, not self-reported. Only counts are
// read from the transcript; no prompt, tool input or output is copied out of it.
//
//   node scripts/agent-session/record.mjs --role explorer --outcome pr_opened \
//        --pr https://github.com/OWNER/REPO/pull/31 --summary "2 findings, app-model proposals" \
//        --req REQ-101,REQ-142 [--blocker "docker daemon would not start"] [--transcript file.jsonl] [--out file]
//
//   --role      explorer | builder | improver | blind-author (blind-author keeps numbers and outcome only)
//   --outcome   pr_opened | no_changes | blocked | failed
// Never fails the agent's run: on any problem it still writes what it has and exits 0.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROLES = ['explorer', 'builder', 'improver', 'blind-author'];
const OUTCOMES = ['pr_opened', 'no_changes', 'blocked', 'failed'];

/** Newest main-session transcript (*.jsonl directly under a projects/<slug>/ folder), changed in the last day. */
export function findTranscript(roots, now = Date.now()) {
  let best = null;
  for (const root of roots) {
    if (!root || !fs.existsSync(root)) continue;
    for (const slug of fs.readdirSync(root, { withFileTypes: true })) {
      if (!slug.isDirectory()) continue;
      const dir = path.join(root, slug.name);
      for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!f.isFile() || !f.name.endsWith('.jsonl')) continue;
        const p = path.join(dir, f.name);
        const m = fs.statSync(p).mtimeMs;
        if (now - m < 86_400_000 && (!best || m > best.m)) best = { p, m };
      }
    }
  }
  return best?.p ?? null;
}

/** Counts from transcript lines. Subagent (sidechain) turns are counted separately. */
export function summariseTranscript(lines) {
  const msgs = new Map(); // assistant message id → { usage, model, sidechain }
  const toolUses = new Set();
  const tools = {};
  let errors = 0;
  let first = null;
  for (const line of lines) {
    let j;
    try {
      j = JSON.parse(line);
    } catch {
      continue;
    }
    if (j.timestamp && (!first || j.timestamp < first)) first = j.timestamp;
    const content = Array.isArray(j.message?.content) ? j.message.content : [];
    if (j.type === 'assistant' && j.message) {
      const id = j.message.id ?? j.uuid;
      msgs.set(id, { usage: j.message.usage ?? msgs.get(id)?.usage, model: j.message.model, sidechain: !!j.isSidechain });
      for (const c of content) {
        if (c?.type !== 'tool_use' || toolUses.has(c.id)) continue;
        toolUses.add(c.id);
        const name = String(c.name ?? 'unknown').replace(/[^\w:.-]/g, '_').slice(0, 60);
        tools[name] = (tools[name] ?? 0) + 1;
      }
    }
    if (j.type === 'user') for (const c of content) if (c?.type === 'tool_result' && c.is_error) errors++;
  }
  const tokens = { input: 0, output: 0, cache_read: 0, cache_write: 0 };
  const models = {};
  let turns = 0;
  let subagentTurns = 0;
  for (const m of msgs.values()) {
    if (m.sidechain) subagentTurns++;
    else turns++;
    if (m.model && m.model !== '<synthetic>') models[m.model] = (models[m.model] ?? 0) + 1;
    const u = m.usage ?? {};
    tokens.input += u.input_tokens ?? 0;
    tokens.output += u.output_tokens ?? 0;
    tokens.cache_read += u.cache_read_input_tokens ?? 0;
    tokens.cache_write += u.cache_creation_input_tokens ?? 0;
  }
  const model = Object.entries(models).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  return { started_at: first, model, turns, subagent_turns: subagentTurns, tool_calls: tools, tool_errors: errors, tokens };
}

export function buildRecord(args, transcriptLines, now = new Date()) {
  const role = ROLES.includes(args.role) ? args.role : null;
  if (!role) throw new Error(`--role must be one of ${ROLES.join(', ')}`);
  const outcome = OUTCOMES.includes(args.outcome) ? args.outcome : 'failed';
  const t = transcriptLines ? summariseTranscript(transcriptLines) : null;
  const priv = role === 'blind-author';
  return {
    role,
    outcome,
    started_at: t?.started_at ?? now.toISOString(),
    ended_at: now.toISOString(),
    model: t?.model ?? null,
    turns: t?.turns ?? null,
    subagent_turns: t?.subagent_turns ?? null,
    tool_calls: t?.tool_calls ?? {},
    tool_errors: t?.tool_errors ?? null,
    tokens: t?.tokens ?? {},
    transcript_found: !!t,
    pr: args.pr && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(args.pr) ? args.pr : null,
    requirement_ids: priv ? [] : (args.req ?? '').split(',').map((s) => s.trim()).filter((r) => /^REQ-\d+$/.test(r)),
    summary: priv ? null : (args.summary ?? '').slice(0, 500) || null,
    blockers: priv ? [] : (args.blocker ?? []).map((b) => String(b).slice(0, 300)),
  };
}

function parseArgs(argv) {
  const a = { blocker: [] };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i].replace(/^--/, '');
    const v = argv[i + 1];
    if (k === 'blocker') a.blocker.push(v);
    else a[k] = v;
    i++;
  }
  return a;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = parseArgs(process.argv.slice(2));
  let lines = null;
  try {
    const roots = [process.env.CLAUDE_CONFIG_DIR && path.join(process.env.CLAUDE_CONFIG_DIR, 'projects'), path.join(os.homedir(), '.claude', 'projects')];
    const file = args.transcript ?? findTranscript(roots);
    if (file) lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
    else console.error('agent-session: no transcript found; writing the record without measured numbers');
  } catch (e) {
    console.error(`agent-session: could not read the transcript (${e.message}); writing the record without it`);
  }
  try {
    const rec = buildRecord(args, lines);
    const out = args.out ?? path.join('agent-sessions', `${rec.ended_at.slice(0, 10)}-${rec.role}.json`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(rec, null, 2) + '\n');
    const calls = Object.values(rec.tool_calls).reduce((x, y) => x + y, 0);
    console.log(`agent-session: ${out} (${rec.outcome}, ${rec.turns ?? '?'} turns, ${calls} tool calls)`);
  } catch (e) {
    console.error(`agent-session: ${e.message}`);
  }
}
