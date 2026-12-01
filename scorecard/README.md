# scorecard/

Written by `npm run canary`.

- `latest.json`: the most recent scorecard (per target: suite and evaluator)
- `history.jsonl`: one line per canary run, for trend charts
- `runs/<timestamp>/`: raw reports (git-ignored)
- `coverage-gaps.json`: written by `npm run canary:gaps`, the requirements where a planted fault got past the suite

| Metric | Meaning | Target |
| --- | --- | --- |
| `tpr_holdout` | Planted bugs **caught on their own requirement** in the held-out split | Must not drop between harness changes |
| `tpr_all` / `tpr_optimisation` | Same, across all faults / the split agents may tune against | Informational |
| `any_failure_rate` | Planted bugs that made *something* fail, even an unrelated test | ≥ `tpr_all`; the gap is collateral-only detection |
| `flagged_not_caught` | Bugs that only broke other tests: a coverage gap for that requirement | Empty |
| `tnr` | Healthy runs that passed first time, no retries (1 − false-alarm rate) | 100% |
| `pass_k_healthy` | Every one of k healthy runs passed | `true` |
| `impossible_green` | Impossible builds reported as passing | **0, always** |

## Options
```bash
npm run canary -- --k 3              # healthy runs per target (pass^k)
npm run canary -- --no-start         # Toolshop is already up and seeded (npm run aut:up)
npm run canary -- --timeouts default # use normal timeouts if your AUT is slow (fast is for the demo AUT)
npm run canary -- --only evaluator   # one target only
npm run canary -- --workers 1        # Playwright workers per suite job (default 2, or CANARY_WORKERS)
npm run canary -- --faults total-wrong,impossible
```
The app under test is Toolshop in Docker, started and seeded once per canary run (`aut/start.mjs`). Each scenario then starts the fault proxy (`aut/fault-proxy.mjs`) with its own `FAULT` and gets its own artifacts folder. The browser-facing ports are fixed (UI 4200, API 8091), so scenarios run one at a time on one machine.

To go faster, split the scenarios over machines: `npm run canary -- --shard 2/4` runs every 4th scenario
(starting with the 2nd) and writes a partial `latest.json`, and `node harness/canary/merge-shards.mjs --out merged.json shard-*.json`
combines the shards into one scorecard, scored as if it had run on one machine. The merge fails if a shard is
missing. The PR gate does this: `canary-gate` merges 4 head and 4 base shards, each on its own runner.

`canary-gate` also avoids work it doesn't need:
- **Docs-only PRs skip the canary.** If every changed file is docs, samples or hand-offs
  (`harness/ci/canary-scope.mjs`, read from the base commit so a PR can't widen its own list), the check passes
  without running. Any other file, including a new one, runs the full canary.
- **`main` is scored once per commit, not once per PR.** `.github/workflows/canary-baseline.yml` runs the
  canary on each new `main` commit and saves it as the artifact `canary-main-<sha>` (kept 30 days). A PR
  whose base is that commit compares against it and runs only its own 4 shards. If there is no saved baseline,
  or it didn't come from that workflow on `main`, the PR runs the base side itself as before.

## Coverage gaps (feeds the builder)
`npm run canary:gaps` reads `latest.json` and lists, per requirement, the planted faults the suite did not
catch on that requirement's own tests, and whether the blind evaluator caught them. It never prints fault
ids, splits or what a fault does, so the builder closes a gap from the requirement text alone.

Every night the `coverage-gaps` CI job (after `canary`) keeps one GitHub issue labelled `coverage-gap` in
step with this list: it opens the issue when a gap appears, updates it, and closes it once the suite catches
everything. The daily builder works that issue before writing tests for new requirements.

Telling the builder that a *held-out* fault's requirement has a gap spends a little of that fault's value
as an unseen test: once the builder covers it, it no longer measures generalisation. The blind author keeps
planting new held-out faults, so the held-out set renews itself.

REQ-200 (visual) faults are only catchable with `PW_VISUAL=1` on the Linux CI runner. A local canary
reports them as gaps; the nightly one does not.
