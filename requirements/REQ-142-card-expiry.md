---
id: REQ-142
title: Refuse an expired credit card at payment
status: in-scope
journey: Cart → Sign in → Billing address → Payment
---

## Acceptance criteria (EARS)
- **AC1:** WHEN the customer pays by Credit Card AND enters an expiration date (MM/YYYY) whose month is before the current month THE SYSTEM SHALL show "Expiration date must be in the future." AND keep the Confirm button disabled.
- **AC2:** WHEN the customer pays by Credit Card with an expiration date in a later month AND selects Confirm THE SYSTEM SHALL show "Payment was successful", AND WHEN they select Confirm again THE SYSTEM SHALL show "Thanks for your order! Your invoice number is INV-…".
- **AC3:** WHEN a client posts a credit-card payment to `POST /payment/check` with an expiration date whose month is before the current month THE SYSTEM SHALL respond `422`.

## In scope
- The Payment step of checkout, payment method Credit Card, and the payment check API it calls.

## Out of scope
- Other payment methods. Card number checksum validation.

## Open question
- A card expiring in the **current** month: the page accepts it, the API rejects it ("must be a date after today") and the page then shows "Unknown error". Not a criterion until the owner decides which is right. See `escalations/2026-11-29T0700-current-month-card.yml`.
