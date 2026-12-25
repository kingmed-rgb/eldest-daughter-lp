// Private sales history for the owner's HQ reports (/hq-7c4e). Read-only. Served by api/admin.js (same private key),
// because the Hobby plan allows 12 endpoints and api/ already has 12.
//   GET /api/admin?view=reports&from=2025-01-01  -> every paid sale since that day, one row per product line, plus refunds.
// The page does all grouping (period, day/week/month, product, site, source), so changing a filter needs no new request.
// Products are read from each order's Stripe line items, so a new product or test sold through this Stripe
// account shows up on its own. Fees, refunds and lost disputes come from each charge's Stripe balance transaction, so net matches
// Stripe's net volume. Sales made elsewhere (old stores, other platforms) come from _lib/history.json.
const { OFFERS, languageOf } = require('./catalog.js');
const HISTORY = require('./history.json');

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

// The caller (api/admin.js) has already checked the private key.
module.exports = async (req, res) => {
  const q = req.query || {};
  const fromDay = /^\d{4}-\d{2}-\d{2}$/.test(q.from || '') ? q.from : '2025-01-01';
  const from = Math.floor(Date.parse(fromDay + 'T00:00:00Z') / 1000);
  const fresh = q.fresh === '1';
  if (!fresh && cache && cache.from <= from && Date.now() - cache.at < 5 * 60 * 1000) {
    return res.status(200).json(Object.assign({}, cache.body, { cached: true }));
  }
  try {
    const list = 'checkout/sessions?limit=100&status=complete&created[gte]=' + from;
    const [sessions, charges, disputes, account] = await Promise.all([
      all(list + '&expand[]=data.line_items', 40).catch(() => all(list, 40)), // without line items, the catalog fallback names the products
      // Stripe's own ledger for every payment: what reached the balance, the fee, refunds (all in the account's currency)
      all('charges?limit=100&created[gte]=' + from + '&expand[]=data.balance_transaction', 40),
      all('disputes?limit=100&created[gte]=' + from + '&expand[]=data.charge', 5).catch(() => ({ rows: [], complete: true })),
      stripe('account').catch(() => ({})),
    ]);
    // the account's own time zone (Stripe dashboard settings), so days and months match the Stripe dashboard
    const tz = ((account.settings || {}).dashboard || {}).timezone || 'America/New_York';

    const money = {}; // payment intent (or charge) -> { gross, fee, refunded } in dollars
    charges.rows.filter((c) => c.status === 'succeeded' && c.paid).forEach((c) => {
      const bt = c.balance_transaction && typeof c.balance_transaction === 'object' ? c.balance_transaction : null;
      const rate = bt && c.amount ? bt.amount / c.amount : 1; // charge currency -> account currency
      money[c.payment_intent || c.id] = { charge: c, gross: (bt ? bt.amount : c.amount) / 100, fee: (bt ? bt.fee : 0) / 100, refunded: (c.amount_refunded || 0) * rate / 100 };
    });
    // lost disputes: the amount taken back and the dispute fee (reinstatements are included, so a won dispute nets out)
    disputes.rows.forEach((d) => {
      const c = d.charge && typeof d.charge === 'object' ? d.charge : null, k = d.payment_intent || (c && (c.payment_intent || c.id));
      if (!k || !money[k]) return;
      (d.balance_transactions || []).forEach((bt) => { money[k].refunded -= bt.amount / 100; money[k].fee += bt.fee / 100; });
    });

    const sales = [];
    const push = (o, lines, m) => {
      const total = lines.reduce((a, l) => a + l.amount, 0);
      lines.forEach((l) => {
        const share = total ? l.amount / total : 1 / lines.length;
        sales.push(Object.assign({}, o, {
          product: l.name, qty: l.qty,
          amount: Math.round(l.amount * 100) / 100,
          refunded: Math.round(m.refunded * share * 100) / 100,
          fee: Math.round(m.fee * share * 100) / 100,
        }));
      });
    };
    sessions.rows.filter((s) => s.payment_status === 'paid').forEach((s) => {
      const md = s.metadata || {}, cd = s.customer_details || {};
      const m = money[s.payment_intent] || { gross: (s.amount_total || 0) / 100, fee: 0, refunded: 0 };
      if (money[s.payment_intent]) money[s.payment_intent].used = true;
      const li = (s.line_items && s.line_items.data) || [];
      let lines = li.length
        ? li.map((l) => ({ name: l.description || (l.price && l.price.nickname) || 'unnamed product', qty: l.quantity || 1, amount: (l.amount_total || 0) / 100 }))
        : fallbackLines(s);
      // shipping or tax sit outside line items: spread them over the lines so revenue matches what reached Stripe
      const linesSum = lines.reduce((a, l) => a + l.amount, 0);
      if (linesSum > 0 && Math.abs(linesSum - m.gross) > 0.005) lines = lines.map((l) => Object.assign(l, { amount: l.amount * m.gross / linesSum }));
      push({
        when: new Date(s.created * 1000).toISOString(), order: s.id.slice(-10), currency: 'USD',
        store: md.store ? md.store : languageOf(s) === 'es' ? 'hijamayor.com' : 'eldestdaughtercore.com', // old payment links too (their source says so)
        source: md.source || (s.payment_link ? 'payment link' : 'not tracked'), campaign: md.campaign || '', country: (cd.address || {}).country || '',
      }, lines, m);
    });
    // paid in Stripe without a checkout (manual charges, invoices…): still money in, so it counts
    Object.keys(money).forEach((k) => {
      const m = money[k], c = m.charge;
      if (m.used) return;
      push({
        when: new Date(c.created * 1000).toISOString(), order: c.id.slice(-10), currency: 'USD', store: 'stripe, no checkout',
        source: 'not tracked', campaign: '', country: ((c.billing_details || {}).address || {}).country || '',
      }, [{ name: c.description || 'payment without checkout', qty: 1, amount: m.gross }], m);
    });
    (HISTORY.sales || []).forEach((h) => {
      if (Date.parse(h.when) / 1000 < from) return;
      sales.push({ when: h.when, order: 'h' + h.when.replace(/\D/g, '').slice(-10), product: h.product, qty: h.qty || 1, amount: h.amount, refunded: h.refunded || 0, fee: h.fee || 0,
        currency: 'USD', store: h.store, source: h.source || 'not tracked', campaign: '', country: h.country || '', past: true }); // not from the live Stripe account
    });
    sales.sort((a, b) => (a.when < b.when ? -1 : 1));
    const body = { generated: new Date().toISOString(), from: fromDay, tz, complete: sessions.complete && charges.complete, sales };
    cache = { at: Date.now(), from, body };
    return res.status(200).json(body);
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
};
