---
id: REQ-170
title: Accessible pages
status: in-scope
journey: Login, Register, Contact, Cart
---

## Acceptance criteria (EARS)
- **AC1:** THE SYSTEM SHALL give every form field on the Login, Register and Contact pages and on the Billing address and Payment steps of checkout an accessible name.
- **AC2:** THE SYSTEM SHALL have no automatically detectable WCAG 2.2 A/AA violations on the Login, Register, Contact, Home and Cart pages other than the known issues below.

## Known issues (accepted until the owner decides; each one is escalated)
| Id | axe rule | Where | Escalation |
| --- | --- | --- | --- |
| KI-1 | `button-name` | the show/hide password button on Login and Register has no accessible name | `escalations/2026-11-29T0701-a11y-known-issues.yml` |
| KI-2 | `label-content-name-mismatch` | the language selector and the cart link (named "cart", shows only the count) in the header | same |
| KI-3 | `list` | password rules on Register, category filters on Home | same |

A known issue is checked to stay *only* where it is listed: the same rule failing anywhere else is a violation.

## Notes
- Automated checks catch only part of real accessibility issues. Keep the manual checklist (`docs/a11y-manual-checklist.md`).
