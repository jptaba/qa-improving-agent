// REQ-180 One order per checkout (Toolshop). Derived from the requirement text only.
import { test, expect } from '@playwright/test';
import { API, addToCartUI, bearer, checkoutWithCard, money, openCart, registerCustomer, signInUI } from './support';

async function invoicesOf(request: import('@playwright/test').APIRequestContext, c: Awaited<ReturnType<typeof registerCustomer>>) {
  const res = await request.get(`${API}/invoices`, { headers: bearer(c) });
  expect(res.status()).toBe(200);
  return (await res.json()).data as Array<{ id: string; invoice_number: string; total: number }>;
}

test.describe('REQ-180', () => {
  test('REQ-180 AC1: one checkout creates exactly one invoice, listed in My account › Invoices and by GET /invoices', { tag: ['@REQ-180'] }, async ({ page, request }) => {
    const c = await registerCustomer(request);
    await signInUI(page, c);
    await addToCartUI(page, 'Combination Pliers', 2);
    await openCart(page);
    const number = await checkoutWithCard(page);

    const list = await invoicesOf(request, c);
    expect(list.map((i) => i.invoice_number), 'invoices through the API').toEqual([number]);

    await page.goto('/account/invoices');
    await expect(page.getByRole('heading', { name: 'Invoices' })).toBeVisible();
    await expect(page.getByRole('cell', { name: number })).toHaveCount(1);
    await expect(page.locator('tbody tr')).toHaveCount(1);
  });

  test('REQ-180 AC2: confirming the order empties the cart (no count on the cart link)', { tag: ['@REQ-180'] }, async ({ page, request }) => {
    const c = await registerCustomer(request);
    await signInUI(page, c);
    await addToCartUI(page, 'Combination Pliers', 1);
    await expect(page.locator('[data-test="cart-quantity"]'), 'cart count before checkout').toHaveText('1');
    await openCart(page);
    await checkoutWithCard(page);
    await expect(page.locator('[data-test="cart-quantity"]')).toHaveCount(0);
    await page.goto('/');
    await expect(page.locator('[data-test="nav-menu"]')).toBeVisible();
    await expect(page.locator('[data-test="cart-quantity"]')).toHaveCount(0);
  });

  test('REQ-180 AC3: the invoice total equals the cart Total shown at checkout', { tag: ['@REQ-180'] }, async ({ page, request }) => {
    const c = await registerCustomer(request);
    await signInUI(page, c);
    await addToCartUI(page, 'Combination Pliers', 3);
    await addToCartUI(page, 'Bolt Cutters', 1);
    await openCart(page);
    const shown = (await page.locator('[data-test="cart-total"]').innerText()).trim();
    expect(shown).toBe(money(14.15 * 3 + 48.41));
    const number = await checkoutWithCard(page);

    const [invoice] = await invoicesOf(request, c);
    expect(invoice.invoice_number).toBe(number);
    expect(money(Number(invoice.total))).toBe(shown);
    await page.goto('/account/invoices');
    await expect(page.locator('tbody tr').filter({ hasText: number })).toContainText(shown);
  });
});
