---
id: REQ-150
title: Cart totals add up
status: in-scope
journey: Product → Cart
---

## Acceptance criteria (EARS)
- **AC1:** WHEN the customer adds a product to the cart THE SYSTEM SHALL show, on the Cart step of checkout, a row for it with its quantity, its unit price and a row total equal to quantity × unit price.
- **AC2:** THE SYSTEM SHALL show a cart Total equal to the sum of the row totals.
- **AC3:** WHEN the customer changes the quantity of a row in the cart THE SYSTEM SHALL update that row total and the cart Total.

## Reference data (seeded catalogue)
| Product | Unit price |
| --- | --- |
| Combination Pliers | $14.15 |
| Bolt Cutters | $48.41 |

## Out of scope
- Discounts, rental products and the "eco" discount.
