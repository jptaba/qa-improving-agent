import { test, expect, productId } from '../../skills/fixtures';
import { API_URL, PRODUCTS } from '../../skills/data';

// REQ-160: the frozen contract is requirements/openapi/products.yaml. These checks pin the fields the
// requirement names; `npm run contract:fuzz` (Schemathesis) covers the whole schema.
const isProduct = (p: Record<string, unknown>) => {
  expect(typeof p.id).toBe('string');
  expect(typeof p.name).toBe('string');
  expect(typeof p.price).toBe('number');
  expect(typeof p.in_stock).toBe('boolean');
  expect(p.brand).toEqual(expect.objectContaining({ id: expect.any(String), name: expect.any(String) }));
  expect(p.category).toEqual(expect.objectContaining({ id: expect.any(String), name: expect.any(String) }));
};

test.describe('REQ-160 Products API contract', () => {
  test('GET /products answers a page of products', { tag: ['@REQ-160'] }, async ({ request }) => {
    const res = await request.get(`${API_URL}/products`, { params: { page: 1 } });
    expect(res.status()).toBe(200);
    const page = await res.json();
    for (const k of ['current_page', 'last_page', 'per_page', 'total']) expect(typeof page[k]).toBe('number');
    expect(page.current_page).toBe(1);
    expect(page.data.length).toBeGreaterThan(0);
    page.data.forEach(isProduct);
  });

  test('GET /products/{id} answers the product', { tag: ['@REQ-160'] }, async ({ request }) => {
    const id = await productId(request, PRODUCTS.pliers.name);
    const res = await request.get(`${API_URL}/products/${id}`);
    expect(res.status()).toBe(200);
    const p = await res.json();
    isProduct(p);
    expect(p).toEqual(expect.objectContaining({ id, name: PRODUCTS.pliers.name, price: PRODUCTS.pliers.price }));
  });

  test('GET /products/{id} for an unknown id answers 404 Requested item not found', { tag: ['@REQ-160'] }, async ({ request }) => {
    const res = await request.get(`${API_URL}/products/01NOSUCHPRODUCT0000000000`, { headers: { accept: 'application/json' } });
    expect(res.status()).toBe(404);
    expect(await res.json()).toEqual({ message: 'Requested item not found' });
  });
});
