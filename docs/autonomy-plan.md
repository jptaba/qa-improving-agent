# Autonomy plan: running the QA harness hands-off

Goal: agents do the day-to-day work end to end. People only supply intent (requirements) and do a
few one-time setup steps. Scores stay meaningful because no agent can edit its own grader.

## What stays human, and why
| Touchpoint | During development | Once live |
| --- | --- | --- |
| Requirements (`requirements/`) | Claude writes and updates them when the owner asks or the work needs it, each in its own PR (`requirements-isolation`) | synced from Jira, Confluence, OpenAPI/Swagger by a sync job (Phase H) |
| The guard (`harness/hooks/`, `harness/config.json`, `.claude/settings.json`) | human-owned | human-owned |
| Sealed evaluator (`sealed-acceptance/`) | written by a **blind author agent** that sees only requirements and the running app, never `tests/` | same, in its own repo |

Everything else (tests, skills, harness scripts, CI, inventory, agent role prompts, merges) is agent work,
gated by CI. Merges go through GitHub auto-merge once every required check is green, never by an agent.

## Required checks that gate every agent PR
`e2e` (suite, no skips, no flaky) · `guardrails` (hook self-test, inventory guard, heal-diff) ·
`blind-evaluator` · `contract-fuzz` · `canary-gate` (new: held-out caught rate and healthy TNR may not drop
versus `main`; an impossible build must never pass).

## One-time setup (people)
1. `node proposals/unlock-for-autonomy.mjs`, `npm run selftest:hooks`, commit, restart Claude Code.
2. GitHub repo settings: allow auto-merge; protect `main` and mark the checks above as required.
3. No API key (Claude Pro): agent work runs as Claude Code cloud scheduled tasks on the subscription,
   not in GitHub Actions. Each task polls for work (requirements without tests, failing `main`,
   requirements the evaluator cannot verify) and opens a PR. Optional later: `claude setup-token`
   gives a subscription token for GitHub Actions (`CLAUDE_CODE_OAUTH_TOKEN` secret).
4. A separate sealed repo is only needed if the blind author cannot be kept away from `tests/` with a
   sparse checkout of this repo. Try the sparse checkout first.
5. Install the GitHub CLI once (`winget install --id GitHub.cli`, then `gh auth login`) so local
   Claude sessions can open PRs.

## Phases (agent work after step 1)
- **A. Land pending work (done):** apply `proposals/apply-roadmap-edits.mjs`; open one PR.
- **B. Canary gate (done):** `harness/ci/canary-gate.mjs` + PR job comparing the PR's scorecard with `main`'s.
- **C. PR plumbing (done;** `.github/workflows/auto-merge.yml`, cloud tasks open PRs, 2026-11-26): agent branches open PRs labelled `agent-authored` and request auto-merge; the
  cloud explorer and improver tasks switch from "push a branch" to "open a PR".
- **D. Authoring (done, as the daily builder cloud task rather than a CI job):** when `requirements/` changes on `main`, the builder plans, generates and
  admits tests (pass^k), updates `inventory/`, and opens a PR.
- **E. Triage (done, same builder task; a red `main` is its first priority):** heals go out as PRs, real bugs as escalations.
- **F. Blind evaluator author (done, a daily cloud task with a sparse checkout instead of a separate repo):** writes checks for any
  requirement the evaluator cannot verify (also on the requirement's own PR) and a planted fault per new requirement.
- **G. Visual baselines:** done. `tests/visual/pages.spec.ts`, baselines taken by the `visual-baselines` workflow in the CI container, changes gated by the owner's `visual-approved` label. See `docs/visual-baselines.md`.
- **H. Requirement sync (adapters done and tested against a mock Jira/Confluence, `docs/requirements-sync.md`; scheduling waits for real sources):** adapters that pull Jira/Confluence/OpenAPI into `requirements/`
  in the existing EARS format, as a PR a person approves until trust is established.
- **K. A real app under test (2026-11-29):** Toolshop (Practice Software Testing) replaced the demo app. Prebuilt Docker images, a fault
  proxy (`aut/fault-proxy.mjs`) that plants bugs from definitions kept with the sealed evaluator, CI jobs on the runner with Docker.
  The blind author rewrites the evaluator checks and the planted faults for it.
- **I. Observability and ablation:** OpenTelemetry reporter (done, off until an endpoint secret is set); ablation procedure in `docs/ablation.md`, run on each model upgrade.
- **J. Coverage gaps to the builder (done, 2026-11-29):** the nightly canary keeps one `coverage-gap` issue listing the requirements
  where a planted fault got past the suite (no fault ids or splits); the builder works it before new requirements. See `scorecard/README.md`.

## What a person still sees
A weekly digest: merged agent PRs, open escalations (`aut_bug`, `unclear_requirement`), and the scorecard trend.
