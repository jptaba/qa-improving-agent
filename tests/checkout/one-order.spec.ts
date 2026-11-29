import { test, expect, addToCart, checkoutToPayment, fillCard, confirmOrder, bearer } from '../../skills/fixtures';
import { API_URL, PRODUCTS, expiry } from '../../skills/data';

test.describe('REQ-180 One order per checkout', () => {
  test('checkout creates exactly one invoice, for the cart total, and empties the cart', { tag: ['@REQ-180'] }, async ({ signedInPage: page, request, customer }) => {
    await addToCart(page, request, PRODUCTS.pliers.name, 2);
    await expect(page.getByRole('link', { name: 'cart' })).toContainText('2');
    await checkoutToPayment(page);
    await fillCard(page, expiry(1));
    const invoiceNumber = await confirmOrder(page);

    // AC2: the cart is emptied.
    await expect(page.getByRole('link', { name: 'cart' })).toHaveCount(0);

    // AC1 + AC3: one invoice through the API, with the cart total.
    const list = await (await request.get(`${API_URL}/invoices`, { headers: bearer(customer.token) })).json();
    expect(list.total).toBe(1);
    expect(list.data[0].invoice_number).toBe(invoiceNumber);
    expect(Number(list.data[0].total)).toBeCloseTo(2 * PRODUCTS.pliers.price, 2);

    // AC1: and once in My account › Invoices.
    await page.goto('/account/invoices');
    await expect(page.getByRole('cell', { name: invoiceNumber })).toHaveCount(1);
  });
});
