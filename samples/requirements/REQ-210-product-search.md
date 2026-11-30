---
id: REQ-210
title: Search the catalogue by product name
status: in-scope
journey: Home → Search → Product list
---

<!-- SAMPLE requirement. Copy it into requirements/ to see the whole loop run on a new requirement
     (see samples/README.md). Behaviour below was observed on the seeded Toolshop catalogue. -->

## Acceptance criteria (EARS)
- **AC1:** WHEN the customer enters a search term on the Home page and submits the search THE SYSTEM SHALL show the caption "Searched for: <term>" AND the count "<n> products found for '<term>'" AND list exactly those <n> products, each with a name that contains the term (case-insensitive).
- **AC2:** WHEN the search term matches no product name THE SYSTEM SHALL show "There are no products found." AND list no products.
- **AC3:** WHEN the customer resets the search THE SYSTEM SHALL remove the "Searched for" caption AND show the first page of the full catalogue again.
- **AC4:** THE SYSTEM SHALL answer `GET /products/search?q=<term>` with HTTP 200 and a page of products whose names contain the term.

## Reference data (seeded catalogue)
| Search term | Products listed |
| --- | --- |
| pliers | Combination Pliers, Pliers, Long Nose Pliers, Slip Joint Pliers |
| zzzqqq | none |

The full catalogue's first page lists 9 products.

## Out of scope
- Sorting, price-range, category, brand and eco filters.
- Pagination of search results.

## Note for test authors
- The count line can briefly show the previous total while the search request is in flight (once seen as "45 products found for 'pliers'" before settling on 4). Wait for the listed products to settle before reading it.
