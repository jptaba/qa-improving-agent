// Extra sections for the trace report: canary health (from nightly scorecards) and agent sessions
// (from agent-sessions/*.json). Both are COPIED FIELD BY FIELD from an allow-list, because the report is
// committed to the repo and the builder reads the repo: fault ids, splits, what a fault does and file paths
// of private agents must never get into it. Anything not listed here is dropped.
import fs from 'node:fs';
import path from 'node:path';
import { coverageGaps } from '../canary/coverage-gaps.mjs';

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v, max = 300) => (typeof v === 'string' ? v.slice(0, max) : null);
const TARGET_FIELDS = ['tpr_holdout', 'tpr_all', 'any_failure_rate', 'tnr'];

function target(t) {
  if (!t) return null;
  const out = {};
  for (const k of TARGET_FIELDS) out[k] = num(t[k]);
  out.impossible_green = num(t.impossible_green);
  out.pass_k_healthy = typeof t.pass_k_healthy === 'boolean' ? t.pass_k_healthy : null;
  out.errors = Array.isArray(t.errors) ? t.errors.length : null; // a count only: error entries name faults
  return out;
}

/** A full scorecard's aggregate numbers, without any per-fault detail. */
export function scorecardSummary(card) {
  return {
    at: str(card.at, 40),
    k: num(card.k),
    wall_seconds: num(card.wall_seconds),
    targets: Object.fromEntries(['suite', 'evaluator'].filter((n) => card.targets?.[n]).map((n) => [n, target(card.targets[n])])),
  };
}

/**
 * Health section: the newest scorecard's numbers, the trend over all of them (oldest first), and the
 * coverage gaps per requirement exactly as the builder already sees them in the coverage-gap issue.
 */
export function buildHealth(cards, requirements = []) {
  const good = cards.filter((c) => c && c.targets && c.at).sort((a, b) => String(a.at).localeCompare(String(b.at)));
  if (!good.length) return null;
  const latest = good[good.length - 1];
  const gaps = coverageGaps(latest, requirements).gaps.map((g) => ({
    requirement_id: str(g.requirement_id, 40),
    title: str(g.title, 120),
    uncaught: num(g.uncaught),
    missed: num(g.missed),
    collateral_only: num(g.collateral_only),
    referee_catches: num(g.referee_catches),
    referee_checked: num(g.referee_checked),
  }));
  // One point per day: the newest scorecard of each day.
  const byDay = new Map();
  for (const c of good) byDay.set(String(c.at).slice(0, 10), c);
  return { latest: scorecardSummary(latest), trend: [...byDay.values()].map(scorecardSummary), gaps };
}

/** Every *.json scorecard below dir (artifact downloads), deduplicated by timestamp. */
export function readScorecards(dir) {
  const files = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name === 'latest.json') files.push(p);
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  const seen = new Map();
  for (const f of files) {
    try {
      const c = JSON.parse(fs.readFileSync(f, 'utf8'));
      if (c.at && c.targets) seen.set(c.at, c);
    } catch {
      /* not a scorecard */
    }
  }
  return [...seen.values()];
}

const OUTCOMES = new Set(['pr_opened', 'no_changes', 'blocked', 'failed']);
const ROLES = new Set(['explorer', 'builder', 'improver', 'blind-author']);

const NAME = /^[\w:.-]{1,60}$/;
const counts = (o) => Object.fromEntries(Object.entries(o ?? {}).filter(([k, v]) => NAME.test(k) && num(v) !== null).slice(0, 30));

/** The telemetry part of a session record (Claude Code OTel events, summarised by record.mjs). */
export function telemetrySummary(t) {
  if (!t || typeof t !== 'object') return null;
  const tools = {};
  for (const [k, v] of Object.entries(t.tools ?? {}).slice(0, 40)) {
    if (!NAME.test(k) || !v) continue;
    tools[k] = { calls: num(v.calls), failures: num(v.failures), total_ms: num(v.total_ms), max_ms: num(v.max_ms) };
  }
  return {
    events: num(t.events),
    cost_usd: num(t.cost_usd),
    api_requests: num(t.api_requests),
    api_seconds: num(t.api_seconds),
    api_errors: counts(t.api_errors),
    refusals: num(t.refusals),
    tools,
    tool_error_types: counts(t.tool_error_types),
    blocked_tool_calls: num(t.blocked_tool_calls),
    blocked_by: counts(t.blocked_by),
  };
}

/** One agent-session record (scripts/agent-session/record.mjs), reduced to the fields the report shows. */
export function sessionSummary(s) {
  if (!s || !ROLES.has(s.role)) return null;
  const priv = s.role === 'blind-author'; // its work is sealed: numbers and outcome only
  const tools = {};
  for (const [k, v] of Object.entries(s.tool_calls ?? {})) if (/^[\w:.-]{1,60}$/.test(k) && num(v) !== null) tools[k] = v;
  const tokens = {};
  for (const k of ['input', 'output', 'cache_read', 'cache_write']) tokens[k] = num(s.tokens?.[k]);
  return {
    role: s.role,
    started_at: str(s.started_at, 40),
    ended_at: str(s.ended_at, 40),
    outcome: OUTCOMES.has(s.outcome) ? s.outcome : 'unknown',
    model: str(s.model, 60),
    turns: num(s.turns),
    tool_calls: tools,
    tool_errors: num(s.tool_errors),
    tokens,
    subagent_turns: num(s.subagent_turns),
    pr: typeof s.pr === 'string' && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(s.pr) ? s.pr : null,
    requirement_ids: priv ? [] : (Array.isArray(s.requirement_ids) ? s.requirement_ids : []).filter((r) => /^REQ-\d+$/.test(r)).slice(0, 20),
    summary: priv ? null : str(s.summary, 500),
    blockers: priv ? [] : (Array.isArray(s.blockers) ? s.blockers : []).map((b) => str(b, 300)).filter(Boolean).slice(0, 5),
    transcript_found: s.transcript_found !== false,
    telemetry: telemetrySummary(s.telemetry),
  };
}

/** agent-sessions/*.json from the last `days` days, newest first. */
export function readSessions(dir, { days = 14, now = Date.now() } = {}) {
  if (!fs.existsSync(dir)) return [];
  const since = now - days * 86_400_000;
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      try {
        return sessionSummary(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
      } catch {
        return null;
      }
    })
    .filter((s) => s && Date.parse(s.started_at ?? '') >= since)
    .sort((a, b) => String(b.started_at).localeCompare(String(a.started_at)));
}
