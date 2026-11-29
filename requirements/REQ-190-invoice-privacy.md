---
id: REQ-190
title: Customers see only their own invoices
status: in-scope
journey: My account › Invoices; API
---

## Acceptance criteria (EARS)
- **AC1:** WHEN a customer lists their invoices (`GET /invoices`, or My account › Invoices) THE SYSTEM SHALL return only invoices that customer placed.
- **AC2:** WHEN a customer requests `GET /invoices/{invoiceId}` for an invoice another customer placed THE SYSTEM SHALL respond `404` with `{"message":"Requested item not found"}`.
- **AC3:** WHEN a client without a token requests `GET /invoices` THE SYSTEM SHALL respond `401`.
