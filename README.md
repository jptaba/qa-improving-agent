# Self-improving QA agents

A working starter project for AI agents that test an application with Playwright and get better over time **without grading their own homework**.

It implements the architecture from the research in `docs/research/`:
- narrow agent roles with tool allow-lists;
- a deterministic control plane;
- guardrails enforced by hooks and CI;
- a **sealed, requirements-only acceptance evaluator**;
- a planted-bug canary that measures whether any of it works.

The app under test is **[Toolshop](https://github.com/testsmith-io/practice-software-testing)** (Practice Software Testing): a real Angular + Laravel web shop with a REST API and an OpenAPI document, run from its published Docker images (`aut/`). A small fault proxy in front of it (`aut/fault-proxy.mjs`) lets the canary plant one bug at a time without touching Toolshop's code. Toolshop's licence allows reference use; this repo does not copy or redistribute its source.

---

## Quick start (Windows PowerShell, macOS or Linux)

Requires Node.js 20+ and Docker (with the compose plugin). The first start pulls ~1.5 GB of images.

```bash
npm install
npx playwright install chromium

npm test                 # builder suite against Toolshop (starts it in Docker for you)
npm run check:results    # fails on any failure, skip, or flaky test
npm run selftest:hooks   # proves the guardrail hook blocks what it should
```

In two terminals, run the blind evaluator:
```bash
npm run aut              # terminal 1: Toolshop on http://localhost:4200 (API :8091)
npm run evaluate         # terminal 2: one verdict per requirement
```

Then the scorecard (one scenario at a time: Toolshop runs on fixed ports; see `scorecard/README.md`):
```bash
npm run canary           # healthy ×3, every planted bug, the impossible build → scorecard/latest.json
```

And the orchestrator:
```bash
npm run orchestrate:dry        # shows what the agents would do, runs the suite, writes evidence/
npm run orchestrate:no-agents  # deterministic steps only
npm run orchestrate            # full loop: needs Claude Code CLI (`claude`) installed and signed in
```

**Samples and the project zip.** [`samples/`](samples/README.md) has a sample requirement to feed the loop
(REQ-210, product search) and the output of real runs: a healthy run, a run that catches a planted demo bug,
and a contract fuzz. `qa-improving-agent.zip` is the whole project plus those outputs; rebuild it with
`npm run zip` (add `-- --runs` to regenerate the outputs first, with Toolshop running).

---

## How it fits together

```
requirements/  ──►  qa-planner ──► specs/ ──► qa-generator ──► tests/generated/
   (humans)              (Claude Code roles in .claude/agents/, budget-capped)
                                                     │
                                        admission: 5/5 passes, retries off
                                                     ▼
                     deterministic Playwright suite (no LLM)  ──► failures ──► qa-triage
                                                     │                    (heal locators only,
                                                     ▼                     or escalate the bug)
         sealed-acceptance/ evaluator: requirements + URL only ──► pass / fail / unknown / could_not_verify
                                                     │
              nightly canary: planted bugs must be caught · impossible builds must never pass
                                                     ▼
           weekly qa-improver: one playbook/skill/sensor change per PR, kept only if the
                               held-out scorecard doesn't get worse and a person approves
```

| Folder | What's in it | Who may change it |
| --- | --- | --- |
| `aut/` | Toolshop's compose file, start script and fault proxy | Agents (via PR) |
| `requirements/` | EARS acceptance criteria + OpenAPI contract | Humans |
| `inventory/tests.json` | Requirement → test map; drives the authoring queue | Agents: `status` only |
| `.claude/agents/` | Role prompts + tool allow-lists (planner, generator, triage, explorer, improver, gardener) | Humans |
| `.claude/settings.json` | Deny rules + the PreToolUse guardrail hook | Humans |
| `tests/`, `specs/` | Builder suite and plans | Agents (via PR) |
| `skills/` | Reusable helpers (register, sign in, cart, checkout, data) | Agents (via PR, reviewed) |
| `memory/` | App model, playbook, failure log | Agents append; humans approve |
| `harness/` | Orchestrator, hooks, CI checks, canary | Humans |
| `sealed-acceptance/` | Blind evaluator, planted-bug catalogue, labels | **Humans; invisible to agents** |
| `escalations/`, `proposals/` | Agent → human hand-offs | Agents write; humans act |
| `scorecard/` | Canary results and history | Generated |
| `docs/` | Principles, locator policy, failure taxonomy, roadmap, research | Humans |

---

## Guardrails (and what enforces them)

| Rule | Enforced by |
| --- | --- |
| Agents can't see or edit the evaluator | `.claude/settings.json` deny rules + `protect-oracle.mjs` |
| Agents can't edit requirements, inventory, config, harness, CI | Same |
| No removed or loosened assertions, skips, hard waits or bigger timeouts | `protect-oracle.mjs` (at edit time) + `heal-diff-check.mjs` (in CI) |
| Inventory: only `status` may change | `inventory-guard.mjs` |
| Skipped = failed; flaky = needs review | `fail-on-skip-or-flaky.mjs` |
| Heal attempts capped at 2 per test; budget exhaustion → human, never pass | `harness/orchestrator/run.mjs` + `harness/config.json` |
| Planted bugs must be caught; impossible builds must never pass | `harness/canary/run-canary.mjs` (exit 2 on integrity failure) |

---

## Point it at your real application

1. **Requirements:** replace `requirements/REQ-*.md` with yours (keep the frontmatter: `id`, `title`, `status: in-scope`) and add your OpenAPI contracts.
2. **Base URL:** set `BASE_URL` (builder suite) and `--url` (evaluator) to your per-PR preview environment. Toolshop only starts when `BASE_URL` is unset.
3. **Skills:** rewrite `skills/fixtures.ts` (`registerCustomer`, `signIn`, checkout helpers) and `skills/data.ts` for your app.
4. **Inventory:** list your requirements in `inventory/tests.json` with `status: failing`; the orchestrator queues them for authoring.
5. **Seed test:** adapt `tests/seed.spec.ts`. Playwright's own agents (`npx playwright init-agents`) and the `qa-*` roles both start from it.
6. **Planted bugs:** the fault proxy (`aut/fault-proxy.mjs`) works for any app with a JSON API and an HTML front end. Point its upstreams (`UI_UPSTREAM`, `API_UPSTREAM`) at your app and have the blind author write faults for it in `sealed-acceptance/seeded-faults/faults.mjs`; or replace `withAut()` in `harness/canary/run-canary.mjs` with fault-injection builds or feature flags.
7. **Seal the evaluator:** move `sealed-acceptance/` to its own repo with its own CI token. Rewrite its tests from your requirements, independently of the builder suite.
8. **Calibrate:** fill `sealed-acceptance/labels/calibration.csv` with 20–50 expert-labelled tasks before the evaluator gates merges.

See `docs/roadmap.md` for the phase checklist and exit criteria.

---

## Notes and caveats
- **Claude Code CLI flags** used by `harness/orchestrator/agent-runner.mjs` (`-p`, `--output-format json`, `--max-turns`, `--allowedTools`, `--model`) are kept in one place. Check them against `claude --help` for your installed version.
- **Hooks on Windows:** `.claude/settings.json` runs `node "$CLAUDE_PROJECT_DIR/harness/hooks/protect-oracle.mjs"`. If your shell doesn't expand `$CLAUDE_PROJECT_DIR`, replace it with the absolute path to this folder.
- **The deny rules apply to anyone using Claude Code in this repo.** Edit harness files yourself in your editor and land them through a reviewed PR.
- Playwright MCP is configured in `.mcp.json` (`@playwright/mcp`) for the planner, generator, triage and explorer roles.
- Versions reflect November 2026 (Playwright 1.65.1, Toolshop sprint5 images). Re-check before upgrading.
