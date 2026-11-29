// Test data for Toolshop (aut/). Keep data here, not inline in tests, so a data change is one reviewed edit.

/** The API the Toolshop UI calls. The fault proxy (aut/fault-proxy.mjs) listens here. */
export const API_URL = process.env.API_URL ?? 'http://localhost:8091';

/** Seeded catalogue (REQ-150 reference data). Product ids change on every seed, so look products up by name. */
export const PRODUCTS = {
  pliers: { name: 'Combination Pliers', price: 14.15 },
  boltCutters: { name: 'Bolt Cutters', price: 48.41 },
} as const;

/**
 * Billing address for checkout. Toolshop fills street, city and state from country + postcode + house
 * number, and the API checks the city belongs to the postcode, so only these three are entered.
 */
export const BILLING = { country: 'NL', postcode: '3511AA', houseNumber: '69' } as const;

/** A well-formed test card. Toolshop checks format and expiry, not the number itself. */
export const CARD = { number: '1111-2222-3333-4444', cvv: '123', holder: 'Qa Agent' } as const;

/** MM/YYYY for the month `offset` months from `from` (negative = earlier). Same clock as the app's, so it never goes stale. */
export function expiry(offset: number, from: Date = new Date()): string {
  const d = new Date(from.getFullYear(), from.getMonth() + offset, 1);
  return `${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

/** "$1,234.50" → 1234.5 */
export const money = (text: string) => Number(text.replace(/[^0-9.]/g, ''));
export const usd = (n: number) => `$${n.toFixed(2)}`;
