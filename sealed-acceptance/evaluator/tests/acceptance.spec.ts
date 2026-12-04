// PRIVATE acceptance checks for Toolshop, derived only from requirements/ and the running app.
// REQ-101 sign in, REQ-142 expired card, REQ-150 cart totals, REQ-160 products API contract.
import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import YAML from 'yaml';
import {
  API, addToCartUI, bearer, fillCard, jsonHeaders, monthFromNow, money, openCart, parseMoney, proceedToPayment,
  registerCustomer, signInUI,
} from './support';

// ---------- REQ-101 Sign in ----------
test.describe('REQ-101', () => {
  test('REQ-101 AC1: correct credentials open My account and show the customer name in the main menu', { tag: ['@REQ-101'] }, async ({ page, request }) => {
    const c = await registerCustomer(request);
    await signInUI(page, c);
    await expect(page.getByRole('heading', { name: 'My account' })).toBeVisible();
    await expect(page.locator('[data-test="nav-menu"]')).toContainText(`${c.first} ${c.last}`);
  });

  test('REQ-101 AC2: a wrong password keeps the customer on Login with "Invalid email or password"', { tag: ['@REQ-101'] }, async ({ page, request }) => {
    const c = await registerCustomer(request);
    await page.goto('/auth/login');
    await page.locator('[data-test="email"]').fill(c.email);
    await page.locator('[data-test="password"]').fill('Not-the-password-1!');
    await page.locator('[data-test="login-submit"]').click();
    await expect(page.getByText('Invalid email or password')).toBeVisible();
    // The message must stay visible, not merely flash: sample it for about a second and fail if it is ever hidden.
    const hiddenSamples = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          let hidden = 0;
          let n = 0;
          const timer = setInterval(() => {
            const el = [...document.querySelectorAll('.help-block, .alert')].find((e) => /Invalid email or password/.test(e.textContent || ''));
            const box = el?.getBoundingClientRect();
            if (!el || !box || box.width === 0 || box.height === 0 || getComputedStyle(el).visibility === 'hidden') hidden++;
            if (++n >= 50) {
              clearInterval(timer);
              resolve(hidden);
            }
          }, 20);
        }),
    );
    expect(hiddenSamples, 'the error message was hidden in some samples').toBe(0);
    await expect(page).toHaveURL(/\/auth\/login$/);
    await expect(page.locator('[data-test="nav-menu"]')).toHaveCount(0);
  });

  test('REQ-101 AC3: Login with an empty email shows "Email is required" and does not sign in', { tag: ['@REQ-101'] }, async ({ page, request }) => {
    const c = await registerCustomer(request);
    await page.goto('/auth/login');
    await page.locator('[data-test="password"]').fill(c.password);
    await page.locator('[data-test="login-submit"]').click();
    await expect(page.getByText('Email is required')).toBeVisible();
    await expect(page).toHaveURL(/\/auth\/login$/);
    await expect(page.locator('[data-test="nav-menu"]')).toHaveCount(0);
  });
});

// ---------- REQ-142 Expired card ----------
test.describe('REQ-142', () => {
  test('REQ-142 AC1: an expiry in an earlier month shows the message and keeps Confirm disabled', { tag: ['@REQ-142'] }, async ({ page, request }) => {
    const c = await registerCustomer(request);
    await signInUI(page, c);
    await addToCartUI(page, 'Combination Pliers');
    await openCart(page);
    await proceedToPayment(page);
    for (const expiry of [monthFromNow(-1), monthFromNow(-14)]) {
      await fillCard(page, expiry);
      await expect(page.getByText('Expiration date must be in the future.'), `expiry ${expiry}`).toBeVisible();
      await expect(page.locator('[data-test="finish"]'), `expiry ${expiry}`).toBeDisabled();
    }
  });

  test('REQ-142 AC2: an expiry in a later month pays, then confirms with an invoice number', { tag: ['@REQ-142'] }, async ({ page, request }) => {
    const c = await registerCustomer(request);
    await signInUI(page, c);
    await addToCartUI(page, 'Combination Pliers');
    await openCart(page);
    await proceedToPayment(page);
    await fillCard(page, monthFromNow(18));
    await expect(page.getByText('Expiration date must be in the future.')).toHaveCount(0);
    await expect(page.locator('[data-test="finish"]')).toBeEnabled();
    await page.locator('[data-test="finish"]').click();
    await expect(page.getByText('Payment was successful')).toBeVisible();
    await page.locator('[data-test="finish"]').click();
    await expect(page.getByText(/Thanks for your order! Your invoice number is INV-/)).toBeVisible();
  });

  const card = (expiration_date: string) => ({
    payment_method: 'credit-card',
    payment_details: { credit_card_number: '1111-1111-1111-1111', expiration_date, cvv: '123', card_holder_name: 'Eva Luator' },
  });

  test('REQ-142 AC3: POST /payment/check answers 422 for an expiry in an earlier month', { tag: ['@REQ-142'] }, async ({ request }) => {
    const c = await registerCustomer(request);
    for (const expiry of [monthFromNow(-1), monthFromNow(-14)]) {
      const res = await request.post(`${API}/payment/check`, { headers: bearer(c), data: card(expiry) });
      expect(res.status(), `expiry ${expiry}`).toBe(422);
    }
    // control: a later month is accepted, so the 422 above is about the date and not the payload
    const ok = await request.post(`${API}/payment/check`, { headers: bearer(c), data: card(monthFromNow(18)) });
    expect(ok.status()).toBe(200);
  });
});

// ---------- REQ-150 Cart totals ----------
test.describe('REQ-150', () => {
  const PLIERS = 14.15;
  const CUTTERS = 48.41;
  const row = (page: import('@playwright/test').Page, name: string) => page.locator('tbody tr').filter({ hasText: name });

  test('REQ-150 AC1: a cart row shows quantity, unit price and quantity × unit price', { tag: ['@REQ-150'] }, async ({ page }) => {
    await addToCartUI(page, 'Combination Pliers', 3);
    await openCart(page);
    const r = row(page, 'Combination Pliers');
    await expect(r.locator('[data-test="product-quantity"]')).toHaveValue('3');
    await expect(r.locator('[data-test="product-price"]')).toHaveText(money(PLIERS));
    await expect(r.locator('[data-test="line-price"]')).toHaveText(money(PLIERS * 3));
  });

  test('REQ-150 AC2: the cart Total is the sum of the row totals', { tag: ['@REQ-150'] }, async ({ page }) => {
    await addToCartUI(page, 'Combination Pliers', 2);
    await addToCartUI(page, 'Bolt Cutters', 1);
    await openCart(page);
    await expect(page.locator('tbody tr')).toHaveCount(2);
    await expect(row(page, 'Bolt Cutters').locator('[data-test="line-price"]')).toHaveText(money(CUTTERS));
    const rows = await page.locator('[data-test="line-price"]').allTextContents();
    expect(rows).toHaveLength(2);
    const sum = rows.reduce((s, t) => s + parseMoney(t), 0);
    expect(sum).toBeCloseTo(PLIERS * 2 + CUTTERS, 2);
    await expect(page.locator('[data-test="cart-total"]')).toHaveText(money(PLIERS * 2 + CUTTERS));
  });

  test('REQ-150 AC3: changing a quantity updates the row total and the cart Total', { tag: ['@REQ-150'] }, async ({ page }) => {
    await addToCartUI(page, 'Combination Pliers', 1);
    await addToCartUI(page, 'Bolt Cutters', 1);
    await openCart(page);
    await expect(page.locator('[data-test="cart-total"]')).toHaveText(money(PLIERS + CUTTERS));
    const qty = row(page, 'Combination Pliers').locator('[data-test="product-quantity"]');
    await qty.fill('4');
    await qty.blur();
    await expect(row(page, 'Combination Pliers').locator('[data-test="line-price"]')).toHaveText(money(PLIERS * 4));
    await expect(row(page, 'Bolt Cutters').locator('[data-test="line-price"]')).toHaveText(money(CUTTERS));
    await expect(page.locator('[data-test="cart-total"]')).toHaveText(money(PLIERS * 4 + CUTTERS));
  });
});

// ---------- REQ-160 Products API contract ----------
type Schema = any;
const contract = YAML.parse(fs.readFileSync(path.resolve(process.cwd(), process.env.EVAL_REQUIREMENTS_DIR ?? 'requirements', 'openapi/products.yaml'), 'utf8'));
const deref = (s: Schema): Schema => (s?.$ref ? deref(s.$ref.split('/').reduce((o: any, k: string) => o[k], { ...contract, '#': contract })) : s);
function validate(value: unknown, schemaIn: Schema, where = '$'): string[] {
  const schema = deref(schemaIn);
  const errs: string[] = [];
  const types: string[] = [].concat(schema.type ?? []);
  const actual = value === null ? 'null' : Array.isArray(value) ? 'array' : Number.isInteger(value) ? 'integer' : typeof value;
  if (types.length && !types.some((t) => t === actual || (t === 'number' && actual === 'integer'))) return [`${where}: expected ${types.join('|')}, got ${actual}`];
  if ('const' in schema && value !== schema.const) errs.push(`${where}: expected ${JSON.stringify(schema.const)}`);
  if (actual === 'object') {
    for (const k of schema.required ?? []) if (!(k in (value as object))) errs.push(`${where}.${k}: missing`);
    for (const [k, s] of Object.entries(schema.properties ?? {})) if (k in (value as object)) errs.push(...validate((value as any)[k], s, `${where}.${k}`));
  }
  if (actual === 'array' && schema.items) (value as unknown[]).forEach((v, i) => errs.push(...validate(v, schema.items, `${where}[${i}]`)));
  return errs;
}

test.describe('REQ-160', () => {
  test('REQ-160 AC1: GET /products answers 200 with a ProductPage', { tag: ['@REQ-160'] }, async ({ request }) => {
    const res = await request.get(`${API}/products`, { headers: jsonHeaders });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.data.length, 'page has products').toBeGreaterThan(0);
    expect(validate(body, { $ref: '#/components/schemas/ProductPage' })).toEqual([]);
  });

  test('REQ-160 AC2: GET /products/{id} answers 200 with a Product', { tag: ['@REQ-160'] }, async ({ request }) => {
    const list = await (await request.get(`${API}/products?page=1`, { headers: jsonHeaders })).json();
    for (const p of list.data.slice(0, 3)) {
      const res = await request.get(`${API}/products/${p.id}`, { headers: jsonHeaders });
      expect(res.status(), p.id).toBe(200);
      const body = await res.json();
      expect(body.id).toBe(p.id);
      expect(typeof body.price).toBe('number');
      expect(typeof body.in_stock).toBe('boolean');
      expect(validate(body, { $ref: '#/components/schemas/Product' }), p.id).toEqual([]);
    }
  });

  test('REQ-160 AC3: GET /products/{id} for an unknown id answers 404 "Requested item not found"', { tag: ['@REQ-160'] }, async ({ request }) => {
    for (const id of ['01M8M03MXWKGEX1EJB9GVV1ZZZ', 'doesnotexist']) {
      const res = await request.get(`${API}/products/${id}`, { headers: jsonHeaders });
      expect(res.status(), id).toBe(404);
      expect(await res.json(), id).toEqual({ message: 'Requested item not found' });
    }
  });
});
