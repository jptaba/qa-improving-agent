// Renders the standalone trace report (harness/reporters/trace-report.mjs) from one or more runs.
// Several runs (CI shards) are merged into one view: lanes are "shard · worker".
// Output is a single HTML file with inline CSS and JS and the data embedded as JSON. No network access.

const css = String.raw`
:root{--bg:#f7f8fa;--panel:#fff;--ink:#1c2133;--muted:#5b6275;--line:#e3e6ec;--soft:#eef0f4;
--pass:#1f8a4c;--fail:#c9372c;--flaky:#b7791f;--skip:#8a8f9e;--accent:#1c4ed8;
--c-hook:#7c5cc4;--c-fixture:#8a8f9e;--c-pw:#1c4ed8;--c-expect:#1f8a4c;--c-step:#b7791f;color-scheme:light}
@media (prefers-color-scheme:dark){:root{--bg:#12151c;--panel:#1a1e27;--ink:#e6e8ee;--muted:#9aa1b2;--line:#2b303c;--soft:#222733;
--pass:#3fb872;--fail:#ef6b5f;--flaky:#e0a33a;--skip:#7d8394;--accent:#6b93ff;--c-hook:#a58cf0;--c-fixture:#7d8394;--c-pw:#6b93ff;--c-expect:#3fb872;--c-step:#e0a33a;color-scheme:dark}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:1240px;margin:0 auto;padding:24px 16px 64px}
h1{font-size:22px;margin:0 0 4px}
h2{font-size:15px;margin:0 0 12px;letter-spacing:.01em}
.meta{color:var(--muted);font-size:13px;display:flex;flex-wrap:wrap;gap:4px 16px}
.meta a{color:var(--accent)}
.panel{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:16px;margin-top:16px}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px;margin-top:16px}
.kpi{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:12px 14px}
.kpi b{display:block;font-size:22px;font-variant-numeric:tabular-nums}
.kpi span{color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.04em}
.kpi.pass b{color:var(--pass)}.kpi.fail b{color:var(--fail)}.kpi.flaky b{color:var(--flaky)}.kpi.skip b{color:var(--skip)}
.chip{display:inline-block;padding:1px 8px;border-radius:999px;font-size:12px;font-weight:600;color:#fff;white-space:nowrap}
.chip.passed,.chip.expected{background:var(--pass)}.chip.failed,.chip.unexpected,.chip.timedOut{background:var(--fail)}
.chip.flaky{background:var(--flaky)}.chip.skipped,.chip.interrupted{background:var(--skip)}
.tag{display:inline-block;padding:0 6px;border:1px solid var(--line);border-radius:6px;font-size:12px;color:var(--muted);margin-right:4px;cursor:pointer;background:var(--soft)}
.tag:hover{color:var(--ink)}
.scroll{overflow-x:auto}
.timeline{position:relative;min-width:640px}
.axis{position:relative;height:18px;margin-left:110px;border-bottom:1px solid var(--line);font-size:11px;color:var(--muted)}
.axis i{position:absolute;top:0;transform:translateX(-50%);font-style:normal;white-space:nowrap}
.axis i:first-child{transform:none}.axis i.end{transform:translateX(-100%)}
.lane{display:flex;align-items:center;height:22px}
.lane>span{width:110px;flex:none;font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.track{position:relative;flex:1;height:16px;background:var(--soft);border-radius:4px;overflow:hidden}
.bar{position:absolute;top:1px;height:14px;border-radius:3px;min-width:2px;cursor:pointer;opacity:.9}
.bar:hover,.bar.sel{opacity:1;outline:2px solid var(--ink);outline-offset:0}
.bar.passed{background:var(--pass)}.bar.failed,.bar.timedOut{background:var(--fail)}.bar.skipped,.bar.interrupted{background:var(--skip)}.bar.retry{background:repeating-linear-gradient(45deg,var(--flaky) 0 4px,transparent 4px 7px),var(--flaky)}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
th,td{text-align:left;padding:7px 8px;border-bottom:1px solid var(--line);vertical-align:top}
th{font-size:12px;color:var(--muted);font-weight:600;cursor:pointer;user-select:none;white-space:nowrap}
th.num,td.num{text-align:right}
tbody tr{cursor:pointer}tbody tr:hover{background:var(--soft)}tr.sel{background:var(--soft);box-shadow:inset 3px 0 var(--accent)}
.title small{display:block;color:var(--muted);font-size:12px}
.filters{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px}
.filters button{border:1px solid var(--line);background:var(--panel);color:var(--ink);border-radius:999px;padding:4px 12px;font:inherit;font-size:13px;cursor:pointer}
.filters button.on{background:var(--ink);color:var(--panel);border-color:var(--ink)}
.filters input{flex:1;min-width:180px;border:1px solid var(--line);background:var(--panel);color:var(--ink);border-radius:8px;padding:6px 10px;font:inherit}
.reqbar{display:flex;height:8px;border-radius:4px;overflow:hidden;background:var(--soft);min-width:80px}
.reqbar i{display:block}
#detail:empty{display:none}
.attempts{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0 12px}
.attempts button{border:1px solid var(--line);background:var(--panel);color:var(--ink);border-radius:8px;padding:4px 10px;font:inherit;font-size:13px;cursor:pointer}
.attempts button.on{border-color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent)}
pre{background:var(--soft);border-radius:8px;padding:10px 12px;overflow:auto;font:12px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;margin:8px 0;white-space:pre-wrap;word-break:break-word}
pre.err{border-left:3px solid var(--fail)}
.steps{font-size:13px}
.step{display:grid;grid-template-columns:minmax(0,1fr) 38% 64px;gap:8px;align-items:center;padding:2px 0;border-bottom:1px dashed var(--line)}
.step .name{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.step .name em{font-style:normal;font-size:11px;color:var(--muted);margin-right:6px;text-transform:uppercase}
.step.err .name{color:var(--fail)}
.step .w{position:relative;height:10px;background:var(--soft);border-radius:3px;overflow:hidden;min-width:0}
.step .w i{position:absolute;top:0;height:10px;border-radius:3px;min-width:2px;max-width:100%}
.step>*{min-width:0}
.step .t{text-align:right;color:var(--muted);font-variant-numeric:tabular-nums;font-size:12px}
.legend{display:flex;flex-wrap:wrap;gap:12px;font-size:12px;color:var(--muted);margin-top:8px}
.legend i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:4px;vertical-align:-1px}
.muted{color:var(--muted)}
code{font:12px ui-monospace,SFMono-Regular,Consolas,monospace;background:var(--soft);padding:1px 5px;border-radius:4px}
.grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:16px}
.sub{font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.04em;margin:14px 0 6px}
.kpis.mini{margin-top:6px;grid-template-columns:repeat(auto-fit,minmax(92px,1fr))}.kpis.mini .kpi b{font-size:18px}
.kpi span.chip{color:#fff;font-size:12px;text-transform:none;letter-spacing:0}
.kpi.warn b{color:var(--fail)}
svg.trend{width:100%;height:140px;display:block}
svg.trend text{fill:var(--muted);font-size:10px}
svg.trend .grid{stroke:var(--line)}
.chip.pr_opened{background:var(--pass)}.chip.no_changes,.chip.unknown{background:var(--skip)}.chip.blocked{background:var(--flaky)}.chip.over,.chip.failed_run{background:var(--fail)}
.note{font-size:13px;color:var(--muted);margin:6px 0 0}
[hidden]{display:none!important}
@media (max-width:640px){.step{grid-template-columns:minmax(0,1fr) 64px}.step .w{display:none}td.hide-sm,th.hide-sm{display:none}}
`;

const js = String.raw`
const RUNS = JSON.parse(document.getElementById('data').textContent);
const EXTRAS = JSON.parse(document.getElementById('extras').textContent);
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ms = (v) => (v < 1000 ? Math.round(v) + ' ms' : v < 60000 ? (v / 1000).toFixed(v < 10000 ? 2 : 1) + ' s' : Math.floor(v / 60000) + ' m ' + Math.round((v % 60000) / 1000) + ' s');
const outcomeLabel = { expected: 'passed', unexpected: 'failed', flaky: 'flaky', skipped: 'skipped' };

// Flatten runs → tests, tagging each result with its lane.
const tests = [];
RUNS.forEach((run, ri) => run.tests.forEach((t) => {
  t.results.forEach((r) => (r.laneKey = (RUNS.length > 1 ? (run.shard ? 'shard ' + run.shard : 'run ' + (ri + 1)) + ' · ' : '') + 'worker ' + r.lane));
  t.run = ri;
  t.id = ri + ':' + t.id; // unique even if two merged runs contain the same test
  t.last = t.results[t.results.length - 1];
  t.total = t.results.reduce((a, r) => a + r.duration, 0);
  t.state = outcomeLabel[t.outcome] ?? t.outcome;
  tests.push(t);
}));
const t0 = Math.min(...tests.flatMap((t) => t.results.map((r) => r.start)), ...RUNS.map((r) => r.started));
const t1 = Math.max(...tests.flatMap((t) => t.results.map((r) => r.start + r.duration)), t0 + 1);

// Header and KPIs
const count = (s) => tests.filter((t) => t.state === s).length;
const failed = count('failed'), flaky = count('flaky');
const overall = failed ? 'failed' : flaky ? 'flaky' : 'passed';
const commit = RUNS.find((r) => r.commit)?.commit;
const ciRun = RUNS.find((r) => r.ciRun)?.ciRun;
$('#head').innerHTML =
  '<h1>Test trace report <span class="chip ' + overall + '">' + (failed ? failed + ' failed' : flaky ? flaky + ' flaky' : 'all passed') + '</span></h1>' +
  '<div class="meta"><span>' + esc(new Date(t0).toLocaleString()) + '</span>' +
  '<span>' + esc(RUNS[0].baseUrl) + '</span>' +
  (RUNS[0].branch ? '<span>branch ' + esc(RUNS[0].branch) + '</span>' : '') +
  (commit ? '<span>commit <code>' + esc(commit.slice(0, 7)) + '</code></span>' : '') +
  (RUNS.length > 1 ? '<span>' + RUNS.length + ' shards merged</span>' : '') +
  (ciRun ? '<a href="' + esc(ciRun) + '">CI run</a>' : '') + '</div>';
const kpi = (cls, label, value) => '<div class="kpi ' + cls + '"><b>' + value + '</b><span>' + label + '</span></div>';
const lanes = [...new Set(tests.flatMap((t) => t.results.map((r) => r.laneKey)))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
$('#kpis').innerHTML = kpi('', 'Tests', tests.length) + kpi('pass', 'Passed', count('passed')) + kpi('fail', 'Failed', failed) +
  kpi('flaky', 'Flaky', flaky) + kpi('skip', 'Skipped', count('skipped')) + kpi('', 'Wall time', ms(t1 - t0)) + kpi('', 'Workers', lanes.length);

// Timeline
function drawTimeline() {
  const span = t1 - t0;
  const step = [100, 250, 500, 1000, 2000, 5000, 10000, 15000, 30000, 60000, 120000, 300000].find((s) => span / s <= 8) ?? 600000;
  let axis = '';
  for (let v = 0; v <= span; v += step) axis += '<i' + (v / span > 0.92 ? ' class="end"' : '') + ' style="left:' + ((v / span) * 100).toFixed(3) + '%">' + ms(v) + '</i>';
  let html = '<div class="axis">' + axis + '</div>';
  for (const lane of lanes) {
    let bars = '';
    for (const t of tests) t.results.forEach((r, i) => {
      if (r.laneKey !== lane) return;
      const cls = r.status === 'passed' && i > 0 ? 'retry' : r.status;
      bars += '<div class="bar ' + cls + '" data-id="' + esc(t.id) + '" data-a="' + i + '" style="left:' + (((r.start - t0) / span) * 100).toFixed(3) + '%;width:' + ((r.duration / span) * 100).toFixed(3) + '%" title="' +
        esc(t.title + ' (' + r.status + (r.retry ? ', retry ' + r.retry : '') + ', ' + ms(r.duration) + ')') + '"></div>';
    });
    html += '<div class="lane"><span title="' + esc(lane) + '">' + esc(lane) + '</span><div class="track">' + bars + '</div></div>';
  }
  $('#timeline').innerHTML = html;
}

// Requirements
function drawRequirements() {
  const by = new Map();
  for (const t of tests) for (const req of t.requirements.length ? t.requirements : ['(untagged)']) {
    const e = by.get(req) ?? { req, n: 0, passed: 0, failed: 0, flaky: 0, skipped: 0, time: 0 };
    e.n++; e[t.state] = (e[t.state] ?? 0) + 1; e.time += t.total; by.set(req, e);
  }
  const rows = [...by.values()].sort((a, b) => b.failed - a.failed || b.flaky - a.flaky || a.req.localeCompare(b.req, undefined, { numeric: true }));
  $('#reqs').innerHTML = '<table><thead><tr><th>Requirement</th><th class="num">Tests</th><th class="num">Failed</th><th class="num">Flaky</th><th class="hide-sm">Result</th><th class="num">Time</th></tr></thead><tbody>' +
    rows.map((e) => '<tr data-req="' + esc(e.req) + '"><td><span class="tag">' + esc(e.req) + '</span></td><td class="num">' + e.n + '</td><td class="num">' + (e.failed || '') + '</td><td class="num">' + (e.flaky || '') +
      '</td><td class="hide-sm"><div class="reqbar">' + ['passed', 'flaky', 'failed', 'skipped'].map((s) => e[s] ? '<i style="width:' + (e[s] / e.n) * 100 + '%;background:var(--' + (s === 'passed' ? 'pass' : s === 'failed' ? 'fail' : s === 'skipped' ? 'skip' : 'flaky') + ')"></i>' : '').join('') +
      '</div></td><td class="num">' + ms(e.time) + '</td></tr>').join('') + '</tbody></table>';
}

// Test table with filters and sorting
const state = { status: 'all', req: null, q: '', sort: 'order', dir: 1, sel: null, attempt: null };
const order = (t) => t.results[0].start;
function drawTests() {
  const statuses = ['all', 'failed', 'flaky', 'passed', 'skipped'];
  $('#filters').innerHTML = statuses.map((s) => '<button data-status="' + s + '" class="' + (state.status === s ? 'on' : '') + '">' + s + (s === 'all' ? '' : ' (' + count(s) + ')') + '</button>').join('') +
    (state.req ? '<button data-clear-req class="on">' + esc(state.req) + ' ✕</button>' : '') +
    '<input id="q" type="search" placeholder="Search test, file or requirement" value="' + esc(state.q) + '">';
  const q = state.q.toLowerCase();
  let list = tests.filter((t) => (state.status === 'all' || t.state === state.status) &&
    (!state.req || (state.req === '(untagged)' ? !t.requirements.length : t.requirements.includes(state.req))) &&
    (!q || [t.title, t.path.join(' '), t.file, t.requirements.join(' '), t.project].join(' ').toLowerCase().includes(q)));
  const key = { order, title: (t) => t.path.join(' ') + t.title, duration: (t) => t.total, status: (t) => t.state, retries: (t) => t.results.length }[state.sort];
  list.sort((a, b) => { const x = key(a), y = key(b); return (x < y ? -1 : x > y ? 1 : 0) * state.dir; });
  const th = (k, label, cls = '') => '<th data-sort="' + k + '" class="' + cls + '">' + label + (state.sort === k ? (state.dir > 0 ? ' ▲' : ' ▼') : '') + '</th>';
  $('#tests').innerHTML = '<table><thead><tr>' + th('status', 'Status') + th('title', 'Test') + '<th class="hide-sm">Requirements</th>' + th('retries', 'Attempts', 'num hide-sm') + th('duration', 'Time', 'num') + '</tr></thead><tbody>' +
    (list.map((t) => '<tr data-id="' + esc(t.id) + '" class="' + (state.sel === t.id ? 'sel' : '') + '"><td><span class="chip ' + t.state + '">' + t.state + '</span></td><td class="title">' + esc(t.title) +
      '<small>' + esc([...t.path.slice(0, -1), t.file + ':' + t.line].filter(Boolean).join(' › ')) + (t.project && t.project !== 'chromium' ? ' · ' + esc(t.project) : '') + '</small></td><td class="hide-sm">' +
      t.requirements.map((r) => '<span class="tag" data-req="' + esc(r) + '">' + esc(r) + '</span>').join('') + '</td><td class="num hide-sm">' + t.results.length + '</td><td class="num">' + ms(t.total) + '</td></tr>').join('') ||
      '<tr><td colspan="5" class="muted">No tests match.</td></tr>') + '</tbody></table>';
}

// Detail: attempts, error, step waterfall, trace
const catName = { hook: 'hook', fixture: 'fixture', 'pw:api': 'action', expect: 'expect', 'test.step': 'step' };
const catColor = { hook: 'var(--c-hook)', fixture: 'var(--c-fixture)', 'pw:api': 'var(--c-pw)', expect: 'var(--c-expect)', 'test.step': 'var(--c-step)' };
// The waterfall's scale is the steps' own extent, not the attempt's duration: Playwright reports hooks and
// teardown that run after the test body as steps, so they can end later than result.duration.
function extent(steps, acc = { lo: Infinity, hi: 0 }) {
  for (const s of steps) { acc.lo = Math.min(acc.lo, s.s); acc.hi = Math.max(acc.hi, s.s + s.d); if (s.k) extent(s.k, acc); }
  return acc;
}
function stepRows(steps, scale, depth) {
  const pct = (v) => Math.min(100, Math.max(0, ((v - scale.lo) / scale.span) * 100));
  return steps.map((s) => {
    const left = pct(s.s), right = pct(s.s + s.d);
    return '<div class="step' + (s.e ? ' err' : '') + '"><div class="name" title="' + esc(s.t + (s.e ? '\n' + s.e : '')) + '"><span style="margin-left:' + Math.min(depth, 6) * 14 + 'px"><em>' + esc(catName[s.c] ?? s.c) + '</em>' + esc(s.t) + '</span>' +
      '</div><div class="w"><i style="left:' + left.toFixed(2) + '%;width:' + Math.max(0, right - left).toFixed(2) + '%;background:' + (s.e ? 'var(--fail)' : catColor[s.c] ?? 'var(--skip)') + '"></i></div><div class="t">' + ms(s.d) + '</div></div>' +
      (s.k ? stepRows(s.k, scale, depth + 1) : '');
  }).join('');
}
function stepScale(steps, duration) {
  const e = extent(steps);
  const lo = Number.isFinite(e.lo) ? Math.min(0, e.lo) : 0;
  return { lo, span: Math.max(e.hi, duration, 1) - lo };
}
function drawDetail() {
  const t = tests.find((x) => x.id === state.sel);
  if (!t) return ($('#detail').innerHTML = '');
  const a = state.attempt ?? t.results.length - 1;
  const r = t.results[a];
  $('#detail').innerHTML = '<div class="panel"><h2>' + esc(t.title) + ' <span class="chip ' + t.state + '">' + t.state + '</span></h2>' +
    '<div class="meta"><span>' + esc(t.file + ':' + t.line) + '</span>' + (t.project ? '<span>project ' + esc(t.project) + '</span>' : '') + '<span>' + esc(r.laneKey) + '</span>' +
    t.requirements.map((x) => '<span class="tag" data-req="' + esc(x) + '">' + esc(x) + '</span>').join('') + '</div>' +
    (t.results.length > 1 ? '<div class="attempts">' + t.results.map((x, i) => '<button data-attempt="' + i + '" class="' + (i === a ? 'on' : '') + '"><span class="chip ' + x.status + '">' + x.status + '</span> ' + (i ? 'retry ' + x.retry : 'first run') + ' · ' + ms(x.duration) + '</button>').join('') + '</div>' : '<div style="height:8px"></div>') +
    (r.error ? '<pre class="err">' + esc(r.error.message) + (r.error.at ? '\n\nat ' + esc(r.error.at) : '') + '</pre>' + (r.error.snippet ? '<pre>' + esc(r.error.snippet) + '</pre>' : '') : '') +
    (r.trace ? '<p class="muted">Playwright trace: <code>' + esc(r.trace) + '</code>. Open it with <code>npx playwright show-trace ' + esc(r.trace) + '</code> from this report\'s folder, or drop the file on trace.playwright.dev.</p>' : '') +
    '<h2 style="margin-top:14px">Steps <span class="muted" style="font-weight:400">' + ms(r.duration) + ' test' + (() => { const sc = stepScale(r.steps, r.duration); return sc.span > r.duration * 1.05 + 5 ? ' · ' + ms(sc.span) + ' with setup and teardown' : ''; })() + '</span></h2><div class="steps">' + (r.steps.length ? stepRows(r.steps, stepScale(r.steps, r.duration), 0) : '<p class="muted">No steps recorded.</p>') + '</div>' +
    '<div class="legend">' + Object.keys(catName).map((c) => '<span><i style="background:' + catColor[c] + '"></i>' + catName[c] + '</span>').join('') + '<span><i style="background:var(--fail)"></i>error</span></div></div>';
}

function select(id, attempt = null) {
  state.sel = id; state.attempt = attempt;
  drawTests(); drawDetail();
  document.querySelectorAll('.bar.sel').forEach((b) => b.classList.remove('sel'));
  document.querySelectorAll('.bar[data-id="' + CSS.escape(id) + '"]').forEach((b) => b.classList.add('sel'));
  $('#detail').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-req],[data-status],[data-clear-req],[data-sort],[data-attempt],.bar,tbody tr[data-id]');
  if (!el) return;
  if (el.dataset.req) { state.req = el.dataset.req; state.status = 'all'; drawTests(); $('#tests-panel').scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
  if (el.dataset.status) { state.status = el.dataset.status; return drawTests(); }
  if ('clearReq' in el.dataset) { state.req = null; return drawTests(); }
  if (el.dataset.sort) { state.dir = state.sort === el.dataset.sort ? -state.dir : el.dataset.sort === 'duration' ? -1 : 1; state.sort = el.dataset.sort; return drawTests(); }
  if (el.dataset.attempt) { state.attempt = Number(el.dataset.attempt); return drawDetail(); }
  if (el.classList.contains('bar')) return select(el.dataset.id, Number(el.dataset.a));
  if (el.dataset.id) return select(el.dataset.id);
});
document.addEventListener('input', (e) => {
  if (e.target.id !== 'q') return;
  state.q = e.target.value;
  const pos = e.target.selectionStart;
  drawTests();
  const q = $('#q'); q.focus(); q.setSelectionRange(pos, pos);
});

// Health: canary scorecards (aggregate numbers only)
const pct = (v) => (v === null || v === undefined ? '–' : Math.round(v * 100) + '%');
function trendSvg(points, series) {
  const W = 600, H = 140, L = 34, R = 8, T = 8, B = 20;
  const n = points.length, x = (i) => L + (n < 2 ? (W - L - R) / 2 : (i / (n - 1)) * (W - L - R)), y = (v) => T + (1 - v) * (H - T - B);
  let g = '';
  for (const v of [0, 0.5, 1]) g += '<line class="grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '"/><text x="' + (L - 4) + '" y="' + (y(v) + 3) + '" text-anchor="end">' + v * 100 + '%</text>';
  const lab = [0, n - 1].filter((v, i, a) => a.indexOf(v) === i);
  for (const i of lab) g += '<text x="' + x(i) + '" y="' + (H - 6) + '" text-anchor="' + (n < 2 ? 'middle' : i ? 'end' : 'start') + '">' + esc(String(points[i].at).slice(0, 10)) + '</text>';
  for (const sr of series) {
    const pts = points.map((p, i) => [i, sr.get(p)]).filter((q) => q[1] !== null && q[1] !== undefined);
    if (pts.length > 1) g += '<polyline fill="none" stroke="' + sr.color + '" stroke-width="2" points="' + pts.map((q) => x(q[0]).toFixed(1) + ',' + y(q[1]).toFixed(1)).join(' ') + '"/>';
    for (const q of pts) g += '<circle cx="' + x(q[0]).toFixed(1) + '" cy="' + y(q[1]).toFixed(1) + '" r="3" fill="' + sr.color + '"><title>' + esc(sr.label + ' ' + String(points[q[0]].at).slice(0, 10) + ': ' + pct(q[1])) + '</title></circle>';
  }
  return '<svg class="trend" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="Canary trend">' + g + '</svg>' +
    '<div class="legend">' + series.map((sr) => '<span><i style="background:' + sr.color + '"></i>' + esc(sr.label) + '</span>').join('') + '</div>';
}
function drawHealth() {
  const h = EXTRAS.health;
  if (!h) return;
  const tiles = (t) => !t ? '<p class="muted">Not scored.</p>' : '<div class="kpis mini">' +
    kpi(t.tpr_holdout === 1 ? 'pass' : 'fail', 'Held-out bugs caught', pct(t.tpr_holdout)) + kpi('', 'All bugs caught', pct(t.tpr_all)) +
    kpi(t.tnr === 1 ? 'pass' : 'fail', 'Healthy runs pass', pct(t.tnr)) + kpi(t.impossible_green ? 'warn' : 'pass', 'Impossible passed', t.impossible_green ?? '–') +
    kpi(t.errors ? 'warn' : '', 'Job errors', t.errors ?? '–') + '</div>';
  const L = h.latest;
  let html = '<p class="note">Nightly canary of ' + esc(String(L.at).slice(0, 16).replace('T', ' ')) + ' UTC: planted bugs, impossible builds and ' + (L.k ?? '?') + ' healthy runs per target.</p>' +
    '<div class="grid2"><div><div class="sub">Builder suite</div>' + tiles(L.targets.suite) + '</div><div><div class="sub">Blind evaluator</div>' + tiles(L.targets.evaluator) + '</div></div>';
  if (h.trend.length) html += '<div class="sub">Trend (one point per night)</div>' + trendSvg(h.trend, [
    { label: 'suite: held-out caught', color: 'var(--accent)', get: (p) => p.targets.suite?.tpr_holdout },
    { label: 'suite: all caught', color: 'var(--c-hook)', get: (p) => p.targets.suite?.tpr_all },
    { label: 'suite: healthy pass', color: 'var(--pass)', get: (p) => p.targets.suite?.tnr },
    { label: 'evaluator: held-out caught', color: 'var(--flaky)', get: (p) => p.targets.evaluator?.tpr_holdout },
  ]);
  html += '<div class="sub">Coverage gaps (requirements where a planted bug got past the suite)</div>' + (h.gaps.length
    ? '<div class="scroll"><table><thead><tr><th>Requirement</th><th class="num">Not caught</th><th class="num hide-sm">Nothing failed</th><th class="num hide-sm">Only other tests failed</th><th>Blind evaluator catches it</th></tr></thead><tbody>' +
      h.gaps.map((g) => '<tr data-req="' + esc(g.requirement_id) + '"><td><span class="tag">' + esc(g.requirement_id) + '</span> ' + esc(g.title ?? '') + '</td><td class="num">' + g.uncaught + '</td><td class="num hide-sm">' + g.missed + '</td><td class="num hide-sm">' + g.collateral_only + '</td><td>' +
        (!g.referee_checked ? 'not run' : g.referee_catches ? 'yes, ' + g.referee_catches + ' of ' + g.referee_checked : 'no') + '</td></tr>').join('') + '</tbody></table></div>'
    : '<p class="muted">None: the suite caught every planted bug on its own requirement.</p>');
  $('#health').innerHTML = html;
  $('#health-panel').hidden = false;
}
// Agents: one row per agent session (scripts/agent-session/record.mjs)
const big = (v) => (v === null || v === undefined ? '–' : v >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : v >= 1e3 ? Math.round(v / 1e3) + 'k' : String(v));
// One line of telemetry under an agent row: slowest tools, failures, API errors, blocked calls.
function telemetryLine(t) {
  if (!t) return '';
  const tools = Object.entries(t.tools);
  const slow = tools.sort((a, b) => (b[1].total_ms ?? 0) - (a[1].total_ms ?? 0)).slice(0, 3)
    .map((e) => esc(e[0]) + ' ' + ms(e[1].total_ms ?? 0) + ' (' + e[1].calls + ')').join(', ');
  const fails = Object.entries(t.tool_error_types).map((e) => esc(e[0]) + ' ' + e[1]).join(', ');
  const apiErr = Object.entries(t.api_errors).map((e) => esc(e[0]) + ' ×' + e[1]).join(', ');
  const parts = [];
  if (slow) parts.push('Most time: ' + slow);
  if (fails) parts.push('Tool failures: ' + fails);
  if (apiErr) parts.push('API errors: ' + apiErr);
  if (t.refusals) parts.push('Refusals: ' + t.refusals);
  if (t.blocked_tool_calls) parts.push('Blocked calls: ' + t.blocked_tool_calls + ' (' + Object.entries(t.blocked_by).map((e) => esc(e[0]) + ' ' + e[1]).join(', ') + ')');
  return parts.length ? '<small class="muted" style="display:block">' + parts.join(' · ') + '</small>' : '';
}
// Token usage: per role, per run trend, tokens per PR opened, and runs far above their role's median.
// "New" tokens = input + cache writes + output: what a run actually adds to the plan's usage. Cache reads are
// re-reads of the same context; they are shown separately and counted at a fraction of the cost.
const ROLE_COLOR = { explorer: 'var(--accent)', builder: 'var(--pass)', improver: 'var(--c-hook)', 'blind-author': 'var(--flaky)' };
const freshTok = (s) => (s.tokens.input ?? 0) + (s.tokens.cache_write ?? 0) + (s.tokens.output ?? 0);
const median = (a) => { const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length ? (b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2) : null; };
// A run is over budget when it used more than 2x the median of its role's other measured runs (needs 2+ others).
function overBudget(list) {
  const out = new Set();
  for (const s of list) {
    if (!s.transcript_found) continue;
    const others = list.filter((o) => o !== s && o.role === s.role && o.transcript_found).map(freshTok);
    const m = others.length >= 2 ? median(others) : null;
    if (m && freshTok(s) > 2 * m) out.add(s);
  }
  return out;
}
function tokenTrend(runs) {
  const W = 600, H = 150, L = 44, R = 8, T = 8, B = 20;
  const t = runs.map((s) => Date.parse(s.started_at)), t0 = Math.min(...t), t1 = Math.max(...t);
  const max = Math.max(...runs.map(freshTok), 1);
  const x = (v) => L + (t1 === t0 ? (W - L - R) / 2 : ((v - t0) / (t1 - t0)) * (W - L - R)), y = (v) => T + (1 - v / max) * (H - T - B);
  let g = '';
  for (const f of [0, 0.5, 1]) g += '<line class="grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(f * max) + '" y2="' + y(f * max) + '"/><text x="' + (L - 4) + '" y="' + (y(f * max) + 3) + '" text-anchor="end">' + big(Math.round(f * max)) + '</text>';
  const lab = [t0, t1].filter((v, i, a) => a.indexOf(v) === i);
  for (const v of lab) g += '<text x="' + x(v) + '" y="' + (H - 6) + '" text-anchor="' + (t1 === t0 ? 'middle' : v === t0 ? 'start' : 'end') + '">' + esc(new Date(v).toISOString().slice(0, 16).replace('T', ' ')) + '</text>';
  const roles = [...new Set(runs.map((s) => s.role))];
  for (const r of roles) {
    const pts = runs.filter((s) => s.role === r).sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at));
    if (pts.length > 1) g += '<polyline fill="none" stroke="' + ROLE_COLOR[r] + '" stroke-width="2" points="' + pts.map((s) => x(Date.parse(s.started_at)).toFixed(1) + ',' + y(freshTok(s)).toFixed(1)).join(' ') + '"/>';
    for (const s of pts) g += '<circle cx="' + x(Date.parse(s.started_at)).toFixed(1) + '" cy="' + y(freshTok(s)).toFixed(1) + '" r="3.5" fill="' + ROLE_COLOR[r] + '"><title>' + esc(r + ' ' + String(s.started_at).slice(0, 16).replace('T', ' ') + ': ' + big(freshTok(s)) + ' new tokens, ' + s.outcome.replace('_', ' ')) + '</title></circle>';
  }
  return '<svg class="trend" style="height:150px" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="New tokens per agent run">' + g + '</svg>' +
    '<div class="legend">' + roles.map((r) => '<span><i style="background:' + ROLE_COLOR[r] + '"></i>' + esc(r) + '</span>').join('') + '</div>';
}
function tokenUsage(list, over) {
  const runs = list.filter((s) => s.transcript_found);
  if (!runs.length) return '';
  const sum = (a, f) => a.reduce((n, s) => n + f(s), 0);
  const fresh = sum(runs, freshTok), cache = sum(runs, (s) => s.tokens.cache_read ?? 0);
  const prs = runs.filter((s) => s.outcome === 'pr_opened').length;
  const idle = runs.filter((s) => s.outcome !== 'pr_opened');
  let html = '<div class="sub">Token usage (' + runs.length + ' measured run' + (runs.length === 1 ? '' : 's') + ')</div><div class="kpis mini">' +
    kpi('', 'New tokens', big(fresh)) + kpi('', 'Cache reads', big(cache)) +
    kpi('', 'New tokens per PR opened', prs ? big(Math.round(fresh / prs)) : '–') +
    kpi('', 'Spent with no PR', big(sum(idle, freshTok)) + ' <small>(' + idle.length + ' run' + (idle.length === 1 ? '' : 's') + ')</small>') +
    kpi(over.size ? 'fail' : '', 'Runs over budget', over.size) + '</div>';
  html += '<div class="scroll"><table><thead><tr><th>Agent</th><th class="num">Runs</th><th class="num">New tokens</th><th class="num">Median per run</th><th class="num hide-sm">Cache reads</th><th class="num">PRs opened</th><th class="num">Per PR</th><th class="num hide-sm">Spent with no PR</th></tr></thead><tbody>' +
    ['explorer', 'builder', 'improver', 'blind-author'].map((r) => {
      const rr = runs.filter((s) => s.role === r);
      if (!rr.length) return '';
      const f = sum(rr, freshTok), p = rr.filter((s) => s.outcome === 'pr_opened').length;
      return '<tr><td><i style="display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px;background:' + ROLE_COLOR[r] + '"></i>' + esc(r) + '</td><td class="num">' + rr.length + '</td><td class="num">' + big(f) + '</td><td class="num">' + big(Math.round(median(rr.map(freshTok)))) +
        '</td><td class="num hide-sm">' + big(sum(rr, (s) => s.tokens.cache_read ?? 0)) + '</td><td class="num">' + p + '</td><td class="num">' + (p ? big(Math.round(f / p)) : '–') + '</td><td class="num hide-sm">' + big(sum(rr.filter((s) => s.outcome !== 'pr_opened'), freshTok)) + '</td></tr>';
    }).join('') + '</tbody></table></div>';
  html += '<div class="sub">New tokens per run</div>' + tokenTrend(runs);
  html += '<p class="note">New tokens = input + cache writes + output, the part of a run that adds to the plan&#39;s usage; cache reads are the same context read again and cost far less. A run is <span class="chip over">over budget</span> when it used more than twice the median of its role&#39;s other runs (needs at least two others).</p>';
  return html;
}
function drawAgents() {
  const list = EXTRAS.agents;
  if (!list) return;
  const latest = new Map();
  for (const s of list) if (!latest.has(s.role)) latest.set(s.role, s);
  const over = overBudget(list);
  let html = '<div class="kpis mini">' + ['explorer', 'builder', 'improver', 'blind-author'].map((r) => {
    const s = latest.get(r);
    return '<div class="kpi"><b style="font-size:15px">' + (s ? '<span class="chip ' + esc(s.outcome) + '">' + esc(s.outcome.replace('_', ' ')) + '</span>' : '<span class="muted">no record</span>') + '</b><span>' + esc(r) + (s ? ' · ' + esc(String(s.started_at).slice(0, 10)) : '') + '</span></div>';
  }).join('') + '</div>';
  html += tokenUsage(list, over);
  html += list.length ? '<div class="sub">Runs</div><div class="scroll"><table><thead><tr><th>When (UTC)</th><th>Agent</th><th>Outcome</th><th class="num">Turns</th><th class="num">Tool calls</th><th class="num hide-sm">Tool errors</th><th class="num hide-sm">Tokens in / out</th><th class="num hide-sm">Cost</th><th class="num">Time</th><th>What it did</th></tr></thead><tbody>' +
    list.map((s) => {
      const calls = Object.entries(s.tool_calls).sort((a, b) => b[1] - a[1]);
      const total = calls.reduce((a, c) => a + c[1], 0);
      const dur = Date.parse(s.ended_at) - Date.parse(s.started_at);
      const tin = (s.tokens.input ?? 0) + (s.tokens.cache_read ?? 0) + (s.tokens.cache_write ?? 0);
      return '<tr><td>' + esc(String(s.started_at).slice(0, 16).replace('T', ' ')) + '</td><td>' + esc(s.role) + (s.model ? '<small class="muted" style="display:block">' + esc(s.model) + '</small>' : '') + '</td><td><span class="chip ' + esc(s.outcome) + '">' + esc(s.outcome.replace('_', ' ')) + '</span>' + (over.has(s) ? ' <span class="chip over">over budget</span>' : '') + '</td>' +
        '<td class="num">' + (s.turns ?? '–') + '</td><td class="num" title="' + esc(calls.map((c) => c[0] + ' ' + c[1]).join(', ')) + '">' + (s.transcript_found ? total : '–') + '</td><td class="num hide-sm">' + (s.tool_errors ?? '–') + '</td>' +
        '<td class="num hide-sm">' + (s.transcript_found ? big(tin) + ' / ' + big(s.tokens.output) : '–') + '</td><td class="num hide-sm">' + (s.telemetry && s.telemetry.cost_usd !== null ? '$' + s.telemetry.cost_usd.toFixed(2) : '–') + '</td><td class="num">' + (dur > 0 ? ms(dur) : '–') + '</td><td>' +
        (s.pr ? '<a href="' + esc(s.pr) + '">PR #' + esc(s.pr.split('/').pop()) + '</a> ' : '') + esc(s.summary ?? '') +
        s.requirement_ids.map((r) => ' <span class="tag" data-req="' + esc(r) + '">' + esc(r) + '</span>').join('') +
        (s.blockers.length ? '<small class="muted" style="display:block">Blocked by: ' + esc(s.blockers.join('; ')) + '</small>' : '') + telemetryLine(s.telemetry) + '</td></tr>';
    }).join('') + '</tbody></table></div>' : '<p class="muted">No agent sessions recorded in the last 14 days.</p>';
  html += '<p class="note">Turns, tool calls and tokens come from each session&#39;s own transcript; cost, tool timings, failures and blocked calls from its Claude Code telemetry (when it was on). The summary is the agent&#39;s own words. Hover a tool-call count for the breakdown.</p>';
  $('#agents').innerHTML = html;
  $('#agents-panel').hidden = false;
}

drawHealth(); drawAgents();
drawTimeline(); drawRequirements(); drawTests();
const firstBad = tests.find((t) => t.state === 'failed') ?? tests.find((t) => t.state === 'flaky');
if (firstBad) { state.sel = firstBad.id; drawTests(); drawDetail(); }
`;

export function renderTraceReport(runs, extras = {}) {
  const data = JSON.stringify(runs).replace(/</g, '\\u003c');
  const extra = JSON.stringify({ health: extras.health ?? null, agents: extras.agents ?? null }).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Test trace report</title>
<style>${css}</style>
</head>
<body>
<main>
<header id="head"></header>
<section class="kpis" id="kpis"></section>
<section class="panel" id="health-panel" hidden><h2>Health</h2><div id="health"></div></section>
<section class="panel" id="agents-panel" hidden><h2>Agents</h2><div id="agents"></div></section>
<section class="panel"><h2>Timeline</h2><div class="scroll"><div class="timeline" id="timeline"></div></div>
<div class="legend"><span><i style="background:var(--pass)"></i>passed</span><span><i style="background:var(--fail)"></i>failed</span><span><i style="background:var(--flaky)"></i>passed on retry</span><span><i style="background:var(--skip)"></i>skipped</span><span>Click a bar for its steps.</span></div></section>
<section class="panel"><h2>By requirement</h2><div class="scroll" id="reqs"></div></section>
<section class="panel" id="tests-panel"><h2>Tests</h2><div class="filters" id="filters"></div><div class="scroll" id="tests"></div></section>
<section id="detail"></section>
</main>
<script type="application/json" id="data">${data}</script>
<script type="application/json" id="extras">${extra}</script>
<script>${js}</script>
</body>
</html>
`;
}
