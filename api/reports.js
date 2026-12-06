// Private sales history for the owner's HQ reports (/hq-7c4e). Read-only. Locked with BACKFILL_TOKEN (x-key header).
//   GET /api/reports?from=2025-01-01  -> every paid sale since that day, one row per product line, plus refunds.
// The page does all grouping (period, day/week/month, product, site, source), so changing a filter needs no new request.
// Products are read from each order's Stripe line items, so a new product or test sold through this Stripe
// account shows up on its own. Sales made elsewhere (old stores, other platforms) come from _lib/history.json.
const crypto = require('crypto');
const { OFFERS } = require('./_lib/catalog.js');
const HISTORY = require('./_lib/history.json');

function tokenOk(given) {
  const want = (process.env.BACKFILL_TOKEN || '').trim();
  if (!want || !given) return false;
  return crypto.timingSafeEqual(crypto.createHash('sha256').update(String(given)).digest(), crypto.createHash('sha256').update(want).digest());
}
async function stripe(path) {
  const res = await fetch('https://api.stripe.com/v1/' + path, { headers: { Authorization: 'Bearer ' + (process.env.STRIPE_SECRET_KEY || '').trim() } });
  const data = await res.json();
  if (!res.ok) throw new Error((data.error && data.error.message) || 'Stripe request failed');
  return data;
}
async function all(path, max) {
  const out = []; let after = null;
  for (let i = 0; i < max; i++) {
    const r = await stripe(path + (after ? '&starting_after=' + after : ''));
    out.push(...r.data); if (!r.has_more) return { rows: out, complete: true };
    after = r.data[r.data.length - 1].id;
  }
  return { rows: out, complete: false };
}

// Lines of an order when Stripe has no line items (should not happen): rebuild them from the catalog.
function fallbackLines(s) {
  const m = s.metadata || {}, lang = m.page === 'es' ? 'es' : 'en', total = (s.amount_total || 0) / 100;
  const keys = (m.items || '').split(',').filter((k) => OFFERS[lang][k]);
  if (!keys.length) return [{ name: lang === 'es' ? OFFERS.es.main.name : OFFERS.en.main.name, qty: 1, amount: total }];
  const list = keys.reduce((a, k) => a + OFFERS[lang][k].amount, 0) || 1;
  return keys.map((k) => ({ name: OFFERS[lang][k].name, qty: 1, amount: total * OFFERS[lang][k].amount / list }));
}

// Short cache per server instance: the page reloads often, Stripe history changes slowly.
let cache = null;

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  if (!tokenOk(req.headers['x-key'])) return res.status(404).json({ error: 'not found' });
  const q = req.query || {};
  const fromDay = /^\d{4}-\d{2}-\d{2}$/.test(q.from || '') ? q.from : '2025-01-01';
  const from = Math.floor(Date.parse(fromDay + 'T00:00:00Z') / 1000);
  const fresh = q.fresh === '1';
  if (!fresh && cache && cache.from <= from && Date.now() - cache.at < 5 * 60 * 1000) {
    return res.status(200).json(Object.assign({}, cache.body, { cached: true }));
  }
  try {
    const list = 'checkout/sessions?limit=100&status=complete&created[gte]=' + from;
    const [sessions, refunds] = await Promise.all([
      all(list + '&expand[]=data.line_items', 40).catch(() => all(list, 40)), // without line items, the catalog fallback names the products
      all('refunds?limit=100&created[gte]=' + from, 10),
    ]);
    const refundedBy = {};
    refunds.rows.filter((r) => r.status === 'succeeded' || r.status === 'pending').forEach((r) => {
      if (r.payment_intent) refundedBy[r.payment_intent] = (refundedBy[r.payment_intent] || 0) + r.amount / 100;
    });

    const sales = [];
    sessions.rows.filter((s) => s.payment_status === 'paid').forEach((s) => {
      const m = s.metadata || {}, cd = s.customer_details || {};
      const total = (s.amount_total || 0) / 100;
      const li = (s.line_items && s.line_items.data) || [];
      let lines = li.length
        ? li.map((l) => ({ name: l.description || (l.price && l.price.nickname) || 'unnamed product', qty: l.quantity || 1, amount: (l.amount_total || 0) / 100 }))
        : fallbackLines(s);
      // shipping or tax sit outside line items: spread them over the lines so revenue matches what was paid
      const linesSum = lines.reduce((a, l) => a + l.amount, 0);
      if (linesSum > 0 && Math.abs(linesSum - total) > 0.005) lines = lines.map((l) => Object.assign(l, { amount: l.amount * total / linesSum }));
      const refunded = refundedBy[s.payment_intent] || 0;
      lines.forEach((l) => {
        const share = total ? l.amount / total : 0;
        sales.push({
          when: new Date(s.created * 1000).toISOString(),
          order: s.id.slice(-10),
          product: l.name, qty: l.qty,
          amount: Math.round(l.amount * 100) / 100,
          refunded: Math.round(refunded * share * 100) / 100,
          currency: (s.currency || 'usd').toUpperCase(),
          store: m.page === 'es' ? 'hijamayor.com' : (s.payment_link ? 'payment link' : 'eldestdaughtercore.com'),
          source: m.source || (s.payment_link ? 'payment link' : 'not tracked'),
          campaign: m.campaign || '',
          country: (cd.address || {}).country || '',
        });
      });
    });
    (HISTORY.sales || []).forEach((h) => {
      if (Date.parse(h.when) / 1000 < from) return;
      sales.push({ when: h.when, order: 'h' + h.when.replace(/\D/g, '').slice(-10), product: h.product, qty: h.qty || 1, amount: h.amount, refunded: h.refunded || 0,
        currency: 'USD', store: h.store, source: h.source || 'not tracked', campaign: '', country: h.country || '' });
    });
    sales.sort((a, b) => (a.when < b.when ? -1 : 1));
    const body = { generated: new Date().toISOString(), from: fromDay, complete: sessions.complete && refunds.complete, sales };
    cache = { at: Date.now(), from, body };
    return res.status(200).json(body);
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
};
