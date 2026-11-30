# Samples

A sample requirement to feed the loop, and the output of real runs against Toolshop. The zip of the project
(`qa-improving-agent.zip`) includes all of it; in the repository, `samples/output/` is git-ignored and
rebuilt by `npm run zip -- --runs`.

## `requirements/REQ-210-product-search.md`: a sample requirement

A new requirement in the same EARS form as `requirements/`. It covers searching the catalogue by product
name, with the behaviour observed on the seeded Toolshop. To see the loop handle a new requirement:

1. Copy it into `requirements/` on its own branch and open a PR. A requirement PR carries no tests
   (`requirements-isolation` enforces this).
2. The blind evaluator author adds sealed checks for it to that PR, so `blind-evaluator` shows whether
   Toolshop meets it.
3. After it merges, the planner turns it into a test plan in `specs/` and the generator writes tests in
   `tests/`. The canary measures whether those tests catch a planted search bug.

## `output/`: what a run produces

| Folder | What ran | Open first |
| --- | --- | --- |
| `1-healthy-run/` | `npx playwright test` on healthy Toolshop: 24 passed. | `trace-report.html` |
| `2-caught-bug-run/` | The same suite with a demo bug planted: `FAULT=demo-cart-total FAULTS_MODULE=samples/faults/demo-faults.mjs`, retries on. The two REQ-150 cart-total tests fail; the other 22 pass. | `html/index.html`, then a failed test's trace |
| `3-contract-fuzz/` | `npm run contract:fuzz`: Schemathesis against `requirements/openapi/products.yaml`. No issues found. | `console.txt` |

Each run folder holds:

- `trace-report.html`: one self-contained page with every test and its steps. Open it straight from disk.
- `html/`: Playwright's HTML report. Serve it (`npx playwright show-report samples/output/2-caught-bug-run/html`)
  to open the traces, screenshots and error context of failed tests.
- `results.json` and `junit.xml`: machine-readable results, as CI's checks read them.
- `console.txt`: the terminal output of the run.

Local absolute paths in the text files are replaced with `<repo>`.

The demo bug in `faults/demo-faults.mjs` is not one of the sealed planted faults; those stay with the
blind evaluator and are never shown to the builder.
