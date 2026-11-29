---
id: REQ-180
title: One order per checkout
status: in-scope
journey: Cart → Payment → Order confirmation
---

## Acceptance criteria (EARS)
- **AC1:** WHEN the customer completes checkout THE SYSTEM SHALL create exactly one invoice for that cart, visible in My account › Invoices and through `GET /invoices`.
- **AC2:** WHEN the order is confirmed THE SYSTEM SHALL empty the cart (the cart link in the main menu no longer shows a count).
- **AC3:** THE SYSTEM SHALL record the invoice total as the cart Total shown at checkout.

## Out of scope
- Guest checkout.
