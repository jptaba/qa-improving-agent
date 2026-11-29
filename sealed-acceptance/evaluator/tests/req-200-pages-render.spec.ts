// REQ-200 Pages look as approved (Toolshop).
// AC1 compares each page with its approved screenshot, which the builder keeps with its own tests and this
// evaluator may not see. The strongest independent check from the requirement text and the app: each named
// page renders at 1280x720 with its main heading and controls, no horizontal scroll, and no script errors.
// AC2 is a pull-request rule, not a runtime behaviour.
import { test, expect } from '@playwright/test';

const PAGES = [
  { name: 'Login', url: '/auth/login', heading: 'Login', controls: ['[data-test="email"]', '[data-test="password"]', '[data-test="login-submit"]'] },
  { name: 'Register', url: '/auth/register', heading: 'Customer registration', controls: ['[data-test="first-name"]', '[data-test="last-name"]', '[data-test="email"]', '[data-test="password"]', '[data-test="register-submit"]'] },
  { name: 'Contact', url: '/contact', heading: 'Contact', controls: ['[data-test="first-name"]', '[data-test="email"]', '[data-test="subject"]', '[data-test="message"]', '[data-test="contact-submit"]'] },
];

test.use({ viewport: { width: 1280, height: 720 } });

for (const p of PAGES) {
  test(`REQ-200 AC1: ${p.name} page renders at 1280x720 with its heading and controls, no horizontal scroll, no script errors`, { tag: ['@REQ-200'] }, async ({ page }) => {
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
    // The anonymous app logs 401s for the signed-in-only calls it probes; those are expected, anything else is not.
    page.on('console', (m) => {
      if (m.type() === 'error' && !/401|Unauthorized/.test(m.text())) problems.push(`console: ${m.text()}`);
    });
    await page.goto(p.url);
    await page.waitForLoadState('networkidle');
    await expect(page.getByRole('heading', { name: p.heading, exact: true })).toBeVisible();
    for (const c of p.controls) await expect(page.locator(c), c).toBeVisible();
    await expect(page.locator('[data-test="nav-home"]')).toBeVisible();
    await page.waitForLoadState('networkidle');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, 'horizontal overflow in px').toBeLessThanOrEqual(0);
    expect(problems).toEqual([]);
  });
}
