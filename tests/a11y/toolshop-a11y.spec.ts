import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect, addToCart, checkoutToPayment } from '../../skills/fixtures';
import { PRODUCTS } from '../../skills/data';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const NAME_RULES = ['label', 'select-name', 'aria-input-field-name'];

// REQ-170 known issues: allowed ONLY on the pages (and element) listed in the requirement.
type Known = { id: string; rule: string; pages: RegExp; target?: RegExp };
const KNOWN: Known[] = [
  { id: 'KI-1', rule: 'button-name', pages: /^\/auth\/(login|register)$/ },
  { id: 'KI-2', rule: 'label-content-name-mismatch', pages: /.*/, target: /#language|nav-cart/ },
  { id: 'KI-3', rule: 'list', pages: /^\/(auth\/register)?$/ },
];

async function violations(page: Page) {
  const path = new URL(page.url()).pathname;
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  return violations
    .flatMap((v) => v.nodes.map((n) => ({ rule: v.id, target: n.target.join(' '), help: v.help })))
    .filter((n) => !KNOWN.some((k) => k.rule === n.rule && k.pages.test(path) && (!k.target || k.target.test(n.target))))
    .map((n) => `${n.rule} at ${n.target}: ${n.help}`);
}
const unnamedFields = async (page: Page) =>
  (await new AxeBuilder({ page }).withRules(NAME_RULES).analyze()).violations.flatMap((v) => v.nodes.map((n) => `${v.id} at ${n.target.join(' ')}`));

test.describe('REQ-170 Accessible pages', () => {
  for (const [name, path, heading] of [
    ['Login', '/auth/login', 'Login'],
    ['Register', '/auth/register', 'Customer registration'],
    ['Contact', '/contact', 'Contact'],
  ] as const) {
    test(`${name} page: every field has a name and no WCAG A/AA violations beyond the known issues`, { tag: ['@REQ-170'] }, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: heading })).toBeVisible();
      expect(await unnamedFields(page)).toEqual([]);
      expect(await violations(page)).toEqual([]);
    });
  }

  test('Home page: no WCAG A/AA violations beyond the known issues', { tag: ['@REQ-170'] }, async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Sort' })).toBeVisible();
    await expect(page.getByRole('heading', { name: PRODUCTS.pliers.name }).first()).toBeVisible();
    expect(await violations(page)).toEqual([]);
  });

  test('Cart: no WCAG A/AA violations beyond the known issues', { tag: ['@REQ-170'] }, async ({ signedInPage: page, request }) => {
    await addToCart(page, request, PRODUCTS.pliers.name);
    await page.goto('/checkout');
    await expect(page.getByRole('button', { name: 'Proceed to checkout' })).toBeVisible();
    expect(await violations(page)).toEqual([]);
  });

  test('Billing address and Payment steps: every field has a name', { tag: ['@REQ-170'] }, async ({ signedInPage: page, request }) => {
    await addToCart(page, request, PRODUCTS.pliers.name);
    await page.goto('/checkout');
    await page.getByRole('button', { name: 'Proceed to checkout' }).click();
    await page.getByRole('button', { name: 'Proceed to checkout' }).click();
    await expect(page.getByRole('heading', { name: 'Billing Address' })).toBeVisible();
    expect(await unnamedFields(page)).toEqual([]);

    await page.goto('/checkout');
    await checkoutToPayment(page);
    await page.getByRole('combobox', { name: 'Payment Method' }).selectOption('credit-card');
    await expect(page.getByRole('textbox', { name: 'Credit Card Number' })).toBeVisible();
    expect(await unnamedFields(page)).toEqual([]);
  });
});
