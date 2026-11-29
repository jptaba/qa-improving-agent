// REQ-170 Accessible pages (Toolshop). Derived from the requirement text only.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { addToCartUI, completeBilling, openCart, proceedToBilling, registerCustomer, signInUI } from './support';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** Form controls (not hidden/submit) whose accessible name would be empty. */
async function unnamedFields(page: Page) {
  return page.locator('input:not([type=hidden]):not([type=submit]):not([type=button]), select, textarea').evaluateAll((els) =>
    els
      .filter((el) => {
        const e = el as HTMLInputElement;
        const byLabel = [...(e.labels ?? [])].some((l) => (l.textContent ?? '').trim());
        const byAria = (e.getAttribute('aria-label') ?? '').trim();
        const byBy = (e.getAttribute('aria-labelledby') ?? '').split(/\s+/).some((id) => (document.getElementById(id)?.textContent ?? '').trim());
        return !(byLabel || byAria || byBy);
      })
      .map((e) => `${e.tagName.toLowerCase()}#${e.id || e.getAttribute('data-test') || e.getAttribute('name')}`),
  );
}

async function expectFieldsNamed(page: Page, expectedMin: number) {
  const count = await page.locator('input:not([type=hidden]):not([type=submit]):not([type=button]), select, textarea').count();
  expect(count, 'the page shows form fields').toBeGreaterThanOrEqual(expectedMin);
  expect(await unnamedFields(page), 'form fields without an accessible name').toEqual([]);
  const { violations } = await new AxeBuilder({ page }).withRules(['label', 'select-name', 'aria-input-field-name']).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), 'axe: unnamed form fields').toEqual([]);
}

// Known issues KI-1..KI-3, each allowed only where the requirement lists it.
function knownIssue(page: 'login' | 'register' | 'contact' | 'home' | 'cart', rule: string, target: string): boolean {
  if (rule === 'button-name') return (page === 'login' || page === 'register') && target.includes('.btn-outline-secondary'); // KI-1
  if (rule === 'label-content-name-mismatch') return target.includes('#language') || target.includes('nav-cart'); // KI-2
  if (rule === 'list') return (page === 'register' && target.includes('#passwordHelp')) || (page === 'home' && target.includes('.checkbox')); // KI-3
  return false;
}

async function expectNoViolations(page: Page, name: 'login' | 'register' | 'contact' | 'home' | 'cart') {
  await page.waitForLoadState('networkidle');
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const unexpected = violations.flatMap((v) => v.nodes.filter((n) => !knownIssue(name, v.id, n.target.join(' '))).map((n) => `${v.id}: ${n.target.join(' ')}`));
  expect(unexpected, `axe violations on ${name} beyond the known issues`).toEqual([]);
}

test.describe('REQ-170', () => {
  test('REQ-170 AC1: every Login field has an accessible name', { tag: ['@REQ-170'] }, async ({ page }) => {
    await page.goto('/auth/login');
    await expect(page.getByRole('heading', { name: 'Login' })).toBeVisible();
    await expectFieldsNamed(page, 2);
  });

  test('REQ-170 AC1: every Register field has an accessible name', { tag: ['@REQ-170'] }, async ({ page }) => {
    await page.goto('/auth/register');
    await expect(page.getByRole('heading', { name: 'Customer registration' })).toBeVisible();
    await expectFieldsNamed(page, 10);
  });

  test('REQ-170 AC1: every Contact field has an accessible name', { tag: ['@REQ-170'] }, async ({ page }) => {
    await page.goto('/contact');
    await expect(page.getByRole('heading', { name: 'Contact' })).toBeVisible();
    await expectFieldsNamed(page, 5);
  });

  test('REQ-170 AC1: every Billing address and Payment field has an accessible name', { tag: ['@REQ-170'] }, async ({ page, request }) => {
    await signInUI(page, await registerCustomer(request));
    await addToCartUI(page, 'Combination Pliers');
    await openCart(page);
    await proceedToBilling(page);
    await expectFieldsNamed(page, 5);
    await completeBilling(page);
    await page.locator('[data-test="payment-method"]').selectOption('credit-card');
    await expect(page.locator('[data-test="credit_card_number"]')).toBeVisible();
    await expectFieldsNamed(page, 5);
  });

  for (const [name, url] of [['login', '/auth/login'], ['register', '/auth/register'], ['contact', '/contact'], ['home', '/']] as const) {
    test(`REQ-170 AC2: ${name} page has no WCAG 2.2 A/AA violations beyond the known issues`, { tag: ['@REQ-170'] }, async ({ page }) => {
      await page.goto(url);
      await page.waitForLoadState('networkidle');
      await expect(page.locator('[data-test="nav-home"]')).toBeVisible();
      await expectNoViolations(page, name);
    });
  }

  test('REQ-170 AC2: cart page has no WCAG 2.2 A/AA violations beyond the known issues', { tag: ['@REQ-170'] }, async ({ page }) => {
    await addToCartUI(page, 'Combination Pliers');
    await openCart(page);
    await expectNoViolations(page, 'cart');
  });
});
