import { test, expect, signIn } from '../../skills/fixtures';

test.describe('REQ-101 Sign in', () => {
  test('correct email and password open My account with the customer name in the menu', { tag: ['@REQ-101'] }, async ({ page, customer }) => {
    await signIn(page, customer);
    await expect(page).toHaveURL(/\/account$/);
    await expect(page.getByRole('menubar', { name: 'Main menu' }).getByRole('button', { name: `${customer.firstName} ${customer.lastName}` })).toBeVisible();
  });

  test('a wrong password stays on Login and shows "Invalid email or password"', { tag: ['@REQ-101'] }, async ({ page, customer }) => {
    await page.goto('/auth/login');
    await page.getByLabel('Email address').fill(customer.email);
    await page.getByRole('textbox', { name: 'Password' }).fill('Wrong-Password#1');
    await page.getByRole('button', { name: 'Login' }).click();
    await expect(page.getByText('Invalid email or password')).toBeVisible();
    await expect(page).toHaveURL(/\/auth\/login$/);
    await expect(page.getByRole('heading', { name: 'Login' })).toBeVisible();
  });

  test('an empty email shows "Email is required" and does not sign in', { tag: ['@REQ-101'] }, async ({ page, customer }) => {
    await page.goto('/auth/login');
    await page.getByRole('textbox', { name: 'Password' }).fill(customer.password);
    await page.getByRole('button', { name: 'Login' }).click();
    await expect(page.getByText('Email is required')).toBeVisible();
    await expect(page).toHaveURL(/\/auth\/login$/);
  });
});
