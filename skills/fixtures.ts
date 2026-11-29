// Procedural memory: reusable, reviewed helpers that agents must use instead of re-implementing.
// The app under test is Toolshop (aut/). Every test gets its OWN freshly registered customer, so tests never
// share an account, a cart or an invoice list, and the login lock-out (3 wrong passwords) can't be tripped.
import { test as base, expect, type APIRequestContext, type Page } from '@playwright/test';
import { API_URL, BILLING, CARD, PRODUCTS } from './data';

export type Customer = { email: string; password: string; firstName: string; lastName: string; token: string };

/** Fixed time for screenshots (REQ-200). Date-dependent checks use `expiry()` from data.ts instead. */
export const FIXED_NOW = new Date('2026-01-15T10:00:00Z');

let seq = 0;
/** Register a new customer through the API and sign them in through the API (token for API calls). */
export async function registerCustomer(request: APIRequestContext, firstName = 'Qa', lastName = 'Agent'): Promise<Customer> {
  const email = `qa-${Date.now().toString(36)}-${process.pid}-${++seq}-${Math.random().toString(36).slice(2, 7)}@example.com`;
  const password = 'Qa-Agent#2026x';
  // Checkout pre-fills the billing address from the profile, and the API rejects a city that does not belong
  // to the postcode. So the profile gets the address Toolshop's own postcode lookup gives for BILLING.
  const a = await billingAddress(request);
  const reg = await request.post(`${API_URL}/users/register`, {
    data: {
      first_name: firstName,
      last_name: lastName,
      address: { street: `${a.street} ${a.house_number}`.trim(), city: a.city, state: a.state, country: BILLING.country, postal_code: BILLING.postcode },
      phone: '0612345678',
      dob: '1990-01-01',
      email,
      password,
    },
  });
  expect(reg.status(), `register ${email}: ${await reg.text()}`).toBe(201);
  return { email, password, firstName, lastName, token: await apiToken(request, email, password) };
}

/** The address Toolshop's postcode lookup returns for BILLING (street, house_number, city, state). */
export async function billingAddress(request: APIRequestContext) {
  const res = await request.get(`${API_URL}/postcode-lookup`, { params: { country: BILLING.country, postcode: BILLING.postcode } });
  expect(res.ok(), 'postcode lookup').toBeTruthy();
  return res.json() as Promise<{ street: string; house_number: string; city: string; state: string }>;
}

export async function apiToken(request: APIRequestContext, email: string, password: string): Promise<string> {
  const res = await request.post(`${API_URL}/users/login`, { data: { email, password } });
  expect(res.status(), `API login ${email}`).toBe(200);
  return (await res.json()).access_token;
}

export const bearer = (token: string) => ({ authorization: `Bearer ${token}`, accept: 'application/json' });

/** Sign in through the Login page and wait for My account. */
export async function signIn(page: Page, user: { email: string; password: string }) {
  await page.goto('/auth/login');
  await page.getByLabel('Email address').fill(user.email);
  await page.getByRole('textbox', { name: 'Password' }).fill(user.password);
  await page.getByRole('button', { name: 'Login' }).click();
  await expect(page.getByRole('heading', { name: 'My account' })).toBeVisible();
}

/** Product id by exact name (ids change on every seed). */
export async function productId(request: APIRequestContext, name: string): Promise<string> {
  const res = await request.get(`${API_URL}/products/search`, { params: { q: name } });
  expect(res.ok(), `product search ${name}`).toBeTruthy();
  const hit = (await res.json()).data.find((p: { name: string }) => p.name === name);
  expect(hit, `product "${name}" in the seeded catalogue`).toBeTruthy();
  return hit.id;
}

/** Open a product page, set the quantity and add it to the cart through the UI. */
export async function addToCart(page: Page, request: APIRequestContext, name: string, quantity = 1) {
  await page.goto(`/product/${await productId(request, name)}`);
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  await page.getByRole('spinbutton', { name: 'Quantity' }).fill(String(quantity));
  await page.getByRole('button', { name: 'Add to cart' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Product added to shopping cart.' })).toBeVisible();
}

/** From a filled cart, walk Cart → Sign in (already signed in) → Billing address → Payment. */
export async function checkoutToPayment(page: Page) {
  await page.goto('/checkout');
  await page.getByRole('button', { name: 'Proceed to checkout' }).click();
  await expect(page.getByText(/you are already logged in/)).toBeVisible();
  await page.getByRole('button', { name: 'Proceed to checkout' }).click();
  await expect(page.getByRole('heading', { name: 'Billing Address' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Country' }).selectOption(BILLING.country);
  await page.getByRole('textbox', { name: 'Postal code' }).fill(BILLING.postcode);
  await page.getByRole('textbox', { name: 'House number' }).fill(BILLING.houseNumber);
  // The postcode lookup fills street and city; Proceed is enabled once the address is complete.
  await expect(page.getByRole('textbox', { name: 'City' })).not.toHaveValue('');
  await page.getByRole('button', { name: 'Proceed to checkout' }).click();
  await expect(page.getByRole('heading', { name: 'Payment' })).toBeVisible();
}

/** Choose Credit Card and fill the card fields. Does not select Confirm. */
export async function fillCard(page: Page, expirationDate: string) {
  await page.getByRole('combobox', { name: 'Payment Method' }).selectOption('credit-card');
  await page.getByRole('textbox', { name: 'Credit Card Number' }).fill(CARD.number);
  await page.getByRole('textbox', { name: 'Expiration Date' }).fill(expirationDate);
  await page.getByRole('textbox', { name: 'CVV' }).fill(CARD.cvv);
  await page.getByRole('textbox', { name: 'Card Holder Name' }).fill(CARD.holder);
}

/**
 * Confirm payment. Toolshop checks the payment on the first Confirm ("Payment was successful") and places
 * the order on the second. Returns the invoice number.
 */
export async function confirmOrder(page: Page): Promise<string> {
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByText('Payment was successful')).toBeVisible();
  // Creating the invoice is the slowest call in the app; wait for its answer, then for the page to say so.
  const created = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/invoices');
  await page.getByRole('button', { name: 'Confirm' }).click();
  const res = await created;
  expect(res.status(), `POST /invoices: ${await res.text()}`).toBe(201);
  const confirmation = page.getByText(/Thanks for your order! Your invoice number is INV-\d+\./);
  await expect(confirmation).toBeVisible();
  return /INV-\d+/.exec((await confirmation.textContent()) ?? '')![0];
}

/** Place an order entirely through the API (cash on delivery). Returns the created invoice. */
export async function apiPlaceOrder(request: APIRequestContext, customer: Customer, name: string = PRODUCTS.pliers.name, quantity = 1) {
  const cart = await (await request.post(`${API_URL}/carts`)).json();
  const add = await request.post(`${API_URL}/carts/${cart.id}`, { data: { product_id: await productId(request, name), quantity } });
  expect(add.ok(), 'add to cart').toBeTruthy();
  const address = await billingAddress(request);
  const res = await request.post(`${API_URL}/invoices`, {
    headers: bearer(customer.token),
    data: {
      payment_method: 'cash-on-delivery',
      payment_details: {},
      billing_street: `${address.street} ${address.house_number}`.trim(),
      billing_city: address.city,
      billing_state: address.state,
      billing_country: BILLING.country,
      billing_postal_code: BILLING.postcode,
      cart_id: cart.id,
    },
  });
  expect(res.status(), `create invoice: ${await res.text()}`).toBe(201);
  return res.json();
}

type Fixtures = {
  /** A freshly registered customer (API token included). */
  customer: Customer;
  /** A page signed in as `customer`, on My account. */
  signedInPage: Page;
};

export const test = base.extend<Fixtures>({
  customer: async ({ request }, use) => {
    await use(await registerCustomer(request));
  },
  signedInPage: async ({ page, customer }, use) => {
    await signIn(page, customer);
    await use(page);
  },
});

export { expect };
