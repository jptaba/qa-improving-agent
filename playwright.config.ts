import { defineConfig, devices } from '@playwright/test';

// The app under test is Toolshop (aut/), reached through the fault proxy: UI :4200, API :8091.
// BASE_URL points the suite at an AUT that is already running (CI starts it, and so does the canary).
// Without it, Playwright starts Toolshop in Docker for you (aut/start.mjs --serve).
const baseURL = process.env.BASE_URL ?? 'http://localhost:4200';
const startAut = !process.env.BASE_URL;

export default defineConfig({
  testDir: './tests',
  outputDir: process.env.PW_OUTPUT_DIR ?? './reports/artifacts', // unique per run when runs are concurrent
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // Retries CLASSIFY flaky tests; harness/ci/fail-on-skip-or-flaky.mjs never counts flaky as green.
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  // Timeouts are env-tunable so the canary can fail broken builds fast (healthy pass^k still guards against false alarms).
  // The env can only LOWER a timeout, never raise it (golden rule 1).
  timeout: Math.min(Number(process.env.PW_TEST_TIMEOUT) || 30_000, 30_000),
  globalTimeout: 25 * 60_000,
  expect: { timeout: Math.min(Number(process.env.PW_EXPECT_TIMEOUT) || 5_000, 5_000) },
  reporter: [
    ['list'],
    ['json', { outputFile: process.env.PW_JSON_OUTPUT ?? 'reports/results.json' }],
    ['junit', { outputFile: 'reports/junit.xml' }],
    ['html', { outputFolder: 'reports/html', open: 'never' }],
    // Standalone trace report (one HTML file, no backend needed): reports/trace-report.html.
    ['./harness/reporters/trace-report.mjs'],
    // OpenTelemetry trace per run; only when an OTLP endpoint is configured (harness/reporters/otel-reporter.mjs).
    ...(process.env.OTEL_EXPORTER_OTLP_ENDPOINT ? [['./harness/reporters/otel-reporter.mjs'] as [string]] : []),
  ],
  use: {
    baseURL,
    actionTimeout: Math.min(Number(process.env.PW_ACTION_TIMEOUT) || 10_000, 10_000), // a broken page fails fast instead of waiting for the test timeout
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    // Optional: point at an installed Chrome instead of Playwright's bundled browser.
    ...(process.env.PW_CHROME_PATH ? { launchOptions: { executablePath: process.env.PW_CHROME_PATH } } : {}),
  },
  projects: [
    { name: 'chromium', testIgnore: /[\\/]visual[\\/]/, use: { ...devices['Desktop Chrome'] } },
    // REQ-200 screenshots: only on the Linux CI runner that took the baselines (PW_VISUAL=1 there).
    // Elsewhere the project is left out, not skipped, so fonts that differ never fail a local run.
    ...(process.env.PW_VISUAL === '1'
      ? [{ name: 'visual', testMatch: /[\\/]visual[\\/].*\.spec\.ts$/, use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 } } }]
      : []),
  ],
  webServer: startAut
    ? {
        command: 'node aut/start.mjs --serve',
        url: 'http://localhost:8091/__aut/health',
        reuseExistingServer: !process.env.CI,
        timeout: 15 * 60_000, // first run pulls the Toolshop images
      }
    : undefined,
});
