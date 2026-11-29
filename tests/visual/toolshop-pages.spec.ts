import { test, expect, FIXED_NOW } from '../../skills/fixtures';

// REQ-200 AC1: Login, Register and Contact match their approved screenshots at 1280×720.
// Runs only where PW_VISUAL=1 (the Linux CI runner that took the baselines in toolshop-pages.spec.ts-snapshots/).
// Baselines are captured by .github/workflows/visual-baselines.yml and may change only with the owner's
// visual-approved label (AC2, enforced by heal-diff-check).
const shot = { animations: 'disabled', caret: 'hide', fullPage: true } as const;

test.describe('REQ-200 Pages look as approved', () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  for (const [file, path, heading] of [
    ['login.png', '/auth/login', 'Login'],
    ['register.png', '/auth/register', 'Customer registration'],
    ['contact.png', '/contact', 'Contact'],
  ] as const) {
    test(`${heading} page`, { tag: ['@REQ-200'] }, async ({ page }) => {
      await page.clock.setFixedTime(FIXED_NOW);
      await page.goto(path);
      await expect(page.getByRole('heading', { name: heading })).toBeVisible();
      await page.waitForLoadState('networkidle');
      // The chat and live-shop-activity widgets float over every page and change on their own.
      const mask = [page.getByRole('button', { name: 'Open chat' }), page.getByRole('button', { name: 'Show live shop activity' })];
      await expect(page).toHaveScreenshot(file, { ...shot, mask });
    });
  }
});
