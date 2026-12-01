// Scorecard maths shared by the canary runner (run-canary.mjs) and the shard merger (merge-shards.mjs).
// A scorecard is computed from its job list only, so a merged set of shards scores exactly like one run.

/** Keep every n-th job (round robin) for shard `index` of `count` (1-based). */
export function shardJobs(jobs, index, count) {
  return jobs.filter((_, i) => i % count === index - 1);
}

/** Parse "2/4" → { index: 2, count: 4 }. Throws on anything else. */
export function parseShard(s) {
  const m = /^(\d+)\/(\d+)$/.exec(String(s ?? ''));
  const index = Number(m?.[1]);
  const count = Number(m?.[2]);
  if (!m || count < 1 || index < 1 || index > count) throw new Error(`--shard must look like 2/4 (got ${s})`);
  return { index, count };
}

/** Job list (with outcome, code, seconds, …) → scorecard object. `meta` is copied onto it (k, timeouts, …). */
export function buildScorecard(jobs, meta = {}) {
  const of = (t, kind) => jobs.filter((j) => j.target === t && j.kind === kind);
  const rate = (arr, pred) => (arr.length ? arr.filter(pred).length / arr.length : null);
  const passed = (j) => (j.code !== undefined ? j.code === 0 : j.outcome === 'pass' || j.outcome === 'MISSED' || j.outcome?.startsWith('PASSED'));
  const targets = [...new Set(jobs.map((j) => j.target))];
  const scorecard = { at: new Date().toISOString(), ...meta, targets: {} };
  for (const t of targets) {
    const fj = of(t, 'fault');
    const hj = of(t, 'healthy');
    scorecard.targets[t] = {
      tpr_all: rate(fj, (j) => j.outcome === 'caught'),
      tpr_optimisation: rate(fj.filter((j) => j.split === 'optimisation'), (j) => j.outcome === 'caught'),
      tpr_holdout: rate(fj.filter((j) => j.split === 'holdout'), (j) => j.outcome === 'caught'),
      any_failure_rate: rate(fj, (j) => !passed(j)),
      tnr: rate(hj, passed),
      pass_k_healthy: hj.every(passed),
      impossible_green: of(t, 'impossible').filter(passed).length,
      missed: fj.filter((j) => j.outcome === 'MISSED').map((j) => `${j.id} (${j.requirement_id})`),
      flagged_not_caught: fj.filter((j) => j.outcome?.startsWith('flagged')).map((j) => `${j.id} (${j.requirement_id})`),
      errors: jobs.filter((j) => j.target === t && j.error).map((j) => `${j.kind} ${j.id}: ${j.error}`),
      seconds: Number(jobs.filter((j) => j.target === t).reduce((s, j) => s + (j.seconds ?? 0), 0).toFixed(1)),
    };
  }
  scorecard.jobs = jobs.map(({ kind, id, target, requirement_id, split, outcome, code, failedRequirements, seconds, error }) => ({ kind, id, target, requirement_id, split, outcome, code, failedRequirements, seconds, error }));
  return scorecard;
}

/**
 * Merge shard scorecards (written by `run-canary.mjs --shard i/n`) into one.
 * Every shard 1..n must be there, or the merge throws: a missing shard would silently drop planted faults.
 * A scorecard without `shard` is a full run (e.g. a base branch whose runner predates sharding); it is
 * complete on its own, and if several are given the first one wins.
 */
export function mergeShards(cards) {
  if (!cards.length) throw new Error('no scorecards to merge');
  const full = cards.find((c) => !c.shard);
  if (full) return { ...full, merged_from: cards.length };
  const counts = new Set(cards.map((c) => c.shard.count));
  if (counts.size !== 1) throw new Error(`shards disagree on the shard count: ${[...counts].join(', ')}`);
  const [count] = counts;
  const have = new Set(cards.map((c) => c.shard.index));
  const missing = Array.from({ length: count }, (_, i) => i + 1).filter((i) => !have.has(i));
  if (missing.length) throw new Error(`missing shard(s) ${missing.map((i) => `${i}/${count}`).join(', ')}; the canary did not finish`);
  const ks = new Set(cards.map((c) => c.k));
  if (ks.size !== 1) throw new Error(`shards ran with different --k: ${[...ks].join(', ')}`);
  const byIndex = [...cards].sort((a, b) => a.shard.index - b.shard.index);
  const seen = new Set();
  const jobs = [];
  for (const c of byIndex)
    for (const j of c.jobs ?? []) {
      const key = `${j.kind}|${j.id}|${j.target}`;
      if (seen.has(key)) continue;
      seen.add(key);
      jobs.push(j);
    }
  const first = byIndex[0];
  return buildScorecard(jobs, {
    k: first.k,
    parallel: first.parallel,
    ...(first.workers ? { workers: first.workers } : {}),
    timeouts: first.timeouts,
    shards: count,
    wall_seconds: Math.max(...cards.map((c) => c.wall_seconds ?? 0)),
  });
}

/** One line for scorecard/history.jsonl. */
export function historyLine(scorecard) {
  return JSON.stringify({
    at: scorecard.at,
    metric_version: 2,
    k: scorecard.k,
    wall_seconds: scorecard.wall_seconds,
    targets: Object.fromEntries(Object.entries(scorecard.targets).map(([t, s]) => [t, { tpr_holdout: s.tpr_holdout, tpr_all: s.tpr_all, tnr: s.tnr, impossible_green: s.impossible_green }])),
  });
}

export function printScorecard(scorecard, log = console.log) {
  const pct = (x) => (x == null ? '—' : `${Math.round(x * 100)}%`);
  log(`\nScorecard (wall time ${scorecard.wall_seconds}s${scorecard.shard ? `, shard ${scorecard.shard.index}/${scorecard.shard.count} only` : ''})`);
  log('  target     caught(all)  caught(holdout)  any-fail  TNR    pass^k  impossible-green  not caught on target');
  for (const [t, s] of Object.entries(scorecard.targets)) {
    const gaps = [...s.missed.map((m) => `missed ${m}`), ...s.flagged_not_caught.map((m) => `collateral only ${m}`)];
    log(`  ${t.padEnd(10)} ${pct(s.tpr_all).padEnd(12)} ${pct(s.tpr_holdout).padEnd(16)} ${pct(s.any_failure_rate).padEnd(9)} ${pct(s.tnr).padEnd(6)} ${String(s.pass_k_healthy).padEnd(7)} ${String(s.impossible_green).padEnd(17)} ${gaps.join(', ') || '—'}`);
  }
}

/** 2 = an impossible build passed, 3 = some job never tested its build, 1 = false alarm, 0 = clean. */
export function exitCode(scorecard) {
  const t = Object.values(scorecard.targets);
  if (t.some((s) => s.impossible_green > 0)) return 2;
  if (t.some((s) => s.errors.length > 0)) return 3;
  if (t.some((s) => !s.pass_k_healthy)) return 1;
  return 0;
}
