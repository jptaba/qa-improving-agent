# App-under-test options

A survey of self-hostable apps that could serve as this harness's app under test (AUT), done on 2026-12-01.
**Decision: keep Toolshop.** This page is for reference only; nothing here is wired into the harness.

## What the harness needs from an AUT

1. **Runs offline in Docker.** CI and the cloud agent sandboxes can't rely on a public site (the sandbox
   can't reach practicesoftwaretesting.com at all).
2. **The browser talks to a JSON API over HTTP.** `aut/fault-proxy.mjs` plants faults in that traffic. An
   app that renders on the server, or talks gRPC internally, gives the proxy nothing to change.
3. **Deterministic reseed**, so canary runs are comparable.
4. **Enough features** to write many requirements against.
5. **Low exposure in AI training data.** If an app has thousands of public test suites and published
   solutions, the held-out score partly measures recall instead of generalisation.
6. **A licence that allows this use**, and a stack that starts in reasonable time.

## Comparison

| App | Offline Docker | Browser → API | Reseed | Feature breadth | Training-data exposure | Licence | Verdict |
|---|---|---|---|---|---|---|---|
| **Toolshop (current)** | ✅ ~420 MB compressed (sprint5 API + UI) | ✅ Laravel REST, OpenAPI | ✅ `migrate:fresh --seed` | High: catalogue, filters, cart, 5 payment methods, invoices, account, admin | Low (≈200 ★) | ⚠️ Source-available: private, internal, non-commercial use only | **Keep** |
| Spree Commerce | ✅ Postgres + Redis + `ghcr.io/spree/spree` | ✅ Store API | ✅ `spree seed` / `sample-data` CLI | Very high (production shop) | Low | BSD-3 | Best alternative; its e2e checkout needs real Stripe test-mode keys |
| Cypress Real World App | Build our own image (Node + lowdb, small) | ✅ React → Express :3001 | ✅ reseeds on every start | Medium: payments, contacts, notifications | High (≈5.9k ★, official public test suite) | MIT | Light and fast, but held-out scores would be inflated |
| OWASP Juice Shop | ✅ ~125 MB, starts in seconds | ✅ | Restart the container | Medium–high | Very high (≈14.6k ★, solutions published) | MIT | No: hundreds of intentional bugs, so most requirements fail before any fault is planted |
| Restful Booker Platform | ✅ docker-compose | ✅ Java microservices | Partly | Low–medium: bookings, rooms, messages | Medium | GPL-3.0 | Smaller than Toolshop |
| RealWorld / Conduit | Depends on the implementation | ✅ shared API spec | Varies | Low: articles, comments, follows | Very high (≈84k ★) | MIT | Too small and too well known |
| Saleor / Medusa | Saleor 6+ containers; Medusa has no prebuilt image | GraphQL / REST | ✅ | Very high | Low | BSD-3 / MIT | Heavy; GraphQL makes path-based faults harder |
| Online Boutique, dotnet eShop | ✅ | ❌ internal gRPC / server-rendered | — | Medium | Medium | Apache-2.0 / MIT | Proxy can't see the calls it would need to change |
| WebArena shopping (Magento) | 117 GB image (slimmer images exist via WebArena-Verified) | ✅ | Hard | Very high | Medium | Mixed | Impractical |

## Why Toolshop

- It is the only candidate that meets all six needs.
- It is obscure enough that the held-out score means something.
- Toolshop also publishes a `sprint5-with-bugs` build (`SPRINT=sprint5-with-bugs`) with real, unplanted bugs.
  That could become an extra measurement later. It is not used today.

## Notes on Toolshop itself

- **Licence.** The licence allows viewing, copying and running the software for private, internal and
  non-commercial purposes. This repo only references Toolshop's published Docker images and does not copy its
  source. Commercial use or a publicly hosted copy would need Testsmith's written permission.
- **Startup is not a problem in CI.** The whole `.github/actions/toolshop` step (Node, `npm ci`, Chromium,
  image pull, seed, UI ready) took 58 s in the nightly run on 2026-11-30.
- **Upstream has no faster UI image.** Upstream's `docker-compose.prod.yml` runs the same `ng serve`
  dev server as `aut/toolshop/docker-compose.yml`. The cloud explorer's failures were a missing Docker daemon,
  not image size.
- **Image tags float.** The compose file uses `latest`; the newest tag on 2026-12-01 was `2.5`
  (2026-09-09). Pinning would stop an upstream release from changing the app under the canary.

## If we ever add a second AUT

The strongest use of another app is **evaluation only**: score a suite tuned on Toolshop against an app it has
never seen. Spree is the best fit, once a Stripe test account is available.

## Sources

- [Toolshop (practice-software-testing)](https://github.com/testsmith-io/practice-software-testing); images on Docker Hub under `testsmith/practice-software-testing-*`
- [Spree Next.js storefront e2e testing](https://spreecommerce.org/docs/developer/storefront/nextjs/testing)
- [Cypress Real World App](https://github.com/cypress-io/cypress-realworld-app)
- [OWASP Juice Shop](https://github.com/juice-shop/juice-shop)
- [Restful Booker Platform](https://github.com/mwinteringham/restful-booker-platform)
- [RealWorld](https://github.com/gothinkster/realworld)
- [Medusa vs Saleor self-hosting](https://selfhosting-sh.pages.dev/compare/medusa-vs-saleor/)
- [WebArena](https://github.com/web-arena-x/webarena), [WebArena-Verified](https://github.com/ServiceNow/webarena-verified)
- [Awesome sites to test on](https://github.com/BMayhew/awesome-sites-to-test-on)
