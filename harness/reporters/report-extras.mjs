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

/**
 * Stories data (harness/reporters/story-data.mjs), re-checked before it goes into the committed report:
 * the blind evaluator author's PRs keep no title or text, every free-text field is capped, and the canary part
 * is counts and seconds per requirement only (no fault ids or splits exist in it to begin with).
 */
export function storiesSummary(d) {
  if (!d || !Array.isArray(d.stories)) return null;
  const sealed = new Set();
  const pr = (p) => {
    const isSealed = p.actor === 'blind-author';
    if (isSealed) sealed.add(p.number);
    return {
      number: num(p.number), url: str(p.url, 200), title: isSealed ? null : str(p.title, 140), actor: str(p.actor, 30), agent_authored: !!p.agent_authored,
      linked_by: Array.isArray(p.linked_by) ? p.linked_by.map((x) => str(x, 20)) : undefined, shared_with: num(p.shared_with) ?? 0,
      opened_at: str(p.opened_at, 40), merged_at: str(p.merged_at, 40), closed_at: str(p.closed_at, 40), open_seconds: num(p.open_seconds),
      ci: {
        wall_seconds: num(p.ci?.wall_seconds) ?? 0, runner_seconds: num(p.ci?.runner_seconds) ?? 0, jobs_measured: !!p.ci?.jobs_measured,
        runs: (p.ci?.runs ?? []).map(run),
      },
    };
  };
  const run = (r) => ({
    id: num(r.id), workflow: str(r.workflow, 60), event: str(r.event, 30), conclusion: str(r.conclusion, 20), attempt: num(r.attempt) ?? 1,
    started_at: str(r.started_at, 40), ended_at: str(r.ended_at, 40), seconds: num(r.seconds), url: str(r.url, 200),
    jobs: (r.jobs ?? []).map((j) => ({ name: str(j.name, 80), conclusion: str(j.conclusion, 20), started_at: str(j.started_at, 40), ended_at: str(j.ended_at, 40), seconds: num(j.seconds) })),
    ...(r.canary_wall_seconds !== undefined ? { canary_wall_seconds: num(r.canary_wall_seconds) } : {}),
  });
  const target = (t) => (t ? { planted: num(t.planted), caught: num(t.caught), seconds: num(t.seconds) } : null);
  const stories = d.stories.map((s) => {
    const prs = (s.prs ?? []).map(pr);
    return {
      id: str(s.id, 20), title: str(s.title, 140), status: str(s.status, 30), added_at: str(s.added_at, 40), changed_at: str(s.changed_at, 40),
      tests: {
        files: (s.tests?.files ?? []).map((f) => ({ file: str(f.file, 160), tagged: num(f.tagged) ?? 0, first_at: str(f.first_at, 40), last_at: str(f.last_at, 40) })),
        inventory: counts(s.tests?.inventory), first_merged_at: str(s.tests?.first_merged_at, 40), last_merged_at: str(s.tests?.last_merged_at, 40),
      },
      specs: (s.specs ?? []).map((f) => ({ file: str(f.file, 160), first_at: str(f.first_at, 40) })),
      escalations: (s.escalations ?? []).map((e) => ({ file: str(e.file, 120), type: str(e.type, 30), status: str(e.status, 20), raised: str(e.raised, 30), opened_at: str(e.opened_at, 40), pr: num(e.pr) })),
      gaps: (s.gaps ?? []).map((g) => ({ number: num(g.number), url: str(g.url, 200), opened_at: str(g.opened_at, 40), closed_at: str(g.closed_at, 40) })),
      prs,
      sessions: (s.sessions ?? []).filter((x) => ROLES.has(x.role)).map((x) => ({
        role: x.role, outcome: OUTCOMES.has(x.outcome) ? x.outcome : 'unknown', started_at: str(x.started_at, 40), ended_at: str(x.ended_at, 40), seconds: num(x.seconds),
        turns: num(x.turns), tool_calls: num(x.tool_calls) ?? 0, tool_errors: num(x.tool_errors), tokens_new: num(x.tokens_new) ?? 0, cache_read: num(x.cache_read) ?? 0,
        cost_usd: num(x.cost_usd), pr: num(x.pr), shared_with: num(x.shared_with) ?? 0,
      })),
      canary: (s.canary ?? []).map((c) => ({ at: str(c.at, 40), suite: target(c.suite), evaluator: target(c.evaluator) })),
      first_caught_at: str(s.first_caught_at, 40), caught_now: typeof s.caught_now === 'boolean' ? s.caught_now : null, lead_seconds: num(s.lead_seconds),
      totals: Object.fromEntries(Object.entries(s.totals ?? {}).map(([k, v]) => [k, num(v)])),
      timeline: (s.timeline ?? []).map((e) => ({
        at: str(e.at, 40), end: str(e.end, 40), kind: str(e.kind, 40), actor: str(e.actor, 30), pr: num(e.pr),
        label: sealed.has(e.pr) && !['CI run', 'agent session'].includes(e.kind) ? 'sealed checks' : str(e.label, 200),
        seconds: num(e.seconds), wait_seconds: num(e.wait_seconds) ?? 0, ...(typeof e.ok === 'boolean' ? { ok: e.ok } : {}),
      })),
    };
  });
  const group = (g) => Object.fromEntries(['prs', 'merged', 'ci_wall_seconds', 'ci_runner_seconds', 'agent_seconds', 'sessions', 'tokens_new'].map((k) => [k, num(g?.[k]) ?? 0]));
  return {
    repo: typeof d.repo === 'string' && /^[\w.-]+\/[\w.-]+$/.test(d.repo) ? d.repo : null,
    generated_at: str(d.generated_at, 40), since: str(d.since, 40), stories,
    other_prs: (d.other_prs ?? []).map((p) => ({ ...pr(p), group: str(p.group, 30) })),
    groups: Object.fromEntries(Object.entries(d.groups ?? {}).map(([k, v]) => [str(k, 40), group(v)])),
    workflows: Object.fromEntries(Object.entries(d.workflows ?? {}).map(([k, w]) => [str(k, 60), { runs: num(w.runs) ?? 0, seconds: num(w.seconds) ?? 0, by_event: counts(w.by_event), by_conclusion: counts(w.by_conclusion), median_seconds: num(w.median_seconds), max_seconds: num(w.max_seconds) }])),
    nightly: (d.nightly ?? []).map(run),
  };
}
