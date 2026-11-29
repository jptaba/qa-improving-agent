import type { Page } from '@playwright/test';
import { test, expect, addToCart } from '../../skills/fixtures';
import { PRODUCTS, usd } from '../../skills/data';

const cartRow = (page: Page, name: string) => page.getByRole('row').filter({ has: page.getByRole('cell', { name, exact: true }) });

test.describe('REQ-150 Cart totals add up', () => {
  test('each row total is quantity × unit price and the cart Total is their sum', { tag: ['@REQ-150'] }, async ({ signedInPage: page, request }) => {
    await addToCart(page, request, PRODUCTS.pliers.name, 2);
    await addToCart(page, request, PRODUCTS.boltCutters.name, 1);
    await page.goto('/checkout');

    const pliers = cartRow(page, PRODUCTS.pliers.name);
    await expect(pliers.getByRole('spinbutton')).toHaveValue('2');
    await expect(pliers.getByRole('cell', { name: usd(PRODUCTS.pliers.price), exact: true })).toBeVisible();
    await expect(pliers.getByRole('cell', { name: usd(2 * PRODUCTS.pliers.price), exact: true })).toBeVisible();

    const cutters = cartRow(page, PRODUCTS.boltCutters.name);
    await expect(cutters.getByRole('spinbutton')).toHaveValue('1');
    await expect(cutters.getByRole('cell', { name: usd(PRODUCTS.boltCutters.price), exact: true })).toHaveCount(2); // price and row total

    const total = 2 * PRODUCTS.pliers.price + PRODUCTS.boltCutters.price;
    await expect(page.getByRole('row', { name: `Total ${usd(total)}` })).toBeVisible();
  });

  test('changing a quantity updates the row total and the cart Total', { tag: ['@REQ-150'] }, async ({ signedInPage: page, request }) => {
    await addToCart(page, request, PRODUCTS.pliers.name, 1);
    await page.goto('/checkout');
    const pliers = cartRow(page, PRODUCTS.pliers.name);
    await expect(page.getByRole('row', { name: `Total ${usd(PRODUCTS.pliers.price)}` })).toBeVisible();

    await pliers.getByRole('spinbutton').fill('3');
    await pliers.getByRole('spinbutton').press('Tab');
    await expect(pliers.getByRole('cell', { name: usd(3 * PRODUCTS.pliers.price), exact: true })).toBeVisible();
    await expect(page.getByRole('row', { name: `Total ${usd(3 * PRODUCTS.pliers.price)}` })).toBeVisible();
  });
});
