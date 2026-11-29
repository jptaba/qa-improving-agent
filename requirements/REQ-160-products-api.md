---
id: REQ-160
title: Products API contract
status: in-scope
journey: API — product catalogue
contract: requirements/openapi/products.yaml
---

## Acceptance criteria (EARS)
- **AC1:** WHEN a client requests `GET /products` THE SYSTEM SHALL respond `200` with a page of products that matches the `ProductPage` schema in the contract.
- **AC2:** WHEN a client requests `GET /products/{productId}` for an existing product THE SYSTEM SHALL respond `200` with a body that matches the `Product` schema, including `id`, `name`, `price` (number), `in_stock` (boolean), `brand` and `category`.
- **AC3:** WHEN a client requests `GET /products/{productId}` for an id that does not exist THE SYSTEM SHALL respond `404` with `{"message":"Requested item not found"}`.

## Notes
- `openapi/products.yaml` is the part of Toolshop's published API (`/api/documentation`, OpenAPI 3.2) that this requirement freezes, rewritten as OpenAPI 3.1 so Schemathesis can fuzz it.
- A change to the contract needs a new requirement version.
- `npm run contract:fuzz` leaves out three Schemathesis checks that are about input strictness or the trimmed contract, not about these responses; see `scripts/contract-fuzz.mjs` and `escalations/2026-11-29T0702-api-input-strictness.yml`.
