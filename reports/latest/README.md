# reports/latest/

`trace-report.html` is the standalone HTML report of the most recent nightly suite run on `main`
(written by `.github/workflows/test-report.yml`, which updates it through a PR each night).

GitHub shows HTML files as source. To read it, download the file (Raw → save) and open it in a browser.
Traces for failed tests are in the matching `test-report` run artifact, not in the repo.
