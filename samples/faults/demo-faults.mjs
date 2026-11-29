// DEMO fault for samples/output/2-caught-bug-run only. Not part of the sealed catalogue and never used
// by the canary: it exists so anyone can watch the suite catch a planted bug end to end.
//   FAULT=demo-cart-total FAULTS_MODULE=samples/faults/demo-faults.mjs npx playwright test
export default {
  // REQ-150: the cart shows every unit price 10% too high, so row totals and the Total stop adding up
  // to the catalogue prices.
  'demo-cart-total': {
    response(res, req) {
      if (req.method === 'GET' && /^\/carts\/[^/]+$/.test(req.path) && res.json?.cart_items) {
        for (const it of res.json.cart_items) if (it.product) it.product.price = Math.round(it.product.price * 110) / 100;
        return res.json;
      }
    },
  },
};
