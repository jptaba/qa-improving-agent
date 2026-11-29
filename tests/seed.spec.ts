// Seed test for Playwright's planner/generator agents: it shows how to reach a signed-in starting state
// with a customer of your own. Agents copy this setup rather than inventing their own.
import { test, expect } from '../skills/fixtures';

test('seed: a fresh customer is signed in on My account', async ({ signedInPage: page, customer }) => {
  await expect(page.getByRole('heading', { name: 'My account' })).toBeVisible();
  await expect(page.getByRole('button', { name: `${customer.firstName} ${customer.lastName}` })).toBeVisible();
});
