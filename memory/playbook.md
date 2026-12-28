# Playbook (reflective memory)

Rules for this file:
- **Append and curate. Never rewrite the whole file.** Rewriting erodes detail over time ("context collapse").
- One bullet per lesson, with an ID, hit/miss counters and provenance (the trace or PR that taught it).
- Bullets are added by `qa-improver` through a PR and approved by a person. Bullets with many misses get retired by `qa-gardener`.

---

- [PB-001] Card expiry depends on "today". Always call `page.clock.setFixedTime(FIXED_NOW)` before navigating to checkout, or tests pass today and fail next year. hits: 0 misses: 0 provenance: seed added-by: human
- [PB-002] Sign-in sets an HttpOnly `session` cookie. For API tests, call `POST /api/login` with the `request` fixture first; it keeps the cookie for later calls. hits: 0 misses: 0 provenance: seed added-by: human
- [PB-003] The Pay now button submits a form. Assert the outcome (URL + alert or heading), never a spinner or a timing. hits: 0 misses: 0 provenance: seed added-by: human
- [PB-004] Toolshop (since 2026-11-29): every test registers its own customer (`customer` fixture). Never sign in as the seeded customer@practicesoftwaretesting.com: three wrong passwords lock an account for everyone. hits: 0 misses: 0 provenance: aut-migration added-by: claude
- [PB-005] Checkout Confirm is two clicks: the first checks the payment ("Payment was successful"), the second places the order. Use `confirmOrder()`, which also waits for POST /invoices. hits: 0 misses: 0 provenance: aut-migration added-by: claude
- [PB-006] The billing step pre-fills from the profile and the API rejects a city that doesn't match the postcode. `registerCustomer()` gives the profile the postcode lookup's own address; keep it that way. hits: 0 misses: 0 provenance: aut-migration added-by: claude
- [PB-007] PB-001 to PB-003 describe the retired demo app. Card expiry now uses `expiry(offset)` from skills/data.ts against the real clock (the API checks against server time, so a fixed browser clock would disagree with it). hits: 0 misses: 0 provenance: aut-migration added-by: claude
- [PB-008] In cloud agent sessions `gh pr create` and other `gh pr` porcelain fail with 403 (GraphQL is blocked). After pushing the branch, open the PR with REST: `gh api repos/{owner}/{repo}/pulls -f title=… -f head=<branch> -f base=main -f body=…`, then add the label with `gh api repos/{owner}/{repo}/issues/<n>/labels -f 'labels[]=agent-authored'`. Don't retry the porcelain command. hits: 0 misses: 0 provenance: agent-sessions/2026-12-21T1402-improver.json added-by: qa-improver
