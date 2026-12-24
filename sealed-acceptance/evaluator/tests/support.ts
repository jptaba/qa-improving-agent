// Evaluator-private helpers for the Toolshop AUT. Imports nothing from the builder side (skills/, tests/).
// Every check registers its own customers through POST /users/register: the seeded accounts are never used
// (three wrong passwords lock an account).
import { randomBytes } from 'node:crypto';
import { expect, type APIRequestContext, type Page } from '@playwright/test';

export const API = process.env.EVAL_API_URL ?? 'http://localhost:8091';
// Toolshop refuses passwords found in public breaches (haveibeenpwned), so every customer gets a long random one.
const randomPassword = () => `Ev-${randomBytes(9).toString('hex')}-${randomBytes(4).toString('base64url')}#aZ9`;
const JSON_HEADERS = { 'content-type': 'application/json', accept: 'application/json' };

export interface Customer { email: string; password: string; first: string; last: string; id: string; token: string }

let counter = 0;
export async function registerCustomer(request: APIRequestContext): Promise<Customer> {
  const nonce = `${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const first = 'Eva';
  const last = `Luator${nonce.slice(-4).replace(/[0-9]/g, 'x')}`;
  const email = `eval-${nonce}@example.com`;
  const password = randomPassword();
  const res = await request.post(`${API}/users/register`, {
    headers: JSON_HEADERS,
    data: {
      first_name: first, last_name: last, dob: '1990-01-01', phone: '0123456789', email, password,
      address: { street: '1 Main St', city: 'Town', state: 'CA', country: 'US', postal_code: '12345' },
    },
  });
  expect(res.status(), `register ${email}`).toBe(201);
  const id = (await res.json()).id as string;
  const login = await request.post(`${API}/users/login`, { headers: JSON_HEADERS, data: { email, password } });
  expect(login.status(), `API login ${email}`).toBe(200);
  return { email, password, first, last, id, token: (await login.json()).access_token };
}

export const bearer = (c: Customer) => ({ ...JSON_HEADERS, authorization: `Bearer ${c.token}` });
export const jsonHeaders = JSON_HEADERS;

/** Signs in through the Login page. */
export async function signInUI(page: Page, c: Pick<Customer, 'email' | 'password'>) {
  await page.goto('/auth/login');
  await page.locator('[data-test="email"]').fill(c.email);
  await page.locator('[data-test="password"]').fill(c.password);
  await page.locator('[data-test="login-submit"]').click();
  await expect(page).toHaveURL(/\/account$/);
}

export async function firstProducts(request: APIRequestContext) {
  const res = await request.get(`${API}/products?page=1`, { headers: JSON_HEADERS });
  expect(res.status()).toBe(200);
  return (await res.json()).data as Array<{ id: string; name: string; price: number }>;
}

/** Adds a product (found by name on the home page) to the cart through the UI. */
export async function addToCartUI(page: Page, productName: string, quantity = 1) {
  await page.goto('/');
  await page.locator('[data-test^="product-"]').filter({ hasText: productName }).first().click();
  await expect(page.locator('[data-test="product-name"]')).toHaveText(new RegExp(productName));
  for (let i = 1; i < quantity; i++) await page.locator('[data-test="increase-quantity"]').click();
  const added = page.waitForResponse((r) => /\/carts\/[^/]+$/.test(r.url()) && r.request().method() === 'POST');
  await page.locator('[data-test="add-to-cart"]').click();
  await added;
}

export async function openCart(page: Page) {
  await page.locator('[data-test="nav-cart"]').click();
  await expect(page).toHaveURL(/\/checkout$/);
  await expect(page.locator('[data-test="cart-total"]')).toBeVisible();
}

/** Cart step → Sign in step → Billing address step. */
export async function proceedToBilling(page: Page) {
  await page.locator('[data-test="proceed-1"]').click();
  await page.locator('[data-test="proceed-2"]').click();
  await expect(page.locator('[data-test="postal_code"]')).toBeVisible();
}

/** Billing address step (already open) → Payment step. */
export async function completeBilling(page: Page) {
  await page.locator('[data-test="country"]').selectOption({ label: 'United States of America (the)' });
  await page.locator('[data-test="postal_code"]').fill('12345');
  await page.locator('[data-test="house_number"]').fill('1');
  // Toolshop completes street, city and state from the postal code; wait for that so it cannot overwrite later edits.
  await expect(page.locator('[data-test="street"]')).not.toHaveValue('');
  // The fields start pre-filled with the registered address ('Town', 'CA'), so non-empty is not enough: wait for the lookup's result.
  await expect(page.locator('[data-test="city"]')).not.toHaveValue(/^(|Town)$/);
  await expect(page.locator('[data-test="state"]')).not.toHaveValue(/^(|CA)$/);
  await page.locator('[data-test="proceed-3"]').click();
  await expect(page.locator('[data-test="payment-method"]')).toBeVisible();
}

export async function fillCard(page: Page, expiry: string) {
  await page.locator('[data-test="payment-method"]').selectOption('credit-card');
  await page.locator('[data-test="credit_card_number"]').fill('1111-1111-1111-1111');
  await page.locator('[data-test="expiration_date"]').fill(expiry);
  await page.locator('[data-test="cvv"]').fill('123');
  await page.locator('[data-test="card_holder_name"]').fill('Eva Luator');
}

/** Cart step → Payment step. */
export async function proceedToPayment(page: Page) {
  await proceedToBilling(page);
  await completeBilling(page);
}

/** MM/YYYY for a month offset from the current month (the app runs on this machine's clock). */
export function monthFromNow(offset: number): string {
  const d = new Date();
  const t = new Date(d.getFullYear(), d.getMonth() + offset, 1);
  return `${String(t.getMonth() + 1).padStart(2, '0')}/${t.getFullYear()}`;
}

/** Full UI checkout of the cart already open at the Cart step. Returns the invoice number shown. */
export async function checkoutWithCard(page: Page): Promise<string> {
  await proceedToPayment(page);
  await fillCard(page, monthFromNow(24));
  const finish = page.locator('[data-test="finish"]');
  await finish.click();
  await expect(page.getByText('Payment was successful')).toBeVisible();
  await expect(finish).toBeEnabled();
  await finish.click();
  const done = page.getByText(/Thanks for your order! Your invoice number is INV-/);
  await expect(done).toBeVisible();
  return (await done.innerText()).match(/INV-\w+/)![0];
}

/** Creates one invoice through the API (cart → invoice) for the customer. */
export async function createInvoiceViaApi(request: APIRequestContext, c: Customer, quantity = 1): Promise<{ id: string; number: string }> {
  const products = await firstProducts(request);
  const cart = await (await request.post(`${API}/carts`, { headers: JSON_HEADERS, data: {} })).json();
  const add = await request.post(`${API}/carts/${cart.id}`, { headers: JSON_HEADERS, data: { product_id: products[0].id, quantity } });
  expect(add.status()).toBe(200);
  const res = await request.post(`${API}/invoices`, {
    headers: bearer(c),
    data: {
      billing_street: 'Carmela Via', billing_city: 'West Brant', billing_state: 'Kentucky', billing_country: 'US', billing_postal_code: '12345',
      payment_method: 'credit-card',
      payment_details: { credit_card_number: '1111-1111-1111-1111', expiration_date: monthFromNow(24), cvv: '123', card_holder_name: 'Eva Luator' },
      cart_id: cart.id,
    },
  });
  expect(res.status(), `POST /invoices: ${await res.text()}`).toBe(201);
  const body = await res.json();
  return { id: body.id, number: body.invoice_number };
}

export const money = (n: number) => `$${n.toFixed(2)}`;
export const parseMoney = (s: string) => Number(s.replace(/[^0-9.]/g, ''));
