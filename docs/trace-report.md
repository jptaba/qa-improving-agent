# Trace report (standalone HTML)

Every Playwright run writes `reports/trace-report.html`. It is a single file with no network access and no backend, so you can open it in any browser, attach it to a ticket, or keep it as a CI artifact. It does the job of a trace dashboard for this project. The OpenTelemetry exporter (`harness/reporters/otel-reporter.mjs`) is still there for when a real trace backend exists.

## What it shows
- **Summary:** pass, fail, flaky and skipped counts, wall time, workers, branch, commit, and a link to the CI run.
- **Timeline:** one lane per worker, with one bar per test attempt. Retries that passed are striped. Click a bar to see its steps.
- **By requirement:** tests, failures, flaky tests and time per `REQ-*` tag. Click a requirement to filter the test list.
- **Tests:** filter by status, search, and sort by time or attempts.
- **Health** (nightly report only): the latest canary scorecard for the builder suite and the blind evaluator
  (held-out and all planted bugs caught, healthy pass rate, impossible builds passed, job errors), a trend chart with
  one point per night, and the coverage gaps per requirement. Numbers only: no fault ids, splits or fault descriptions.
- **Agents** (nightly report only): the last 14 days of cloud-agent runs from `agent-sessions/`: outcome, model,
  turns, tool calls (hover for the breakdown), tool errors, tokens, cost, a token-usage block (new tokens = input + cache writes + output per role, a per-run chart, new tokens per PR opened, tokens spent on runs that opened no PR, and runs flagged over budget at more than 2x their role's median), time, PR link and the agent's one-line summary,
  plus a line from Claude Code's own telemetry when it was on: where the time went per tool, tool failures by type,
  API errors and blocked tool calls (see `agent-sessions/README.md`).
- **Stories** (nightly report only, from `harness/reporters/story-data.mjs`): one story per requirement, from the
  requirement landing in the repo to the nightly canary catching its planted bugs. Per story: lead time (last change of
  the requirement to the first night the suite caught every planted bug), agent time and tokens, CI time (in full and
  split between stories that share a PR), every step in order with how long it took and how long it waited before it
  (requirement commits, PRs opened and merged, each CI run, agent sessions, escalations, coverage-gap issues, nightly
  canary results), each PR's CI runs down to the job, the test files and inventory rows, and the canary counts and
  seconds per night. Below the stories: where all CI and agent time went (stories, harness changes, bookkeeping PRs,
  agent runs with no story), every CI workflow's runs and durations, and each nightly canary run with its jobs.
  Privacy: per requirement only counts and seconds from the canary; the blind evaluator author's PRs show no title.
- **Detail:** each attempt's error and code snippet, and a step waterfall (hooks, fixtures, actions, assertions) with timings. When Playwright kept a trace for a test, the detail also shows that trace file's path, so you can open the full trace with `npx playwright show-trace <path>` or at trace.playwright.dev. The first failing test opens automatically.

## Where to find it
- **Locally:** `npx playwright test`, then open `reports/trace-report.html`.
- **CI:** the `trace-report` job merges both e2e shards into one report. Download the **trace-report** artifact from the run, unzip it and open `trace-report.html`. The Playwright traces it links to are in the same zip.
- **Merging by hand:** `node harness/reporters/build-trace-report.mjs --out merged.html --dir <folder with trace-report*.json files>`.

- **Latest, online:** https://jptaba.github.io/qa-improving-agent/, published to GitHub Pages by
  `.github/workflows/test-report.yml` (built-in token, no secret) as soon as each nightly canary finishes, with a
  09:30 UTC fallback. `.github/workflows/canary-watchdog.yml` starts the canary itself if GitHub drops the schedule. It opens straight in the browser.
- **With the extra sections by hand:** add `--scorecards <folder with canary latest.json files>` and/or
  `--sessions agent-sessions` to the merge command, and for Stories first run
  `node harness/reporters/story-data.mjs --out stories.json --scorecards <same folder>` (needs `gh auth login` or a
  `GH_TOKEN`), then add `--stories stories.json`.

## Settings
- `TRACE_REPORT_FILE`: where the HTML goes (default `reports/trace-report.html`). The raw data goes next to it as `.json`, which the merge script reads.
- Step trees are capped at 300 steps per attempt, so a full run stays well under 1 MB.
- Writing the report never fails a run.
