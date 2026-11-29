---
id: REQ-101
title: Sign in with email and password
status: in-scope
journey: Sign in → My account
---

## Acceptance criteria (EARS)
- **AC1:** WHEN a registered customer submits their correct email address and password on the Login page THE SYSTEM SHALL open the "My account" page AND show the customer's first and last name in the main menu.
- **AC2:** WHEN a customer submits a wrong password THE SYSTEM SHALL keep them on the Login page AND show "Invalid email or password".
- **AC3:** WHEN a customer selects Login with the email address empty THE SYSTEM SHALL show "Email is required" AND not sign them in.

## In scope
- The Login page (`/auth/login`) of Toolshop, for customer accounts.

## Out of scope
- Account lock-out after repeated failures, password reset, TOTP, social login, admin accounts.

## Notes
- Customers are registered through the API for each test (`POST /users/register`), so tests never share an account or trip the lock-out.
