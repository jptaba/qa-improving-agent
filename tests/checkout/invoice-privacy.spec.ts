import { test, expect, registerCustomer, apiPlaceOrder, bearer } from '../../skills/fixtures';
import { API_URL } from '../../skills/data';

test.describe('REQ-190 Customers see only their own invoices', () => {
  test('the invoice list holds only the customer\'s own invoices', { tag: ['@REQ-190'] }, async ({ request, customer }) => {
    const other = await registerCustomer(request, 'Other', 'Customer');
    const mine = await apiPlaceOrder(request, customer);
    await apiPlaceOrder(request, other);

    const list = await (await request.get(`${API_URL}/invoices`, { headers: bearer(customer.token) })).json();
    expect(list.data.map((i: { id: string }) => i.id)).toEqual([mine.id]);
  });

  test('another customer\'s invoice answers 404 Requested item not found', { tag: ['@REQ-190'] }, async ({ request, customer }) => {
    const other = await registerCustomer(request, 'Other', 'Customer');
    const theirs = await apiPlaceOrder(request, other);

    expect((await request.get(`${API_URL}/invoices/${theirs.id}`, { headers: bearer(other.token) })).status()).toBe(200);
    const res = await request.get(`${API_URL}/invoices/${theirs.id}`, { headers: bearer(customer.token) });
    expect(res.status()).toBe(404);
    expect(await res.json()).toEqual({ message: 'Requested item not found' });
  });

  test('without a token the invoice list answers 401', { tag: ['@REQ-190'] }, async ({ request }) => {
    const res = await request.get(`${API_URL}/invoices`, { headers: { accept: 'application/json' } });
    expect(res.status()).toBe(401);
  });

  test('My account › Invoices shows the customer\'s invoice and not another customer\'s', { tag: ['@REQ-190'] }, async ({ signedInPage: page, request, customer }) => {
    const other = await registerCustomer(request, 'Other', 'Customer');
    const mine = await apiPlaceOrder(request, customer);
    const theirs = await apiPlaceOrder(request, other);
    await page.goto('/account/invoices');
    await expect(page.getByRole('cell', { name: mine.invoice_number })).toBeVisible();
    await expect(page.getByRole('cell', { name: theirs.invoice_number })).toHaveCount(0);
  });
});
