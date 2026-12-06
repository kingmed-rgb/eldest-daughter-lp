// HQ reports: every sale of every product, by period. One main chart (the metric picked on the tiles), one row per product
// with its own mini chart (click to focus the page on it), where sales come from, months, and the sales list.
// Data: /api/admin?view=reports (one request; all grouping and filtering happens here, so switching a filter is instant).
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var money = function (n, dec) { var d = dec == null ? 2 : dec; return (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }); };
  var store = function (k, v) { try { if (v === undefined) return localStorage.getItem('hqr_' + k); localStorage.setItem('hqr_' + k, v); } catch (e) {} };
  var NS = 'http://www.w3.org/2000/svg';

  // One name per product: old payment links, Gumroad and the current checkout called the same thing differently.
  // Checked in order; the first match wins. Anything that matches nothing keeps its own name (new products, tests).
  var EBOOK = 'The Eldest Daughter Workbook — ebook', AUDIO = 'The Eldest Daughter Workbook — audiobook', PAPER = 'The Eldest Daughter Workbook — paperback',
    POEMS = 'Dear Angry Eldest Daughter — poems (add-on)', JOURNAL = 'The Eldest Daughter Journal (add-on)', SINDROME = 'Síndrome de la hija mayor — ebook',
    POEMAS = 'Querida hija mayor enojada — poemas (add-on)', DIARIO = 'El diario de la hija mayor (add-on)', YOUNGEST = 'The Youngest Daughter Workbook';
  var PRODUCTS = [
    [/youngest daughter/, YOUNGEST],
    [/hija mayor enojada|poemas/, POEMAS],
    [/diario de la hija/, DIARIO],
    [/sindrome|hija mayor/, SINDROME],
    [/healing bundle|poems ?& ?letters|workbook ?\+ ?poems/, EBOOK], // old payment-link listing of the workbook
    [/paperback|print/, PAPER],
    [/audiobook/, AUDIO],
    [/dear angry|\bpoems\b/, POEMS],
    [/journal/, JOURNAL],
    [/eldest daughter workbook/, EBOOK],
  ];
  // Fixed order on the page (and fixed colours); a new product goes after these, in order of its first sale.
  var ORDER = [EBOOK, AUDIO, PAPER, POEMS, JOURNAL, SINDROME, POEMAS, DIARIO, YOUNGEST];
  var short = function (n) {
    var k = String(n).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/™|®/g, '');
    for (var i = 0; i < PRODUCTS.length; i++) if (PRODUCTS[i][0].test(k)) return PRODUCTS[i][1];
    return String(n);
  };
  // Fixed categorical order (validated palette); a product keeps its colour whatever the filters.
  var PALETTE = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2'];
  var OTHER = '#9a8b8e';

  // New York calendar days, like the rest of the HQ.
  // Days follow the time zone of the device you look from, like the Stripe dashboard does (it shows your own time,
  // not the account setting), so a day or a month here holds the same sales as in Stripe.
  var TZ = (function () { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; } })() || 'America/New_York';
  var mkDay = function (tz) { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }); };
  var dayFmt = mkDay(TZ);
  var dayKey = function (iso) { return dayFmt.format(new Date(iso)); };
  var toD = function (k) { return new Date(k + 'T00:00:00Z'); };
  var keyOf = function (d) { return d.toISOString().slice(0, 10); };
  var addDays = function (k, n) { var d = toD(k); d.setUTCDate(d.getUTCDate() + n); return keyOf(d); };
  var diffDays = function (a, b) { return Math.round((toD(b) - toD(a)) / 864e5); };
  var weekOf = function (k) { var d = toD(k), wd = (d.getUTCDay() + 6) % 7; return addDays(k, -wd); };
  var bucketOf = function (k, g) { return g === 'month' ? k.slice(0, 7) : g === 'week' ? weekOf(k) : k; };
  var MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  var label = function (b, g, long) {
    if (g === 'month') return MON[+b.slice(5, 7) - 1] + (long || b.slice(5, 7) === '01' ? ' ' + b.slice(0, 4) : '');
    var s = MON[+b.slice(5, 7) - 1] + ' ' + (+b.slice(8, 10));
    if (g === 'week' && long) return 'week of ' + s + ' ' + b.slice(0, 4);
    return long ? s + ' ' + b.slice(0, 4) : s;
  };
  var countryName = (function () { var dn; try { dn = new Intl.DisplayNames(['en'], { type: 'region' }); } catch (e) {} return function (c) { if (!c) return 'unknown'; if (c.length === 2 && dn) { try { return dn.of(c); } catch (e) {} } return c; }; })();

  var S = {
    data: null, period: store('period') || '30', group: null, metric: store('metric') || 'rev',
    dim: store('dim') || 'source', store: '', focus: store('focus') || '', from: store('from') || '', to: store('to') || '',
  };
  if (!{ rev: 1, net: 1, units: 1, orders: 1, aov: 1 }[S.metric]) S.metric = 'rev';
  var products = [], colorOf = {}, WINE = '#6B0F28', GHOST = '#9a8b8e';
  var CHIPS = { '7': 1, '30': 1, '90': 1, '12m': 1, all: 1 };
  var METRICS = { rev: 'gross', net: 'net', units: 'units sold', orders: 'orders', aov: 'average order' };
  var isMoney = function (m) { return m !== 'units' && m !== 'orders'; };
  var val = function (s) { return S.metric === 'net' ? s.net : s.amount; }; // money of one sale for the money views

  function today() { return dayKey(new Date().toISOString()); }
  function range() {
    var t = today(), y = t.slice(0, 4), p = S.period;
    if (p === 'today') return [t, t];
    if (p === 'yesterday') { var yd = addDays(t, -1); return [yd, yd]; }
    if (/^\d+$/.test(p)) return [addDays(t, 1 - +p), t];
    if (p === 'mtd') return [t.slice(0, 8) + '01', t];
    if (p === 'lm') { var e = addDays(t.slice(0, 8) + '01', -1); return [e.slice(0, 8) + '01', e]; }
    if (p === 'ytd') return [y + '-01-01', t];
    if (p === 'ly') return [(y - 1) + '-01-01', (y - 1) + '-12-31'];
    if (p === '12m') { var s = toD(t.slice(0, 8) + '01'); s.setUTCMonth(s.getUTCMonth() - 11); return [keyOf(s), t]; }
    if (p === 'all') return [S.data && S.data.sales.length ? dayKey(S.data.sales[0].when) : t, t];
    var f = S.from || addDays(t, -29), to = S.to || t;
    return f <= to ? [f, to] : [to, f];
  }
  function autoGroup(r) { var n = diffDays(r[0], r[1]) + 1; return n <= 45 ? 'day' : n <= 200 ? 'week' : 'month'; }

  // ---------- loading ----------
  var loading = false;
  function load(fresh) {
    var key = ''; try { key = localStorage.getItem('hq_key') || ''; } catch (e) {}
    if (!key) return window.hqGate();
    if (loading) return; loading = true;
    $('r-status').textContent = '…';
    fetch('/api/admin?view=reports&from=2025-01-01' + (fresh ? '&fresh=1' : ''), { headers: { 'x-key': key } }).then(function (r) {
      if (r.status === 404) { try { localStorage.removeItem('hq_key'); } catch (e) {} window.hqGate('that key did not work'); throw 0; }
      return r.json();
    }).then(function (d) {
      if (d.error) throw new Error(d.error);
      $('gate').hidden = true; $('app').hidden = false;
      // gross = what buyers paid (Stripe's gross volume); net = after refunds and fees (Stripe's net volume)
      d.sales.forEach(function (s) { s.day = dayKey(s.when); s.name = short(s.product); s.net = s.amount - (s.refunded || 0) - (s.fee || 0); });
      S.data = d; prepare(); render();
    }).catch(function (e) { if (e) { $('r-status').textContent = '⚠ error'; $('r-status').title = 'could not load: ' + (e.message || e); $('gate').hidden = true; $('app').hidden = false; } })
      .then(function () { loading = false; });
  }

  function prepare() {
    var tot = {}, first = {}, stores = {};
    S.data.sales.forEach(function (s) { tot[s.name] = (tot[s.name] || 0) + s.net; if (!first[s.name] || s.day < first[s.name]) first[s.name] = s.day; stores[s.store] = 1; });
    var rank = function (n) { var i = ORDER.indexOf(n); return i < 0 ? ORDER.length : i; };
    products = Object.keys(tot).sort(function (a, b) { return rank(a) - rank(b) || (first[a] < first[b] ? -1 : first[a] > first[b] ? 1 : 0); }).map(function (n, i) {
      colorOf[n] = i < PALETTE.length ? PALETTE[i] : OTHER;
      return { name: n, first: first[n], allTime: tot[n] };
    });
    if (S.focus && !tot[S.focus]) S.focus = '';
    var sel = $('r-store'), cur = S.store, opt = function (v, t) { return '<option value="' + esc(v) + '"' + (v === cur ? ' selected' : '') + '>' + esc(t) + '</option>'; };
    // "stripe · this account" = everything read live from the current Stripe account (both sites), to compare with the Stripe dashboard
    var live = Object.keys(stores).filter(function (k) { return S.data.sales.some(function (s) { return s.store === k && isLive(s); }); }).sort();
    var past = Object.keys(stores).filter(function (k) { return live.indexOf(k) < 0; }).sort();
    sel.innerHTML = opt('', 'all stores') + opt('acct:live', 'stripe · this account') + live.map(function (k) { return opt(k, '  ' + k); }).join('') + past.map(function (k) { return opt(k, k); }).join('');
  }

  // ---------- numbers ----------
  // rows in a date range, store filter applied; the product focus is applied unless noFocus
  function rowsIn(r, noFocus) {
    return S.data.sales.filter(function (s) {
      return s.day >= r[0] && s.day <= r[1] && (!S.store || (S.store === 'acct:live' ? isLive(s) : s.store === S.store)) && (noFocus || !S.focus || s.name === S.focus);
    });
  }
  // history rows (old stores, other platforms) are marked past by the server; everything else is read live from this Stripe account
  function isLive(s) { return !s.past; }
  function agg() { return { rev: 0, net: 0, fees: 0, units: 0, refunds: 0, ord: {}, by: {}, m: 0 }; }
  function add(o, s) { o.rev += s.amount; o.net += s.net; o.fees += s.fee || 0; o.units += s.qty; o.refunds += s.refunded || 0; o.ord[s.order] = 1; o.m += val(s); o.by[s.name] = (o.by[s.name] || 0) + val(s); return o; }
  function sum(rows) { var o = agg(); rows.forEach(function (s) { add(o, s); }); return o; }
  function mv(o, m) { var n = Object.keys(o.ord).length; m = m || S.metric; return m === 'rev' ? o.rev : m === 'net' ? o.net : m === 'units' ? o.units : m === 'orders' ? n : (n ? o.rev / n : 0); }
  function fmtM(v, m) { m = m || S.metric; return m === 'units' || m === 'orders' ? Math.round(v).toLocaleString('en-US') : money(v); }
  function change(cur, prev) {
    if (!prev) return cur ? '<span class="up">new</span>' : '';
    var p = (cur - prev) / Math.abs(prev) * 100;
    return '<span class="' + (p >= 0 ? 'up' : 'down') + '">' + (p >= 0 ? '▲ ' : '▼ ') + Math.abs(p).toFixed(0) + '%</span>';
  }
  function bucketsOf(r, g) {
    var list = [], seen = {};
    for (var k = r[0]; k <= r[1]; k = addDays(k, 1)) { var bk = bucketOf(k, g); if (seen[bk] == null) { seen[bk] = list.length; list.push(bk); } }
    return { list: list, idx: seen };
  }

  // ---------- render ----------
  function render() {
    if (!S.data) return;
    var r = range(), g = S.group || autoGroup(r), len = diffDays(r[0], r[1]) + 1;
    var pr = [addDays(r[0], -len), addDays(r[0], -1)];
    var rows = rowsIn(r), prev = rowsIn(pr);
    var a = sum(rows), b = sum(prev), hasPrev = Object.keys(b.ord).length > 0; // nothing sold before → nothing to compare
    // weeks and months always count in full: the chart starts at the first full bucket, not mid-month
    var rc = g === 'month' ? [r[0].slice(0, 8) + '01', r[1]] : g === 'week' ? [weekOf(r[0]), r[1]] : r;
    var B = bucketsOf(rc, g), partial = r[1] === today();
    syncControls(g);

    $('r-status').textContent = new Date(S.data.generated).toLocaleString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }) + (S.data.complete ? '' : ' · older sales cut off');
    $('r-status').title = 'loaded from Stripe · days in ' + TZ + ' time, like your Stripe dashboard';
    $('r-unfocus').disabled = !S.focus;

    // the four tiles are also the chart's metric switch
    $('r-kpis').innerHTML = ['rev', 'net', 'units', 'orders', 'aov'].map(function (m) {
      var cur = mv(a, m), was = mv(b, m), sub = hasPrev ? change(cur, was) : '<span class="muted">—</span>';
      var tip = (hasPrev ? 'the ' + len + ' days before: ' + fmtM(was, m) : 'nothing sold in the ' + len + ' days before') +
        (m === 'net' ? '\nrefunds ' + money(a.refunds) + ' · fees ' + money(a.fees) : m === 'rev' ? '\nwhat buyers paid, before refunds and fees' : '');
      return '<button class="kpi-b" data-m="' + m + '" aria-pressed="' + (S.metric === m) + '" title="' + esc(tip) + '"><div class="k">' + METRICS[m] + '</div><div class="v">' + (m === 'aov' && !cur ? '–' : fmtM(cur, m)) + '</div><div class="d">' + sub + '</div></button>';
    }).join('');

    var lc = diffDays(rc[0], rc[1]) + 1, prc = [addDays(rc[0], -lc), addDays(rc[0], -1)];
    chart(rc, g, B, rowsIn(rc), prc, hasPrev ? rowsIn(prc) : null, partial);
    productList(r, g, B, hasPrev, partial, rc);
    dims(rows);
    months(r);
    salesList(rows);
  }

  function syncControls(g) {
    var press = function (id, v) { document.querySelectorAll('#' + id + ' button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.v === v); }); };
    press('r-period', CHIPS[S.period] ? S.period : ''); press('r-group', g); press('r-dim', S.dim);
    $('r-more').value = CHIPS[S.period] ? '' : S.period;
    var r = range(); $('r-from').value = r[0]; $('r-to').value = r[1];
  }

  // ---------- main chart: one series, columns, the period before as a dashed line ----------
  function chart(r, g, B, rows, pr, prevRows, partial) {
    var svg = $('r-svg'), box = $('r-chart-box'), W = Math.max(300, box.clientWidth), H = W < 560 ? 240 : 300;
    var M = { l: 54, r: 8, t: 22, b: 28 }, iw = W - M.l - M.r, ih = H - M.t - M.b;
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); svg.innerHTML = '';
    var n = B.list.length, cur = B.list.map(agg), was = B.list.map(agg), off = diffDays(pr[0], r[0]);
    rows.forEach(function (s) { var i = B.idx[bucketOf(s.day, g)]; if (i != null) add(cur[i], s); });
    (prevRows || []).forEach(function (s) { var i = B.idx[bucketOf(addDays(s.day, off), g)]; if (i != null) add(was[i], s); });
    var v = cur.map(function (o) { return mv(o); }), pv = was.map(function (o) { return mv(o); });
    var color = S.focus ? colorOf[S.focus] : WINE;

    $('r-chart-title').innerHTML = esc(METRICS[S.metric]) + (S.focus ? ' <span class="sw" style="background:' + color + ';margin:0 4px 0 6px"></span><span style="font-weight:400">' + esc(S.focus) + '</span>' : '');
    var best = -1; v.forEach(function (x, i) { if (x > 0 && (best < 0 || x > v[best])) best = i; });

    var maxV = Math.max.apply(null, v.concat(prevRows ? pv : []).concat([0]));
    var ticks = niceTicks(maxV || 1), top = ticks[ticks.length - 1], step = iw / n;
    var x = function (i) { return M.l + step * (i + 0.5); }, y = function (val) { return M.t + ih - val / top * ih; };
    var el = function (tag, at) { var e = document.createElementNS(NS, tag); for (var k in at) e.setAttribute(k, at[k]); svg.appendChild(e); return e; };
    var tickTxt = function (t) { return S.metric === 'units' || S.metric === 'orders' ? t : money(t, t >= 100 || t === 0 ? 0 : 2); };

    ticks.forEach(function (t) {
      el('line', { x1: M.l, x2: W - M.r, y1: y(t), y2: y(t), stroke: t ? '#EFE3D6' : '#cdbcb0', 'stroke-width': 1 });
      el('text', { x: M.l - 8, y: y(t) + 4, 'text-anchor': 'end' }).textContent = tickTxt(t);
    });
    var every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 64))));
    B.list.forEach(function (bk, i) { if (!(i % every)) el('text', { x: x(i), y: H - 8, 'text-anchor': 'middle' }).textContent = label(bk, g); });

    var bw = Math.max(2, Math.min(46, step * 0.66));
    v.forEach(function (val, i) {
      if (val <= 0) return;
      var h = Math.max(2, y(0) - y(val)), x0 = x(i) - bw / 2, y0 = y(0) - h, rr = Math.min(4, h, bw / 2);
      el('path', { fill: color, opacity: partial && i === n - 1 && n > 1 ? 0.35 : 1, d: 'M' + x0 + ',' + y(0) + 'V' + (y0 + rr) + 'Q' + x0 + ',' + y0 + ' ' + (x0 + rr) + ',' + y0 + 'H' + (x0 + bw - rr) + 'Q' + (x0 + bw) + ',' + y0 + ' ' + (x0 + bw) + ',' + (y0 + rr) + 'V' + y(0) + 'Z' });
    });
    if (prevRows && n > 1) el('path', { d: pv.map(function (val, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(val).toFixed(1); }).join(''), fill: 'none', stroke: GHOST, 'stroke-width': 1.5, 'stroke-dasharray': '4 4', 'stroke-linejoin': 'round' });
    // one direct label: the best bucket
    if (best >= 0 && n > 1) el('text', { x: x(best), y: y(v[best]) - 7, 'text-anchor': 'middle', style: 'fill:#2B1218;font-weight:600' }).textContent = fmtM(v[best]);

    var hl = el('rect', { y: M.t, height: ih, width: step, fill: 'rgba(107,15,40,.06)', visibility: 'hidden' });
    svg.insertBefore(hl, svg.firstChild);
    var hit = el('rect', { x: M.l, y: 0, width: iw, height: H, fill: 'transparent' }), tip = $('r-tip');
    var show = function (ev) {
      var rect = svg.getBoundingClientRect(), px = (ev.clientX - rect.left) * W / rect.width;
      var i = Math.max(0, Math.min(n - 1, Math.floor((px - M.l) / step)));
      hl.setAttribute('x', M.l + step * i); hl.setAttribute('visibility', 'visible');
      var o = cur[i], drivers = Object.keys(o.by).sort(function (p, q) { return o.by[q] - o.by[p]; }).slice(0, 5);
      tip.innerHTML = '<b>' + esc(label(B.list[i], g, true)) + (partial && i === n - 1 ? ' · so far' : '') + '</b><div class="big">' + fmtM(v[i]) + '</div>' +
        (prevRows ? '<div class="tr muted"><span>period before</span><span>' + fmtM(pv[i]) + (pv[i] ? ' ' + change(v[i], pv[i]) : '') + '</span></div>' : '') +
        (!S.focus && drivers.length > 1 ? '<div style="border-top:1px solid #EBDCCD;margin-top:6px;padding-top:6px">' + drivers.map(function (nm) { return '<div class="tr"><span><i style="background:' + colorOf[nm] + '"></i>' + esc(nm) + '</span><span>' + money(o.by[nm]) + '</span></div>'; }).join('') + '</div>' : '');
      tip.hidden = false;
      var left = (x(i) / W) * rect.width, tw = tip.offsetWidth;
      tip.style.left = Math.max(0, Math.min(rect.width - tw, left + (left > rect.width / 2 ? -tw - 14 : 14))) + 'px';
      tip.style.top = '4px';
    };
    hit.addEventListener('mousemove', show);
    hit.addEventListener('touchstart', function (e) { show(e.touches[0]); }, { passive: true });
    hit.addEventListener('touchmove', function (e) { show(e.touches[0]); }, { passive: true });
    hit.addEventListener('mouseleave', function () { hl.setAttribute('visibility', 'hidden'); tip.hidden = true; });
  }
  function niceTicks(max) {
    var raw = max / 4, mag = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / mag;
    var st = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag;
    if (S.metric === 'units' || S.metric === 'orders') st = Math.max(1, Math.ceil(st));
    var out = []; for (var v = 0; v <= max + st * 0.001 || out.length < 2; v += st) out.push(+v.toFixed(2));
    if (out[out.length - 1] < max) out.push(+(out[out.length - 1] + st).toFixed(2));
    return out;
  }

  // ---------- products: one row each, with its own mini chart (small multiples, not 8 tangled lines) ----------
  function spark(vals, color, partial) {
    var n = vals.length, max = Math.max.apply(null, vals.concat([0])) || 1, w = 130, h = 30, step = w / n, bw = Math.max(1, step - (n > 40 ? 0.5 : 1.5));
    return '<svg viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="' + w + '" y1="' + (h - 0.5) + '" y2="' + (h - 0.5) + '" stroke="#EBDCCD"/>' +
      vals.map(function (v, i) { if (v <= 0) return ''; var bh = Math.max(1.5, v / max * (h - 2)); return '<rect x="' + (i * step).toFixed(2) + '" y="' + (h - bh).toFixed(2) + '" width="' + bw.toFixed(2) + '" height="' + bh.toFixed(2) + '" rx="1" fill="' + color + '"' + (partial && i === n - 1 && n > 1 ? ' opacity=".4"' : '') + '/>'; }).join('') + '</svg>';
  }
  function productList(r, g, B, hasPrev, partial, rc) {
    var len = diffDays(r[0], r[1]) + 1, pr = [addDays(r[0], -len), addDays(r[0], -1)];
    var rows = rowsIn(r, true), prev = rowsIn(pr, true), by = {}, pb = {}, ser = {};
    rows.forEach(function (s) { by[s.name] = add(by[s.name] || agg(), s); });
    rowsIn(rc, true).forEach(function (s) { ser[s.name] = ser[s.name] || B.list.map(function () { return 0; }); var i = B.idx[bucketOf(s.day, g)]; if (i != null) ser[s.name][i] += val(s); });
    prev.forEach(function (s) { pb[s.name] = add(pb[s.name] || agg(), s); });
    var total = rows.reduce(function (t, s) { return t + val(s); }, 0) || 1, list = products, zeros = B.list.map(function () { return 0; });
    $('r-products').className = 'plist' + (S.focus ? ' focused' : '');
    $('r-products').innerHTML = list.length ? '<div class="prow head"><span>product</span><span>by ' + g + '</span><span class="num">' + (S.metric === 'net' ? 'net' : 'gross') + '</span><span class="num">units</span><span class="num">share</span><span class="num">change</span></div>' + list.map(function (p) {
      var o = by[p.name] || agg(), sh = o.m / total * 100, was = (pb[p.name] || agg()).m;
      var ch = hasPrev && (o.m || was) ? change(o.m, was) : '<span class="muted">—</span>';
      return '<div class="prow' + (S.focus === p.name ? ' on' : '') + '" role="button" tabindex="0" data-n="' + esc(p.name) + '" title="' + esc(p.name) + '">' +
        '<span class="nm"><span class="sw" style="background:' + colorOf[p.name] + '"></span>' + esc(p.name) + '</span>' +
        '<span class="sp">' + spark(ser[p.name] || zeros, colorOf[p.name], partial) + '</span>' +
        '<span class="num rv' + (o.m ? '' : ' mutedz') + '"><b>' + money(o.m) + '</b></span><span class="num un">' + o.units + '</span>' +
        '<span class="shr"><span class="share"><i style="width:' + sh.toFixed(0) + '%"></i></span>' + sh.toFixed(0) + '%</span><span class="num ch">' + ch + '</span>' +
        '<span class="meta">' + o.units + ' · ' + sh.toFixed(0) + '% · ' + ch + '</span></div>';
    }).join('') : '';
  }

  // ---------- where sales come from: ranked bars ----------
  function dimOf(s) { return S.dim === 'store' ? s.store : S.dim === 'source' ? (s.source || 'not tracked') : countryName(s.country); }
  function dims(rows) {
    var by = {}; rows.forEach(function (s) { var k = dimOf(s); by[k] = add(by[k] || agg(), s); });
    var keys = Object.keys(by).sort(function (p, q) { return by[q].m - by[p].m; }), total = rows.reduce(function (t, s) { return t + val(s); }, 0) || 1;
    if (keys.length > 8) { var rest = agg(); keys.slice(7).forEach(function (k) { var o = by[k]; rest.m += o.m; Object.assign(rest.ord, o.ord); }); by['other (' + (keys.length - 7) + ')'] = rest; keys = keys.slice(0, 7).concat(['other (' + (keys.length - 7) + ')']); }
    var max = keys.length ? Math.max.apply(null, keys.map(function (k) { return by[k].m; })) || 1 : 1;
    $('r-dims').innerHTML = keys.length ? keys.map(function (k) {
      return '<div class="drow"><span class="nm" title="' + esc(k) + '">' + esc(k) + '</span><span class="bar2"><i style="width:' + (by[k].m / max * 100).toFixed(1) + '%"></i></span><span class="num">' + money(by[k].m) + '</span><span class="pc">' + (by[k].m / total * 100).toFixed(0) + '%</span></div>';
    }).join('') : '';
  }

  function months(r) {
    var by = {};
    rowsIn([r[0].slice(0, 8) + '01', r[1]]).forEach(function (s) { var m = s.day.slice(0, 7); by[m] = add(by[m] || agg(), s); }); // whole months
    var keys = Object.keys(by).sort().reverse(), cur = today().slice(0, 7);
    var dash = function (v) { return v ? money(v) : '<span class="muted">—</span>'; };
    $('r-months').innerHTML = '<thead><tr><th>month</th><th>orders</th><th>gross</th><th>refunds</th><th>fees</th><th>net</th></tr></thead><tbody>' + keys.map(function (k) {
      var o = by[k];
      return '<tr' + (k === cur ? ' class="now" title="this month so far"' : '') + '><td>' + label(k, 'month', true) + '</td><td>' + Object.keys(o.ord).length + '</td><td>' + money(o.rev) + '</td><td>' + dash(o.refunds) + '</td><td>' + dash(o.fees) + '</td><td><b>' + money(o.net) + '</b></td></tr>';
    }).join('') + '</tbody>';
  }

  function salesList(rows) {
    var list = rows.slice().reverse(), cap = 300;
    $('r-sales').innerHTML = list.length ? list.slice(0, cap).map(function (s) {
      return '<div class="row"><div class="l"><div><span class="sw" style="background:' + colorOf[s.name] + '"></span>' + esc(s.name) + (s.qty > 1 ? ' × ' + s.qty : '') + '</div>' +
        '<div class="small">' + esc(new Date(s.when).toLocaleString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })) + ' · ' + esc(s.store) + (s.country ? ' · ' + esc(countryName(s.country)) : '') + '</div>' +
        '<span class="tag src">' + esc(s.source) + '</span>' + (s.campaign ? '<span class="tag">campaign ' + esc(s.campaign) + '</span>' : '') + (s.refunded ? '<span class="tag bad">refunded ' + money(s.refunded) + '</span>' : '') +
        '</div><div class="r"><div class="amt">' + money(s.amount) + '</div><div class="small" title="after refunds and fees">' + money(s.net) + '</div></div></div>';
    }).join('') + (list.length > cap ? '<div class="empty">+ ' + (list.length - cap) + ' more in the csv</div>' : '') : '';
  }

  function csv() {
    var r = range(), rows = rowsIn(r);
    var q = function (v) { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var out = [['date (' + TZ + ')', 'time (utc)', 'order', 'product', 'units', 'gross', 'refunded', 'fee', 'net', 'currency', 'store', 'source', 'campaign', 'country']]
      .concat(rows.map(function (s) { return [s.day, s.when, s.order, s.name, s.qty, s.amount.toFixed(2), (s.refunded || 0).toFixed(2), (s.fee || 0).toFixed(2), s.net.toFixed(2), s.currency, s.store, s.source, s.campaign, s.country]; }))
      .map(function (l) { return l.map(q).join(','); }).join('\n');
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([out], { type: 'text/csv' }));
    a.download = 'sales-' + r[0] + '-to-' + r[1] + '.csv'; document.body.appendChild(a); a.click(); a.remove();
  }

  // ---------- controls ----------
  var setPeriod = function (v) { S.period = v; S.group = null; store('period', v); render(); };
  $('r-period').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) setPeriod(b.dataset.v); });
  $('r-more').addEventListener('change', function () {
    if (!this.value) return;
    if (this.value === 'custom' && !S.from) { var t = today(); S.from = addDays(t, -29); S.to = t; }
    setPeriod(this.value);
  });
  ['r-from', 'r-to'].forEach(function (id) { $(id).addEventListener('change', function () {
    if (!this.value) return;
    S.from = $('r-from').value; S.to = $('r-to').value; store('from', S.from); store('to', S.to); setPeriod('custom');
  }); });
  $('r-group').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) { S.group = b.dataset.v; render(); } });
  $('r-dim').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) { S.dim = b.dataset.v; store('dim', S.dim); render(); } });
  $('r-kpis').addEventListener('click', function (e) { var b = e.target.closest('.kpi-b'); if (b) { S.metric = b.dataset.m; store('metric', S.metric); render(); } });
  $('r-store').addEventListener('change', function () { S.store = this.value; render(); });
  var focus = function (n) { S.focus = S.focus === n ? '' : n; store('focus', S.focus); render(); };
  $('r-products').addEventListener('click', function (e) { var row = e.target.closest('.prow[data-n]'); if (row) focus(row.dataset.n); });
  $('r-products').addEventListener('keydown', function (e) { var row = e.target.closest('.prow[data-n]'); if (row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); focus(row.dataset.n); } });
  $('r-unfocus').addEventListener('click', function () { if (S.focus) focus(S.focus); });
  $('r-reload').addEventListener('click', function () { load(true); });
  $('r-csv').addEventListener('click', csv);
  var rt, lastW = 0; window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(function () { if (innerWidth !== lastW) { lastW = innerWidth; render(); } }, 150); });

  window.hqStart = function () { S.data = null; load(); };
  window.hqStart();
})();
