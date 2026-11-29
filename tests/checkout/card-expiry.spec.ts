import { test, expect, addToCart, checkoutToPayment, fillCard, confirmOrder } from '../../skills/fixtures';
import { API_URL, CARD, PRODUCTS, expiry } from '../../skills/data';

test.describe('REQ-142 Refuse an expired credit card', () => {
  test('last month: "Expiration date must be in the future." and Confirm stays disabled', { tag: ['@REQ-142'] }, async ({ signedInPage: page, request }) => {
    await addToCart(page, request, PRODUCTS.pliers.name);
    await checkoutToPayment(page);
    await fillCard(page, expiry(-1));
    await expect(page.getByText('Expiration date must be in the future.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Confirm' })).toBeDisabled();
  });

  test('a year ago is refused the same way', { tag: ['@REQ-142'] }, async ({ signedInPage: page, request }) => {
    await addToCart(page, request, PRODUCTS.pliers.name);
    await checkoutToPayment(page);
    await fillCard(page, expiry(-12));
    await expect(page.getByText('Expiration date must be in the future.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Confirm' })).toBeDisabled();
  });

  test('next month: payment succeeds and the order is placed', { tag: ['@REQ-142'] }, async ({ signedInPage: page, request }) => {
    await addToCart(page, request, PRODUCTS.pliers.name);
    await checkoutToPayment(page);
    await fillCard(page, expiry(1));
    await expect(page.getByText('Expiration date must be in the future.')).toHaveCount(0);
    expect(await confirmOrder(page)).toMatch(/^INV-\d+$/);
  });

  test('the payment check API answers 422 for last month and 200 for next month', { tag: ['@REQ-142'] }, async ({ request }) => {
    const pay = (expiration_date: string) =>
      request.post(`${API_URL}/payment/check`, {
        headers: { accept: 'application/json' },
        data: { payment_method: 'credit-card', payment_details: { credit_card_number: CARD.number, expiration_date, cvv: CARD.cvv, card_holder_name: CARD.holder } },
      });
    expect((await pay(expiry(-1))).status()).toBe(422);
    const ok = await pay(expiry(1));
    expect(ok.status()).toBe(200);
    expect(await ok.json()).toEqual({ message: 'Payment was successful' });
  });
});
