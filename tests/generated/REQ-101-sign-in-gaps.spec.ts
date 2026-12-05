import { test, expect, signIn, registerCustomer } from '../../skills/fixtures';
import { API_URL } from '../../skills/data';

const menu = (page: import('@playwright/test').Page) => page.getByRole('menubar', { name: 'Main menu' });

async function submitLogin(page: import('@playwright/test').Page, email: string, password: string) {
  await page.goto('/auth/login');
  if (email) await page.getByLabel('Email address').fill(email);
  if (password) await page.getByRole('textbox', { name: 'Password' }).fill(password);
  await page.getByRole('button', { name: 'Login' }).click();
}

test.describe('REQ-101 Sign in: acceptance criteria not covered by the first suite', () => {
  test('AC1: the main menu shows the first AND last name of the customer who signed in', { tag: ['@REQ-101'] }, async ({ page, request }) => {
    
    const c = await registerCustomer(request, 'Zelda', 'Quimby');
    await signIn(page, c);
    await expect(page).toHaveURL(/\/account$/);
    await expect(menu(page).getByRole('button', { name: 'Zelda Quimby' })).toBeVisible();
    await expect(menu(page).getByRole('link', { name: 'Sign in' })).toHaveCount(0);
  });

  test('AC1: the signed-in state survives a reload of My account', { tag: ['@REQ-101'] }, async ({ page, customer }) => {
    await signIn(page, customer);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'My account' })).toBeVisible();
    await expect(menu(page).getByRole('button', { name: `${customer.firstName} ${customer.lastName}` })).toBeVisible();
  });

  test('AC1 (API): correct credentials return 200 and a token', { tag: ['@REQ-101'] }, async ({ request, customer }) => {
    const res = await request.post(`${API_URL}/users/login`, { data: { email: customer.email, password: customer.password } });
    expect(res.status()).toBe(200);
    expect((await res.json()).access_token).toBeTruthy();
  });

  for (const [label, mutate] of [
    ['a different password', () => 'Wrong-Password#1'],
    ['the right password with one extra character', (p: string) => `${p}x`],
    ['the right password without its last character', (p: string) => p.slice(0, -1)],
    ['the right password in another letter case', (p: string) => p.toUpperCase()],
  ] as const) {
    test(`AC2: ${label} is refused, stays on Login and does not sign in`, { tag: ['@REQ-101'] }, async ({ page, customer }) => {
      await submitLogin(page, customer.email, mutate(customer.password));
      await expect(page.getByText('Invalid email or password')).toBeVisible();
      await expect(page).toHaveURL(/\/auth\/login$/);
      await expect(menu(page).getByRole('button', { name: `${customer.firstName} ${customer.lastName}` })).toHaveCount(0);
      // Not signed in: My account is out of reach.
      await page.goto('/account');
      await expect(page.getByRole('heading', { name: 'My account' })).toHaveCount(0);
    });
  }

  test('AC2: an empty password is refused and does not sign in', { tag: ['@REQ-101'] }, async ({ page, customer }) => {
    await submitLogin(page, customer.email, '');
    await expect(page).toHaveURL(/\/auth\/login$/);
    await expect(page.getByRole('heading', { name: 'My account' })).toHaveCount(0);
    await expect(menu(page).getByRole('button', { name: `${customer.firstName} ${customer.lastName}` })).toHaveCount(0);
  });

  test('AC2: after a wrong password the correct one still signs in', { tag: ['@REQ-101'] }, async ({ page, customer }) => {
    await submitLogin(page, customer.email, 'Wrong-Password#1');
    await expect(page.getByText('Invalid email or password')).toBeVisible();
    await page.getByRole('textbox', { name: 'Password' }).fill(customer.password);
    await page.getByRole('button', { name: 'Login' }).click();
    await expect(page.getByRole('heading', { name: 'My account' })).toBeVisible();
  });

  test('AC2 (API): a wrong password gets 401 and no token', { tag: ['@REQ-101'] }, async ({ request, customer }) => {
    const res = await request.post(`${API_URL}/users/login`, { data: { email: customer.email, password: 'Wrong-Password#1' } });
    expect(res.status()).toBe(401);
    expect(await res.text()).not.toContain('access_token');
  });

  test('AC2: an unknown email with any password is refused with the same message', { tag: ['@REQ-101'] }, async ({ page, customer }) => {
    await submitLogin(page, `nobody-${customer.email}`, customer.password);
    await expect(page.getByText('Invalid email or password')).toBeVisible();
    await expect(page).toHaveURL(/\/auth\/login$/);
  });

  test('AC3: an empty email shows "Email is required" and no name appears in the menu', { tag: ['@REQ-101'] }, async ({ page, customer }) => {
    await submitLogin(page, '', customer.password);
    await expect(page.getByText('Email is required')).toBeVisible();
    await expect(page).toHaveURL(/\/auth\/login$/);
    await expect(menu(page).getByRole('button', { name: `${customer.firstName} ${customer.lastName}` })).toHaveCount(0);
    await page.goto('/account');
    await expect(page.getByRole('heading', { name: 'My account' })).toHaveCount(0);
  });

  test('AC3: empty email and empty password still shows "Email is required"', { tag: ['@REQ-101'] }, async ({ page }) => {
    await submitLogin(page, '', '');
    await expect(page.getByText('Email is required')).toBeVisible();
    await expect(page).toHaveURL(/\/auth\/login$/);
  });

  test('AC3: "Email is required" goes away once an email is entered', { tag: ['@REQ-101'] }, async ({ page, customer }) => {
    await submitLogin(page, '', customer.password);
    await expect(page.getByText('Email is required')).toBeVisible();
    await page.getByLabel('Email address').fill(customer.email);
    await expect(page.getByText('Email is required')).toHaveCount(0);
    await page.getByRole('button', { name: 'Login' }).click();
    await expect(page.getByRole('heading', { name: 'My account' })).toBeVisible();
  });
});
