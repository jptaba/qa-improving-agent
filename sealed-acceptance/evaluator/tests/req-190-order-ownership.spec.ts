// REQ-190 Customers see only their own invoices (Toolshop). Derived from the requirement text only.
import { test, expect } from '@playwright/test';
import { API, bearer, createInvoiceViaApi, jsonHeaders, registerCustomer, signInUI } from './support';

test.describe('REQ-190', () => {
  test('REQ-190 AC1: GET /invoices returns only the caller\'s invoices', { tag: ['@REQ-190'] }, async ({ request }) => {
    const [a, b] = [await registerCustomer(request), await registerCustomer(request)];
    const invA = await createInvoiceViaApi(request, a);
    const invB = await createInvoiceViaApi(request, b, 2);
    for (const [who, mine, theirs] of [[a, invA, invB], [b, invB, invA]] as const) {
      const res = await request.get(`${API}/invoices`, { headers: bearer(who) });
      expect(res.status()).toBe(200);
      const body = await res.json();
      expect(body.data.map((i: { id: string }) => i.id)).toEqual([mine.id]);
      expect(body.data.every((i: { user_id: string }) => i.user_id === who.id)).toBe(true);
      expect(JSON.stringify(body)).not.toContain(theirs.number);
    }
  });

  test('REQ-190 AC1: My account › Invoices lists only the signed-in customer\'s invoices', { tag: ['@REQ-190'] }, async ({ page, request }) => {
    const [a, b] = [await registerCustomer(request), await registerCustomer(request)];
    const invA = await createInvoiceViaApi(request, a);
    const invB = await createInvoiceViaApi(request, b);
    await signInUI(page, b);
    await page.goto('/account/invoices');
    await expect(page.getByRole('cell', { name: invB.number })).toBeVisible();
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await expect(page.getByText(invA.number)).toHaveCount(0);
  });

  test('REQ-190 AC2: another customer\'s invoice answers 404 "Requested item not found"', { tag: ['@REQ-190'] }, async ({ request }) => {
    const [a, b] = [await registerCustomer(request), await registerCustomer(request)];
    const invA = await createInvoiceViaApi(request, a);
    const own = await request.get(`${API}/invoices/${invA.id}`, { headers: bearer(a) });
    expect(own.status(), 'the owner can read it').toBe(200);
    const foreign = await request.get(`${API}/invoices/${invA.id}`, { headers: bearer(b) });
    expect(foreign.status()).toBe(404);
    expect(await foreign.json()).toEqual({ message: 'Requested item not found' });
  });

  test('REQ-190 AC3: GET /invoices without a token answers 401', { tag: ['@REQ-190'] }, async ({ request }) => {
    const a = await registerCustomer(request);
    await createInvoiceViaApi(request, a);
    const res = await request.get(`${API}/invoices`, { headers: jsonHeaders });
    expect(res.status()).toBe(401);
  });
});
