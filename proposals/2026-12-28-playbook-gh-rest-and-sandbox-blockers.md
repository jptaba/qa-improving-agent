# Proposal: PB-008 (open PRs via REST) and a note for a person on builder sandbox blockers

Date: 2026-12-28. Role: qa-improver.

## Cluster
- Evidence window: 2026-12-21 to 2026-12-28. Nightly canary on main: 7 of 7 scheduled runs green since 12-21 (last failure: run 50623321672 on 12-20, already covered by `2026-12-21-fuzz-414-noise.md`). The only failed PR check this week was the blind-evaluator job on `session/2026-12-24-blind-author` (run 51545437704); its logs are off limits, so it was not analysed. No open `coverage-gap` work found, no closed-unmerged agent PRs.
- Agent friction (agent-sessions/):
  - `gh pr create` 403s (GraphQL blocked) and costs a failed call before the REST fallback: `2026-12-21T1402-improver.json`, repeated in this run.
  - Builder sessions end `blocked` on 4 of the last 6 days (`2026-12-21T0709`, `12-24T0709`, `12-26T0709`, `12-28T0709`): no Docker daemon, the public Toolshop and `cdn.playwright.dev` unreachable through the proxy, installed chromium differs from Playwright's expected build.

## Change
1. (agent, this PR) Playbook bullet PB-008: open PRs with `gh api repos/{owner}/{repo}/pulls` and label via the issues API.
2. (for a person) The builder cannot run the suite in its sandbox. Either allow `cdn.playwright.dev` and the Docker registry in the environment network policy, or pre-bake the Playwright browser matching `package.json` into the image. Until then the builder can only report "no work items".

## Expected effect
PB-008 removes one failed tool call per agent PR. Item 2, once done, turns `blocked` builder sessions into runs that can verify new tests.

## Measurement
Playbook bullet and proposal only: no effect on `skills/`, `tests/` or the canary score, so no canary-gate measurement is needed.
