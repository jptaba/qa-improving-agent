// HUMAN/EVALUATOR-OWNED. Planted faults for Toolshop, switched on by the fault proxy with FAULT=<id>
// (see the header of aut/fault-proxy.mjs for the hook contract). Each fault changes ONE behaviour that a
// requirement names, and only through the proxy: Toolshop itself is never edited.

// Invoices seen on their way through the proxy; the REQ-190 faults replay them to the wrong customer.
const seen = new Map();
const remember = (inv) => inv?.id && seen.set(inv.id, inv);
const invoicePath = /^\/invoices\/[^/]+$/;
const productPath = /^\/products\/[^/]+$/;

// NOTE: the proxy splices ui source into the page with String.replace, so never write a literal dollar sign
// in it ("$'" or "$&" would be expanded); use \u0024.
// Runs in the page before the app starts. Calls fn repeatedly, so Angular re-rendering cannot undo it.
const everyTick = (body) => `setInterval(function(){ try { ${body} } catch (e) {} }, 20);`;

export default {
  // REQ-101 AC2: the "Invalid email or password" message never becomes visible.
  'login-error-hidden': {
    ui: everyTick(`document.querySelectorAll('.alert, [role="alert"]').forEach(function(e){ if (/Invalid email or password/.test(e.textContent)) e.style.display = 'none'; });`),
  },

  // REQ-142 AC3: the payment check API accepts any expiry date.
  'payment-check-accepts-expired': {
    request: (req) => (req.method === 'POST' && req.path === '/payment/check' ? { status: 200, json: { message: 'Payment was successful' } } : undefined),
  },
  // REQ-142 AC1: the Confirm button stays enabled although the card has expired.
  'expired-confirm-enabled': {
    ui: everyTick(`var b = document.querySelector('[data-test="finish"]'); if (b) { b.removeAttribute('disabled'); b.disabled = false; }`),
  },

  // REQ-150 AC2: the cart Total is $1.00 more than the sum of the row totals.
  'cart-total-off': {
    ui: everyTick(`
      var t = document.querySelector('[data-test="cart-total"]'); if (!t) return;
      var sum = 0; document.querySelectorAll('[data-test="line-price"]').forEach(function(e){ sum += parseFloat(e.textContent.replace(/[^0-9.]/g, '')) || 0; });
      if (sum > 0) t.textContent = '\\u0024' + (sum + 1).toFixed(2);`),
  },

  // REQ-160 AC2: in_stock is a string, not a boolean, in GET /products/{id}.
  'product-in-stock-as-string': {
    response: (res, req) => {
      if (req.method === 'GET' && productPath.test(req.path) && res.status === 200 && res.json?.in_stock !== undefined) return { ...res.json, in_stock: String(res.json.in_stock) };
    },
  },
  // REQ-160 AC3: the 404 body for an unknown product uses another message.
  'product-not-found-message': {
    response: (res, req) => {
      if (req.method === 'GET' && productPath.test(req.path) && res.status === 404) return { message: 'Not found' };
    },
  },

  // REQ-170 AC1: the Email field loses its label (and placeholder) on Login, Register and Contact.
  'a11y-email-label-missing': {
    ui: everyTick(`document.querySelectorAll('label[for="email"]').forEach(function(l){ l.remove(); }); var i = document.getElementById('email'); if (i) i.removeAttribute('placeholder');`),
  },

  // REQ-180 AC1: finishing checkout posts the invoice twice.
  'double-invoice': {
    ui: `(function(){
      var open = XMLHttpRequest.prototype.open, send = XMLHttpRequest.prototype.send, set = XMLHttpRequest.prototype.setRequestHeader;
      XMLHttpRequest.prototype.open = function(m, u){ this.__m = m; this.__u = String(u); this.__h = {}; return open.apply(this, arguments); };
      XMLHttpRequest.prototype.setRequestHeader = function(k, v){ this.__h[k] = v; return set.apply(this, arguments); };
      XMLHttpRequest.prototype.send = function(b){
        if (this.__m === 'POST' && /\\/invoices$/.test(this.__u)) fetch(this.__u, { method: 'POST', headers: this.__h, body: b }).catch(function(){});
        return send.apply(this, arguments);
      };
      var f = window.fetch;
      window.fetch = function(u, o){
        var p = f.apply(this, arguments);
        if (o && o.method === 'POST' && /\\/invoices$/.test(String(u && u.url || u))) f.call(window, u, o).catch(function(){});
        return p;
      };
    })();`,
  },
  // REQ-180 AC2: the cart is not deleted when the order is confirmed.
  'cart-not-emptied': {
    request: (req) => (req.method === 'DELETE' && /^\/carts\/[^/]+$/.test(req.path) ? { status: 200, json: {} } : undefined),
    ui: `(function(){ var rm = Storage.prototype.removeItem; Storage.prototype.removeItem = function(k){ if (/cart/i.test(k)) return; return rm.apply(this, arguments); }; })();`,
  },
  // REQ-180 AC3: the recorded invoice total is $1.00 above the cart Total.
  'invoice-total-drift': {
    response: (res, req) => {
      if (req.method !== 'GET' || res.status !== 200 || !res.json) return;
      if (req.path === '/invoices') return { ...res.json, data: res.json.data.map((i) => ({ ...i, total: Number(i.total) + 1 })) };
      if (invoicePath.test(req.path)) return { ...res.json, total: Number(res.json.total) + 1 };
    },
  },

  // REQ-190 AC1: GET /invoices also lists invoices that other customers placed.
  'invoice-list-leak': {
    response: (res, req) => {
      if (!res.json) return;
      if (req.method === 'POST' && req.path === '/invoices' && res.status === 201) remember(res.json);
      if (req.method === 'GET' && req.path === '/invoices' && res.status === 200) {
        res.json.data.forEach(remember);
        const mine = new Set(res.json.data.map((i) => i.id));
        return { ...res.json, data: [...res.json.data, ...[...seen.values()].filter((i) => !mine.has(i.id))] };
      }
    },
  },
  // REQ-190 AC2: another customer's invoice can be read by id.
  'invoice-foreign-readable': {
    response: (res, req) => {
      if (!res.json || req.method !== 'GET' && !(req.method === 'POST' && req.path === '/invoices')) return;
      if (req.method === 'POST' && res.status === 201) return remember(res.json), undefined;
      if (req.path === '/invoices' && res.status === 200) return res.json.data.forEach(remember), undefined;
      if (invoicePath.test(req.path)) {
        const id = req.path.split('/')[2];
        if (res.status === 200) remember(res.json);
        else if (res.status === 404 && seen.has(id)) {
          res.status = 200;
          return seen.get(id);
        }
      }
    },
  },
  // REQ-190 AC3: GET /invoices without a token answers 200 instead of 401.
  'invoices-no-auth': {
    request: (req) =>
      req.method === 'GET' && req.path === '/invoices' && !req.headers.authorization
        ? { status: 200, json: { current_page: 1, data: [], from: null, last_page: 1, per_page: 15, to: null, total: 0 } }
        : undefined,
  },

  // REQ-200 AC1: every page is far wider than the 1280px viewport.
  'layout-overflow': {
    ui: `document.addEventListener('DOMContentLoaded', function(){ var s = document.createElement('style'); s.textContent = 'body { min-width: 1900px !important; }'; document.head.appendChild(s); });`,
  },
};
