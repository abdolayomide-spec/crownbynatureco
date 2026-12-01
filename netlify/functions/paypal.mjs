import { getStore } from '@netlify/blobs';
const E = process.env;
const BASE = E.PAYPAL_ENV === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
const num = v => (v !== undefined && v !== '' && !isNaN(+v) ? +v : null);
const cfg = () => {
  const price = num(E.PRODUCT_PRICE), shipping = num(E.SHIPPING_FLAT), taxRate = num(E.TAX_RATE), taxState = (E.TAX_STATE || '').trim().toUpperCase(), freeOver = num(E.FREE_SHIPPING_OVER);
  return { clientId: E.PAYPAL_CLIENT_ID || '', price, compare: num(E.COMPARE_PRICE), shipping, freeOver, taxRate, taxState,
    ready: !!(E.PAYPAL_CLIENT_ID && E.PAYPAL_CLIENT_SECRET && price > 0 && shipping !== null && taxRate !== null && (taxRate === 0 || /^[A-Z]{2}$/.test(taxState))) };
};
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const d = c => (c / 100).toFixed(2);
async function token() {
  const r = await fetch(BASE + '/v1/oauth2/token', { method: 'POST',
    headers: { Authorization: 'Basic ' + btoa(E.PAYPAL_CLIENT_ID + ':' + E.PAYPAL_CLIENT_SECRET), 'content-type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials' });
  return (await r.json()).access_token;
}
const verify = (o, rec) => {
  const cap = o?.purchase_units?.[0]?.payments?.captures?.[0];
  return o?.status === 'COMPLETED' && cap?.status === 'COMPLETED' && cap.amount.currency_code === 'USD' && cap.amount.value === rec.total ? cap : null;
};
const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
async function mail(to, subject, html) {
  const r = await fetch('https://api.resend.com/emails', { method: 'POST',
    headers: { Authorization: 'Bearer ' + E.RESEND_API_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ from: E.FROM_EMAIL, to, subject, html }) });
  return r.ok;
}
async function notify(o) {
  if (!E.RESEND_API_KEY || !E.FROM_EMAIL || !E.NOTIFY_EMAIL) return false;
  const u = o.customer;
  const rows = `<p><b>Order ID:</b> ${esc(o.orderID)}<br><b>Product:</b> ${esc(o.product)} x ${o.qty}<br><b>Subtotal:</b> $${o.subtotal} &nbsp; <b>Shipping:</b> $${o.shipping} &nbsp; <b>Tax:</b> $${o.tax}<br><b>Total:</b> $${o.total}</p>`;
  const ship = `<p><b>Ship to:</b><br>${esc(u.name)}<br>${esc(u.address)}<br>${esc(u.city)}, ${esc(u.state)} ${esc(u.zip)}<br>${esc(u.email)}</p>`;
  try {
    const a = await mail(E.NOTIFY_EMAIL.split(',').map(x => x.trim()), 'New paid order ' + o.orderID, '<h2>New paid order</h2>' + rows + ship);
    const b = await mail(u.email, 'Your Crown of Ayiti order', '<h2>Thank you for your order</h2>' + rows + ship + '<p>Questions? Email crownbynature@gmail.com with your order ID.</p>');
    return a && b;
  } catch { return false; }
}
export default async (req) => {
  const c = cfg(), store = getStore('orders');
  if (req.method === 'GET') {
    const auth = req.headers.get('authorization');
    if (E.ADMIN_TOKEN && auth === 'Bearer ' + E.ADMIN_TOKEN) {
      const { blobs } = await store.list(); const out = [];
      for (const b of blobs) out.push(await store.get(b.key, { type: 'json' }));
      return J(out.filter(o => o.status === 'paid'));
    }
    return J({ clientId: c.clientId, price: c.price, compare: c.compare, shipping: c.shipping, taxRate: c.taxRate, taxState: c.taxState, freeOver: c.freeOver, ready: c.ready });
  }
  if (!c.ready) return J({ error: 'Store not configured' }, 503);
  let b; try { b = await req.json(); } catch { return J({ error: 'Bad request' }, 400); }
  const tk = await token(), H = { Authorization: 'Bearer ' + tk, 'content-type': 'application/json' };

  if (b.action === 'create') {
    const qty = Number(b.qty), u = b.customer || {};
    const ok = Number.isInteger(qty) && qty >= 1 && qty <= 10 && String(u.name || '').trim().length >= 2 &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(u.email || '') && String(u.address || '').trim().length >= 4 &&
      String(u.city || '').trim().length >= 2 && /^[A-Z]{2}$/.test(u.state || '') && /^\d{5}(-\d{4})?$/.test(u.zip || '');
    if (!ok) return J({ error: 'Invalid order details' }, 400);
    const unit = Math.round(c.price * 100), sub = unit * qty, ship = (c.freeOver !== null && sub > Math.round(c.freeOver * 100)) ? 0 : Math.round(c.shipping * 100), tax = (c.taxRate > 0 && u.state === c.taxState) ? Math.round(sub * c.taxRate) : 0, total = sub + ship + tax;
    const r = await fetch(BASE + '/v2/checkout/orders', { method: 'POST', headers: { ...H, 'PayPal-Request-Id': crypto.randomUUID() },
      body: JSON.stringify({ intent: 'CAPTURE', purchase_units: [{ description: 'Crown of Ayiti Haitian Castor Oil 4 fl oz x' + qty,
        amount: { currency_code: 'USD', value: d(total), breakdown: { item_total: { currency_code: 'USD', value: d(sub) }, shipping: { currency_code: 'USD', value: d(ship) }, tax_total: { currency_code: 'USD', value: d(tax) } } },
        shipping: { name: { full_name: u.name }, address: { address_line_1: u.address, admin_area_2: u.city, admin_area_1: u.state, postal_code: u.zip, country_code: 'US' } } }] }) });
    const o = await r.json();
    if (!o.id) return J({ error: 'Could not create order' }, 502);
    await store.setJSON(o.id, { orderID: o.id, status: 'pending', product: '100% Pure Haitian Castor Oil 4 fl oz', qty, customer: u, subtotal: d(sub), shipping: d(ship), tax: d(tax), total: d(total), createdAt: new Date().toISOString() });
    return J({ id: o.id });
  }

  if (b.action === 'capture') {
    const id = String(b.orderID || '');
    if (!/^[A-Z0-9]{10,30}$/.test(id)) return J({ error: 'Bad order' }, 400);
    const rec = await store.get(id, { type: 'json' });
    if (!rec) return J({ error: 'Unknown order' }, 404);
    if (rec.status === 'paid') return J({ paid: true, orderID: id });
    let r = await fetch(BASE + '/v2/checkout/orders/' + id + '/capture', { method: 'POST', headers: { ...H, 'PayPal-Request-Id': 'cap-' + id }, body: '{}' });
    let o = await r.json();
    if (!r.ok) { o = await (await fetch(BASE + '/v2/checkout/orders/' + id, { headers: H })).json(); }
    const cap = verify(o, rec);
    if (!cap) { await store.setJSON(id, { ...rec, status: 'unverified', checkedAt: new Date().toISOString() }); return J({ paid: false }); }
    const paid = { ...rec, status: 'paid', paypalCaptureId: cap.id, payerEmail: o.payer?.email_address || null, paidAt: new Date().toISOString() };
    await store.setJSON(id, paid);
    const notified = await notify(paid);
    if (!notified) await store.setJSON(id, { ...paid, notified: false });
    return J({ paid: true, orderID: id });
  }
  return J({ error: 'Bad request' }, 400);
};
