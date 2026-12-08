#!/usr/bin/env node
// Stories: for every requirement, each step from the requirement landing in the repo to the nightly canary
// catching its planted bugs, with how long each step took, how long it waited, and what it cost (agent time,
// tokens, CI time). Also the rest of the work in the window (harness changes, bookkeeping PRs) and every CI
// workflow's totals, so the report covers everything from top to bottom.
//
//   node harness/reporters/story-data.mjs --out stories.json [--scorecards canary-cards] [--sessions agent-sessions]
//                                         [--days 30] [--max-job-calls 300]
//
// Sources: git history (requirement, test, spec, inventory and escalation files), the GitHub API (pull requests,
// Actions runs and their jobs, coverage-gap issues), agent-sessions/*.json and the nightly canary scorecards.
// Token: GH_TOKEN or GITHUB_TOKEN, else `gh auth token`. Repository: GITHUB_REPOSITORY, else the origin remote.
//
// Privacy: the output is committed inside the report, which the builder reads. Planted-fault detail never gets in
// (per requirement only counts and seconds), and pull requests of the blind evaluator author (branch sealed/*)
// keep only their number, times and CI, never their title or text.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadRequirements } from '../lib/requirements.mjs';
import { readScorecards, readSessions } from './report-extras.mjs';

const DAY = 86_400_000;
const secs = (a, b) => (a && b ? Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 1000)) : null);
const sum = (a, f) => a.reduce((n, x) => n + (f(x) ?? 0), 0);
const reqRe = (id) => new RegExp('(^|[^\\w-])' + id.replace(/[-]/g, '\\-') + '(?![\\w])');

// ---------------------------------------------------------------- pure part (tested) ---

export const ACTOR_BY_BRANCH = [
  [/^explore\//, 'explorer'],
  [/^build\//, 'builder'],
  [/^improve\//, 'improver'],
  [/^sealed\//, 'blind-author'],
  [/^session\//, 'session-record'],
  [/^report\/latest$/, 'report-bot'],
];
export const actorOf = (ref) => ACTOR_BY_BRANCH.find(([re]) => re.test(ref ?? ''))?.[1] ?? 'person';

// A nightly canary run: the scheduled one, or one the canary watchdog started on main when GitHub dropped the schedule.
export const isNightly = (r) => r.event === 'schedule' || (r.event === 'workflow_dispatch' && r.head_branch === 'main');
export const prFromSubject = (s) => Number((s.match(/\(#(\d+)\)\s*$/) ?? s.match(/Merge pull request #(\d+)/) ?? [])[1]) || null;

/** Per-requirement canary numbers of one scorecard: counts and seconds only, never fault ids. */
export function canaryByRequirement(card) {
  const out = {};
  for (const j of card.jobs ?? []) {
    if (j.kind !== 'fault' || !j.requirement_id || j.error) continue;
    const r = (out[j.requirement_id] ??= {});
    const t = (r[j.target] ??= { planted: 0, caught: 0, seconds: 0 });
    t.planted++;
    if (j.outcome === 'caught') t.caught++;
    t.seconds += typeof j.seconds === 'number' ? j.seconds : 0;
  }
  for (const r of Object.values(out)) for (const t of Object.values(r)) t.seconds = Math.round(t.seconds);
  return out;
}

function runEntry(run, jobs) {
  return {
    id: run.id,
    workflow: run.name,
    event: run.event,
    conclusion: run.conclusion ?? run.status,
    attempt: run.run_attempt ?? 1,
    started_at: run.run_started_at ?? run.created_at,
    ended_at: run.updated_at,
    seconds: secs(run.run_started_at ?? run.created_at, run.updated_at),
    url: run.html_url,
    jobs: (jobs ?? []).map((j) => ({
      name: String(j.name).slice(0, 80),
      conclusion: j.conclusion ?? j.status,
      started_at: j.started_at,
      ended_at: j.completed_at,
      seconds: j.conclusion === 'skipped' ? 0 : secs(j.started_at, j.completed_at),
    })),
  };
}

function prEntry(pr, runs, jobsByRun) {
  const actor = actorOf(pr.head?.ref);
  const sealed = actor === 'blind-author';
  const r = runs.map((x) => runEntry(x, jobsByRun.get(x.id)));
  return {
    number: pr.number,
    url: pr.html_url,
    title: sealed ? null : String(pr.title).slice(0, 140),
    actor,
    agent_authored: (pr.labels ?? []).some((l) => l.name === 'agent-authored'),
    opened_at: pr.created_at,
    merged_at: pr.merged_at ?? null,
    closed_at: pr.merged_at ? null : pr.closed_at ?? null,
    open_seconds: secs(pr.created_at, pr.merged_at ?? pr.closed_at ?? null),
    ci: {
      runs: r,
      wall_seconds: sum(r, (x) => x.seconds),
      runner_seconds: sum(r, (x) => sum(x.jobs, (j) => j.seconds)),
      jobs_measured: r.some((x) => x.jobs.length),
    },
  };
}

/**
 * Everything is passed in, so this is testable without git or the network.
 * input = { requirements, now, since, prs, runs, jobsByRun, sessions, scorecards, gapIssues,
 *           links: { [reqId]: { prs: { [number]: [why...] }, requirement_commits, test_files, spec_files, escalations, inventory } } }
 */
export function buildStories(input) {
  const { requirements, prs, runs, jobsByRun = new Map(), sessions = [], scorecards = [], gapIssues = [], links = {} } = input;
  const prByNum = new Map(prs.map((p) => [p.number, p]));
  const runsByPr = new Map();
  for (const run of runs) {
    const nums = (run.pull_requests ?? []).map((p) => p.number);
    const matched = nums.length ? nums : prs.filter((p) => p.head?.ref && p.head.ref === run.head_branch && run.event === 'pull_request').map((p) => p.number);
    for (const n of matched) (runsByPr.get(n) ?? runsByPr.set(n, []).get(n)).push(run);
  }
  const prCache = new Map();
  const entry = (n) => {
    if (!prCache.has(n)) prCache.set(n, prEntry(prByNum.get(n), (runsByPr.get(n) ?? []).sort((a, b) => a.id - b.id), jobsByRun));
    return prCache.get(n);
  };
  const nights = scorecards
    .filter((c) => c?.at)
    .sort((a, b) => String(a.at).localeCompare(String(b.at)))
    .map((c) => ({ at: c.at, wall_seconds: typeof c.wall_seconds === 'number' ? Math.round(c.wall_seconds) : null, byReq: canaryByRequirement(c) }));
  const sessionPr = (s) => Number(String(s.pr ?? '').split('/').pop()) || null;
  const storyPrs = new Set();

  const stories = requirements.map((req) => {
    const L = links[req.id] ?? {};
    const prNums = Object.keys(L.prs ?? {}).map(Number).filter((n) => prByNum.has(n) && actorOf(prByNum.get(n).head?.ref) !== 'session-record');
    // Also pull requests that name the requirement (agents put REQ ids in titles and branch names).
    for (const p of prs) {
      const a = actorOf(p.head?.ref);
      if (a === 'session-record' || a === 'report-bot' || prNums.includes(p.number)) continue;
      if (reqRe(req.id).test(`${p.title}\n${p.head?.ref}\n${a === 'blind-author' ? p.body ?? '' : ''}`)) {
        prNums.push(p.number);
        (L.prs ??= {})[p.number] = ['names it'];
      }
    }
    prNums.forEach((n) => storyPrs.add(n));
    const prList = prNums.map((n) => ({ ...entry(n), linked_by: L.prs[n] })).sort((a, b) => String(a.opened_at).localeCompare(String(b.opened_at)));
    const prSet = new Set(prNums);
    const sess = sessions
      .filter((s) => (s.requirement_ids ?? []).includes(req.id) || prSet.has(sessionPr(s)))
      .map((s) => ({
        role: s.role,
        outcome: s.outcome,
        started_at: s.started_at,
        ended_at: s.ended_at,
        seconds: secs(s.started_at, s.ended_at),
        turns: s.turns,
        tool_calls: sum(Object.values(s.tool_calls ?? {}), (v) => v),
        tool_errors: s.tool_errors,
        tokens_new: (s.tokens?.input ?? 0) + (s.tokens?.cache_write ?? 0) + (s.tokens?.output ?? 0),
        cache_read: s.tokens?.cache_read ?? 0,
        cost_usd: s.telemetry?.cost_usd ?? null,
        pr: sessionPr(s),
        shared_with: Math.max(0, (s.requirement_ids ?? []).length - 1),
      }))
      .sort((a, b) => String(a.started_at).localeCompare(String(b.started_at)));
    const canary = nights.map((n) => ({ at: n.at, suite: n.byReq[req.id]?.suite ?? null, evaluator: n.byReq[req.id]?.evaluator ?? null }));
    const gaps = gapIssues
      .filter((i) => reqRe(req.id).test(i.body ?? ''))
      .map((i) => ({ number: i.number, url: i.html_url, opened_at: i.created_at, closed_at: i.closed_at }));
    const reqCommits = L.requirement_commits ?? [];
    const added = reqCommits[0]?.at ?? null;
    const changed = reqCommits[reqCommits.length - 1]?.at ?? added;
    const testMerges = prList.filter((p) => (p.linked_by ?? []).includes('tests') && p.merged_at).map((p) => p.merged_at).sort();
    const fully = (c) => c.suite && c.suite.planted > 0 && c.suite.caught === c.suite.planted;
    const firstCaught = canary.find((c) => fully(c) && (!changed || c.at >= changed)) ?? null;
    const latest = canary[canary.length - 1] ?? null;

    // Timeline: every dated step, oldest first, with the wait since the previous step ended.
    const ev = [];
    for (const c of reqCommits) ev.push({ at: c.at, kind: c === reqCommits[0] ? 'requirement added' : 'requirement changed', actor: c.pr ? actorOf(prByNum.get(c.pr)?.head?.ref) : 'person', pr: c.pr, label: c.subject });
    for (const p of prList) {
      ev.push({ at: p.opened_at, kind: 'PR opened', actor: p.actor, pr: p.number, label: p.title ?? 'sealed checks', end: p.merged_at ?? p.closed_at ?? null });
      for (const r of p.ci.runs) ev.push({ at: r.started_at, end: r.ended_at, kind: 'CI run', actor: 'ci', pr: p.number, label: `${r.workflow} (${r.event}) ${r.conclusion}` });
      if (p.merged_at) ev.push({ at: p.merged_at, kind: 'PR merged', actor: p.actor, pr: p.number, label: p.title ?? 'sealed checks' });
      else if (p.closed_at) ev.push({ at: p.closed_at, kind: 'PR closed unmerged', actor: p.actor, pr: p.number, label: p.title ?? 'sealed checks' });
    }
    for (const s of sess) ev.push({ at: s.started_at, end: s.ended_at, kind: 'agent session', actor: s.role, pr: s.pr, label: `${s.outcome}, ${s.turns ?? '?'} turns, ${s.tokens_new} new tokens` });
    for (const e of L.escalations ?? []) ev.push({ at: e.opened_at ?? e.raised, kind: 'escalation raised', actor: e.pr ? actorOf(prByNum.get(e.pr)?.head?.ref) : 'person', pr: e.pr, label: `${e.type}: ${e.file} (${e.status})` });
    for (const g of gaps) {
      ev.push({ at: g.opened_at, kind: 'coverage gap opened', actor: 'canary', label: `issue #${g.number}` });
      if (g.closed_at) ev.push({ at: g.closed_at, kind: 'coverage gap closed', actor: 'canary', label: `issue #${g.number}` });
    }
    for (const c of canary) {
      if (!c.suite && !c.evaluator) continue;
      const f = (t) => (t ? `${t.caught}/${t.planted}` : '–');
      ev.push({ at: c.at, kind: 'nightly canary', actor: 'canary', label: `suite caught ${f(c.suite)}, evaluator ${f(c.evaluator)}`, ok: !!(c.suite && fully(c)) });
    }
    ev.sort((a, b) => String(a.at).localeCompare(String(b.at)));
    let lastEnd = null;
    for (const e of ev) {
      e.seconds = e.end ? secs(e.at, e.end) : null;
      e.wait_seconds = lastEnd && e.at > lastEnd ? secs(lastEnd, e.at) : 0;
      const end = e.end && e.kind !== 'PR opened' ? e.end : e.at;
      if (!lastEnd || end > lastEnd) lastEnd = end;
    }

    return {
      id: req.id,
      title: req.title ?? null,
      status: req.status ?? null,
      added_at: added,
      changed_at: changed,
      tests: {
        files: (L.test_files ?? []).map((f) => ({ file: f.file, tagged: f.tagged, first_at: f.first_at, last_at: f.last_at })),
        inventory: L.inventory ?? {},
        first_merged_at: testMerges[0] ?? null,
        last_merged_at: testMerges[testMerges.length - 1] ?? null,
      },
      specs: (L.spec_files ?? []).map((f) => ({ file: f.file, first_at: f.first_at })),
      escalations: (L.escalations ?? []).map((e) => ({ file: e.file, type: e.type, status: e.status, raised: e.raised, opened_at: e.opened_at, pr: e.pr })),
      gaps,
      prs: prList,
      sessions: sess,
      canary,
      first_caught_at: firstCaught?.at ?? null,
      caught_now: latest ? !!fully(latest) : null,
      lead_seconds: changed && firstCaught ? secs(changed, firstCaught.at) : null,
      totals: {
        prs: prList.length,
        prs_merged: prList.filter((p) => p.merged_at).length,
        agent_seconds: sum(sess, (s) => s.seconds),
        sessions: sess.length,
        tokens_new: sum(sess, (s) => s.tokens_new),
        cache_read: sum(sess, (s) => s.cache_read),
        cost_usd: sess.some((s) => s.cost_usd !== null) ? sum(sess, (s) => s.cost_usd) : null,
        ci_wall_seconds: sum(prList, (p) => p.ci.wall_seconds),
        ci_runner_seconds: sum(prList, (p) => p.ci.runner_seconds),
        canary_seconds: sum(canary, (c) => (c.suite?.seconds ?? 0) + (c.evaluator?.seconds ?? 0)),
        escalations_open: (L.escalations ?? []).filter((e) => e.status === 'open').length,
      },
      timeline: ev,
    };
  });

  // A PR can belong to several stories (the move to Toolshop touched every requirement). Its CI time is then
  // shown in full on each, plus a split total that divides it between the stories that share it.
  const shareCount = new Map();
  for (const s of stories) for (const p of s.prs) shareCount.set(p.number, (shareCount.get(p.number) ?? 0) + 1);
  for (const s of stories) {
    for (const p of s.prs) p.shared_with = shareCount.get(p.number) - 1;
    s.totals.ci_wall_seconds_split = Math.round(sum(s.prs, (p) => p.ci.wall_seconds / (p.shared_with + 1)));
    s.totals.ci_runner_seconds_split = Math.round(sum(s.prs, (p) => p.ci.runner_seconds / (p.shared_with + 1)));
  }

  // Everything else in the window, so nothing is left out: harness changes, agent bookkeeping, reports.
  const groupOf = (p) => (storyPrs.has(p.number) ? 'stories' : ['session-record', 'report-bot'].includes(actorOf(p.head?.ref)) ? 'bookkeeping' : 'harness and other');
  const other = prs.filter((p) => !storyPrs.has(p.number)).map((p) => ({ ...entry(p.number), group: groupOf(p) }));
  const groups = {};
  for (const p of [...[...storyPrs].map((n) => ({ ...entry(n), group: 'stories' })), ...other]) {
    const g = (groups[p.group] ??= { prs: 0, merged: 0, ci_wall_seconds: 0, ci_runner_seconds: 0, agent_seconds: 0, sessions: 0, tokens_new: 0 });
    g.prs++;
    if (p.merged_at) g.merged++;
    g.ci_wall_seconds += p.ci.wall_seconds;
    g.ci_runner_seconds += p.ci.runner_seconds;
  }
  for (const s of sessions) {
    const n = sessionPr(s);
    const g = groups[n && storyPrs.has(n) || (s.requirement_ids ?? []).length ? 'stories' : 'agents with no story'] ??= { prs: 0, merged: 0, ci_wall_seconds: 0, ci_runner_seconds: 0, agent_seconds: 0, sessions: 0, tokens_new: 0 };
    g.sessions++;
    g.agent_seconds += secs(s.started_at, s.ended_at) ?? 0;
    g.tokens_new += (s.tokens?.input ?? 0) + (s.tokens?.cache_write ?? 0) + (s.tokens?.output ?? 0);
  }

  const workflows = {};
  for (const r of runs) {
    const w = (workflows[r.name] ??= { runs: 0, seconds: 0, by_event: {}, by_conclusion: {}, durations: [] });
    const s = secs(r.run_started_at ?? r.created_at, r.updated_at) ?? 0;
    w.runs++;
    w.seconds += s;
    w.by_event[r.event] = (w.by_event[r.event] ?? 0) + 1;
    w.by_conclusion[r.conclusion ?? r.status] = (w.by_conclusion[r.conclusion ?? r.status] ?? 0) + 1;
    if (r.conclusion !== 'skipped' && r.conclusion !== 'cancelled') w.durations.push(s);
  }
  for (const w of Object.values(workflows)) {
    const d = w.durations.sort((a, b) => a - b);
    w.median_seconds = d.length ? d[d.length >> 1] : null;
    w.max_seconds = d.length ? d[d.length - 1] : null;
    delete w.durations;
  }
  const nightly = runs
    .filter((r) => r.name === 'qa' && isNightly(r))
    .map((r) => runEntry(r, jobsByRun.get(r.id)))
    .sort((a, b) => String(a.started_at).localeCompare(String(b.started_at)));

  return {
    repo: input.repo ?? null,
    generated_at: new Date(input.now ?? Date.now()).toISOString(),
    since: input.since ?? null,
    stories,
    other_prs: other.sort((a, b) => String(b.opened_at).localeCompare(String(a.opened_at))),
    groups,
    workflows,
    nightly: nightly.map((n) => ({ ...n, canary_wall_seconds: nights.find((c) => Math.abs(Date.parse(c.at) - Date.parse(n.ended_at)) < 3 * 3600_000)?.wall_seconds ?? null })),
  };
}

// ---------------------------------------------------------------- collection (git + GitHub) ---

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 << 20 }).trim();
// Which PR brought each commit into the default branch: squash merges say "(#n)" in their own subject;
// for merge commits every commit on the merged side belongs to that PR.
let prOfCommit = null;
function commitPrMap() {
  if (prOfCommit) return prOfCommit;
  prOfCommit = new Map();
  const lines = git('log', '--first-parent', '--format=%H %P%x1f%s', 'HEAD').split('\n').filter(Boolean);
  for (const l of lines) {
    const [head, subject] = l.split('\x1f');
    const [sha, p1, p2] = head.split(' ');
    const pr = prFromSubject(subject);
    if (!pr) continue;
    prOfCommit.set(sha, pr);
    if (p2) for (const c of git('rev-list', `${p1}..${p2}`).split('\n').filter(Boolean)) if (!prOfCommit.has(c)) prOfCommit.set(c, pr);
  }
  return prOfCommit;
}
function commits(paths, extra = []) {
  if (!paths.length) return [];
  const map = commitPrMap();
  const out = git('log', '--reverse', '--format=%H%x1f%aI%x1f%s', ...extra, '--', ...paths);
  return out ? out.split('\n').map((l) => { const [sha, at, subject] = l.split('\x1f'); return { sha, at: new Date(at).toISOString(), subject: subject.slice(0, 140), pr: prFromSubject(subject) ?? map.get(sha) ?? null }; }) : [];
}
function walk(dir, re) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name), re) : re.test(e.name) ? [path.join(dir, e.name).split(path.sep).join('/')] : []));
}
function yamlField(text, k) {
  return text.match(new RegExp(`^${k}:\\s*(.+)$`, 'm'))?.[1]?.replace(/\s+#.*$/, '').trim().replace(/^['"]|['"]$/g, '') ?? null;
}

export function collectLinks(requirements) {
  const testFiles = walk('tests', /\.(ts|js|mjs)$/).map((f) => ({ file: f, text: fs.readFileSync(f, 'utf8') }));
  const escFiles = walk('escalations', /\.ya?ml$/).map((f) => ({ file: f, text: fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n') }));
  let inventory = [];
  try {
    inventory = JSON.parse(fs.readFileSync('inventory/tests.json', 'utf8')).tests ?? [];
  } catch {
    /* no inventory */
  }
  const links = {};
  const addPr = (L, n, why) => { if (n) (L.prs[n] ??= []).includes(why) || L.prs[n].push(why); };
  for (const r of requirements) {
    const L = (links[r.id] = { prs: {} });
    const tag = new RegExp('@' + r.id + '(?![\\w])');
    L.requirement_commits = commits([r.file], ['--follow']);
    L.requirement_commits.forEach((c) => addPr(L, c.pr, 'requirement'));
    L.test_files = testFiles.filter((t) => tag.test(t.text)).map((t) => {
      const c = commits([t.file]);
      c.forEach((x) => addPr(L, x.pr, 'tests'));
      return { file: t.file, tagged: (t.text.match(new RegExp('@' + r.id + '(?![\\w])', 'g')) ?? []).length, first_at: c[0]?.at ?? null, last_at: c[c.length - 1]?.at ?? null };
    });
    L.spec_files = walk('specs', new RegExp('^' + r.id + '\\b.*\\.md$')).map((f) => {
      const c = commits([f]);
      c.forEach((x) => addPr(L, x.pr, 'spec'));
      return { file: f, first_at: c[0]?.at ?? null };
    });
    commits(['inventory/tests.json'], ['-G', r.id + '([^0-9]|$)', '--extended-regexp']).forEach((c) => addPr(L, c.pr, 'inventory'));
    const inv = {};
    for (const t of inventory.filter((t) => t.requirement_id === r.id)) inv[t.status] = (inv[t.status] ?? 0) + 1;
    L.inventory = inv;
    L.escalations = escFiles.filter((e) => yamlField(e.text, 'requirement_id') === r.id).map((e) => {
      const c = commits([e.file]);
      c.forEach((x) => addPr(L, x.pr, 'escalation'));
      return { file: path.basename(e.file), type: yamlField(e.text, 'type'), status: yamlField(e.text, 'status'), raised: yamlField(e.text, 'raised'), opened_at: c[0]?.at ?? null, pr: c[0]?.pr ?? null };
    });
  }
  return links;
}

function repoName() {
  if (process.env.GITHUB_REPOSITORY) return process.env.GITHUB_REPOSITORY;
  const url = git('remote', 'get-url', 'origin');
  return url.replace(/\.git$/, '').match(/[:/]([^/:]+\/[^/]+)$/)[1];
}
function token() {
  if (process.env.GH_TOKEN || process.env.GITHUB_TOKEN) return process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  return execFileSync('gh', ['auth', 'token'], { encoding: 'utf8' }).trim();
}
async function api(repo, tok, p) {
  const r = await fetch(`https://api.github.com/repos/${repo}/${p}`, { headers: { Authorization: `Bearer ${tok}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } });
  if (!r.ok) throw new Error(`GitHub API ${p}: ${r.status}`);
  return r.json();
}
async function pages(repo, tok, p, key, max = 10) {
  const out = [];
  for (let page = 1; page <= max; page++) {
    const j = await api(repo, tok, `${p}${p.includes('?') ? '&' : '?'}per_page=100&page=${page}`);
    const items = key ? j[key] : j;
    out.push(...items);
    if (items.length < 100) break;
  }
  return out;
}

async function main() {
  const argv = process.argv.slice(2);
  const opt = (n, d) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : d);
  const out = opt('out', 'stories.json');
  const days = Number(opt('days', 30));
  const maxJobs = Number(opt('max-job-calls', 300));
  const now = Date.now();
  const since = new Date(now - days * DAY).toISOString();
  const repo = repoName();
  const tok = token();
  const requirements = loadRequirements();
  const links = collectLinks(requirements);
  const prs = (await pages(repo, tok, 'pulls?state=all&sort=created&direction=desc', null, 5)).filter((p) => p.created_at >= since);
  const runs = await pages(repo, tok, `actions/runs?created=>=${since.slice(0, 10)}`, 'workflow_runs', 15);
  const gapIssues = await pages(repo, tok, 'issues?labels=coverage-gap&state=all', null, 2);
  const sessions = readSessions(opt('sessions', 'agent-sessions'), { days, now });
  const scorecards = readScorecards(opt('scorecards', 'canary-cards'));

  // Job-level timings for the runs that matter most: story PRs' runs first, then the nightly canary.
  const pre = buildStories({ requirements, prs, runs, sessions, scorecards, gapIssues, links: structuredClone(links), now, since });
  const want = [
    ...pre.stories.flatMap((s) => s.prs.flatMap((p) => p.ci.runs.filter((r) => r.conclusion !== 'skipped' && r.conclusion !== 'cancelled').map((r) => r.id))),
    ...pre.nightly.map((n) => n.id),
    ...pre.other_prs.flatMap((p) => p.ci.runs.filter((r) => r.workflow === 'qa' && r.conclusion !== 'cancelled').map((r) => r.id)),
  ];
  const jobsByRun = new Map();
  for (const id of [...new Set(want)].slice(0, maxJobs)) {
    try {
      jobsByRun.set(id, (await api(repo, tok, `actions/runs/${id}/jobs?per_page=100`)).jobs);
    } catch (e) {
      console.error(`story-data: jobs of run ${id}: ${e.message}`);
    }
  }
  const data = buildStories({ repo, requirements, prs, runs, jobsByRun, sessions, scorecards, gapIssues, links, now, since });
  fs.writeFileSync(out, JSON.stringify(data));
  console.log(`story-data: ${out} (${data.stories.length} stories, ${prs.length} PRs, ${runs.length} CI runs, ${jobsByRun.size} with jobs, ${sessions.length} agent sessions, ${scorecards.length} scorecards)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(`story-data: ${e.message}`);
    process.exit(1);
  });
}
