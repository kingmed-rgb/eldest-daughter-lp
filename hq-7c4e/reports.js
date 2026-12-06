// HQ reports: every sale of every product, by period, grouped by day / week / month, as curves or stacked bars.
// Data: /api/admin?view=reports (one request; all grouping and filtering happens here, so switching a filter is instant).
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var money = function (n, dec) { var d = dec == null ? 2 : dec; return (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }); };
  var store = function (k, v) { try { if (v === undefined) return localStorage.getItem('hqr_' + k); localStorage.setItem('hqr_' + k, v); } catch (e) {} };
  var NS = 'http://www.w3.org/2000/svg';

  // One name per product: old payment links, Gumroad and the current checkout called the same thing differently.
  // Checked in order; the first match wins. Anything that matches nothing keeps its own name (new products, tests).
  var PRODUCTS = [
    [/hija mayor enojada|poemas/, 'poemas (es)'],
    [/diario de la hija/, 'diario (es)'],
    [/sindrome|hija mayor/, 'síndrome de la hija mayor (es)'],
    [/healing bundle|poems ?& ?letters|workbook ?\+ ?poems/, 'workbook · old bundle'],
    [/paperback|print/, 'workbook · paperback'],
    [/audiobook/, 'workbook · audiobook'],
    [/dear angry|\bpoems\b/, 'poems'],
    [/journal/, 'journal'],
    [/eldest daughter workbook/, 'workbook · ebook'],
  ];
  var short = function (n) {
    var k = String(n).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/™|®/g, '');
    for (var i = 0; i < PRODUCTS.length; i++) if (PRODUCTS[i][0].test(k)) return PRODUCTS[i][1];
    return String(n).toLowerCase();
  };
  // Fixed categorical order (validated palette); a product keeps its colour whatever the filters.
  var PALETTE = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2'];
  var OTHER = '#9a8b8e';

  // New York calendar days, like the rest of the HQ.
  var dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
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
    data: null, period: store('period') || '30', group: null, metric: store('metric') || 'rev', chart: store('chart') || 'line',
    dim: 'product', store: '', hidden: {}, sort: null, from: '', to: '',
  };
  try { S.hidden = JSON.parse(store('hidden') || '{}'); } catch (e) {}
  var products = [], colorOf = {};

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
    $('r-status').textContent = fresh ? 'reloading from Stripe…' : 'loading every sale…';
    fetch('/api/admin?view=reports&from=2025-01-01' + (fresh ? '&fresh=1' : ''), { headers: { 'x-key': key } }).then(function (r) {
      if (r.status === 404) { try { localStorage.removeItem('hq_key'); } catch (e) {} window.hqGate('that key did not work'); throw 0; }
      return r.json();
    }).then(function (d) {
      if (d.error) throw new Error(d.error);
      $('gate').hidden = true; $('app').hidden = false;
      d.sales.forEach(function (s) { s.day = dayKey(s.when); s.name = short(s.product); s.net = s.amount - (s.refunded || 0); });
      S.data = d; prepare(); render();
    }).catch(function (e) { if (e) $('r-status').textContent = 'could not load: ' + (e.message || e); })
      .then(function () { loading = false; });
  }

  function prepare() {
    var tot = {}, first = {}, stores = {};
    S.data.sales.forEach(function (s) { tot[s.name] = (tot[s.name] || 0) + s.net; if (!first[s.name] || s.day < first[s.name]) first[s.name] = s.day; stores[s.store] = 1; });
    products = Object.keys(tot).sort(function (a, b) { return tot[b] - tot[a]; }).map(function (n, i) {
      colorOf[n] = i < PALETTE.length ? PALETTE[i] : OTHER;
      return { name: n, first: first[n], allTime: tot[n] };
    });
    var sel = $('r-store'), cur = S.store;
    sel.innerHTML = '<option value="">all stores</option>' + Object.keys(stores).sort().map(function (k) { return '<option' + (k === cur ? ' selected' : '') + '>' + esc(k) + '</option>'; }).join('');
  }

  // ---------- numbers ----------
  function rowsIn(r, ignoreHidden) {
    return S.data.sales.filter(function (s) {
      return s.day >= r[0] && s.day <= r[1] && (!S.store || s.store === S.store) && (ignoreHidden || !S.hidden[s.name]);
    });
  }
  function sum(rows) {
    var o = { rev: 0, units: 0, refunds: 0, orders: {} };
    rows.forEach(function (s) { o.rev += s.net; o.units += s.qty; o.refunds += s.refunded || 0; o.orders[s.order] = 1; });
    o.orders = Object.keys(o.orders).length; return o;
  }
  function val(s) { return S.metric === 'units' ? s.qty : s.net; }
  function fmt(v) { return S.metric === 'units' ? Math.round(v).toLocaleString('en-US') : money(v); }
  function change(cur, prev) {
    if (!prev) return cur ? '<span class="up">new</span>' : '<span class="muted">–</span>';
    var p = (cur - prev) / Math.abs(prev) * 100;
    return '<span class="' + (p >= 0 ? 'up' : 'down') + '">' + (p >= 0 ? '▲ ' : '▼ ') + Math.abs(p).toFixed(0) + '%</span>';
  }

  // ---------- render ----------
  function render() {
    if (!S.data) return;
    var r = range(), g = S.group || autoGroup(r), len = diffDays(r[0], r[1]) + 1;
    var pr = [addDays(r[0], -len), addDays(r[0], -1)];
    var rows = rowsIn(r), prev = rowsIn(pr);
    var a = sum(rows), b = sum(prev), hasPrev = b.orders > 0; // nothing sold before → no comparison to show
    var cmp = function (x, y) { return hasPrev ? change(x, y) : ''; };
    syncControls(g);

    $('r-status').textContent = label(r[0], 'day', true) + ' – ' + label(r[1], 'day', true) + ' · ' + len + ' day' + (len === 1 ? '' : 's') +
      (hasPrev ? ' · compared with the ' + len + ' days before' : '') + ' · updated ' + new Date(S.data.generated).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' NY' +
      (S.data.complete ? '' : ' · older sales cut off (too many to load)');

    // long periods: per month reads better than per day
    var perMonth = len > 92, pace = perMonth ? a.rev / (len / 30.44) : a.rev / len;
    // best day / week / month in the period
    var byB = {}; rows.forEach(function (s) { var k = bucketOf(s.day, g); byB[k] = (byB[k] || 0) + s.net; });
    var bestK = Object.keys(byB).sort(function (p, q) { return byB[q] - byB[p]; })[0];
    var last = a.refunds || b.refunds
      ? ['refunds', money(a.refunds), hasPrev ? '<span class="muted">' + money(b.refunds) + ' before</span>' : '']
      : ['best ' + g, bestK ? money(byB[bestK]) : '–', bestK ? '<span class="muted">' + esc(label(bestK, g, true)) + '</span>' : ''];
    $('r-kpis').innerHTML = [
      ['revenue', money(a.rev), cmp(a.rev, b.rev)], ['units sold', a.units.toLocaleString('en-US'), cmp(a.units, b.units)],
      ['orders', a.orders.toLocaleString('en-US'), cmp(a.orders, b.orders)], ['average order', a.orders ? money(a.rev / a.orders) : '–', cmp(a.orders ? a.rev / a.orders : 0, b.orders ? b.rev / b.orders : 0)],
      [perMonth ? 'per month' : 'per day', money(pace), cmp(a.rev, b.rev)], last,
    ].map(function (k) { return '<div class="card kpi" style="margin:0"><div class="k">' + k[0] + '</div><div class="v">' + k[1] + '</div><div class="d">' + k[2] + '</div></div>'; }).join('');

    legend(r);
    chart(r, g, rows, pr, hasPrev ? prev : null);
    table(r, len, rows, hasPrev ? prev : null);
    months(r);
    salesList(rows);
  }

  function syncControls(g) {
    $('r-period').value = S.period;
    $('r-custom').hidden = S.period !== 'custom';
    var press = function (id, v) { document.querySelectorAll('#' + id + ' button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.v === v); }); };
    press('r-group', g); press('r-metric', S.metric); press('r-chart', S.chart); press('r-dim', S.dim);
  }

  function legend(r) {
    var inRange = {}; rowsIn(r, true).forEach(function (s) { inRange[s.name] = 1; });
    var list = products.filter(function (p) { return inRange[p.name]; });
    $('r-legend').innerHTML = list.length ? list.map(function (p) {
      return '<button class="lg" data-n="' + esc(p.name) + '" aria-pressed="' + !S.hidden[p.name] + '"><i style="background:' + colorOf[p.name] + '"></i>' + esc(p.name) + '</button>';
    }).join('') + (list.length > 1 ? '<button class="lg" data-n="*" aria-pressed="true">show all</button>' : '') : '';
  }

  // ---------- chart (SVG, no library) ----------
  var hover = null;
  function chart(r, g, rows, pr, prevRows) {
    var svg = $('r-svg'), box = $('r-chart-box'), W = Math.max(300, box.clientWidth), H = 300;
    var M = { l: 58, r: 12, t: 12, b: 28 }, iw = W - M.l - M.r, ih = H - M.t - M.b;
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); svg.innerHTML = '';
    $('r-chart-title').textContent = (S.metric === 'units' ? 'units sold' : 'revenue') + ' by ' + g;

    // buckets
    var buckets = [], seen = {};
    for (var k = r[0]; k <= r[1]; k = addDays(k, 1)) { var bk = bucketOf(k, g); if (seen[bk] == null) { seen[bk] = buckets.length; buckets.push(bk); } }
    var names = products.map(function (p) { return p.name; }).filter(function (n) { return !S.hidden[n] && rows.some(function (s) { return s.name === n; }); });
    var grid = buckets.map(function () { var o = {}; names.forEach(function (n) { o[n] = 0; }); o._t = 0; return o; });
    rows.forEach(function (s) { var i = seen[bucketOf(s.day, g)]; if (i == null) return; grid[i][s.name] += val(s); grid[i]._t += val(s); });
    // previous period, aligned bucket by bucket (only drawn in "total" mode)
    var prevT = buckets.map(function () { return 0; }), off = diffDays(pr[0], r[0]);
    (prevRows || []).forEach(function (s) { var i = seen[bucketOf(addDays(s.day, off), g)]; if (i != null) prevT[i] += val(s); });

    var mode = S.chart, maxV = 0;
    grid.forEach(function (o, i) {
      if (mode === 'line') names.forEach(function (n) { maxV = Math.max(maxV, o[n]); });
      else maxV = Math.max(maxV, o._t);
      if (mode === 'total') maxV = Math.max(maxV, prevT[i]);
    });
    var partial = r[1] === today(); // the last day / week / month is not over yet
    var bits = [mode === 'total' ? (prevRows ? 'grey: the period before' : '') : names.length + ' product' + (names.length === 1 ? '' : 's')];
    if (partial && buckets.length > 1) bits.push('faded: ' + (g === 'day' ? 'today' : 'this ' + g) + ' so far');
    $('r-chart-sub').textContent = bits.filter(Boolean).join(' · ');
    var ticks = niceTicks(maxV || 1), top = ticks[ticks.length - 1];
    var n = buckets.length, step = iw / n;
    var x = function (i) { return M.l + step * (i + 0.5); }, y = function (v) { return M.t + ih - v / top * ih; };
    var el = function (tag, at, parent) { var e = document.createElementNS(NS, tag); for (var a in at) e.setAttribute(a, at[a]); (parent || svg).appendChild(e); return e; };

    ticks.forEach(function (t) {
      el('line', { x1: M.l, x2: W - M.r, y1: y(t), y2: y(t), stroke: t ? '#EBDCCD' : '#cdbcb0', 'stroke-width': 1 });
      var tx = el('text', { x: M.l - 8, y: y(t) + 4, 'text-anchor': 'end' }); tx.textContent = S.metric === 'units' ? t : money(t, t >= 100 || t === 0 ? 0 : 2);
    });
    var every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 70))));
    buckets.forEach(function (b, i) { if (i % every) return; var t = el('text', { x: x(i), y: H - 8, 'text-anchor': 'middle' }); t.textContent = label(b, g); });

    if (!names.length) { var e = el('text', { x: M.l + iw / 2, y: M.t + ih / 2, 'text-anchor': 'middle' }); e.textContent = 'no sales in this period'; }
    if (mode === 'bar') {
      var bw = Math.max(2, Math.min(40, step * 0.7));
      grid.forEach(function (o, i) {
        var base = 0, segs = names.filter(function (nm) { return o[nm] > 0; });
        segs.forEach(function (nm, j) {
          var y0 = y(base), y1 = y(base + o[nm]), h = y0 - y1 - (j ? 2 : 0); base += o[nm];
          if (h <= 0) return;
          var isTop = j === segs.length - 1, rr = isTop ? Math.min(4, h, bw / 2) : 0, x0 = x(i) - bw / 2, yy = y0 - (j ? 2 : 0) - h;
          el('path', { fill: colorOf[nm], opacity: partial && i === n - 1 && n > 1 ? 0.4 : 1, d: 'M' + x0 + ',' + (yy + h) + 'V' + (yy + rr) + (rr ? 'Q' + x0 + ',' + yy + ' ' + (x0 + rr) + ',' + yy : '') + 'H' + (x0 + bw - rr) + (rr ? 'Q' + (x0 + bw) + ',' + yy + ' ' + (x0 + bw) + ',' + (yy + rr) : '') + 'V' + (yy + h) + 'Z' });
        });
      });
    } else {
      var series = mode === 'total' ? [{ c: '#6B0F28', v: grid.map(function (o) { return o._t; }), area: true }].concat(prevRows ? [{ c: '#9a8b8e', v: prevT, dash: true }] : [])
        : names.map(function (nm) { return { c: colorOf[nm], v: grid.map(function (o) { return o[nm]; }) }; });
      series.forEach(function (s) {
        var pt = function (v, i) { return x(i).toFixed(1) + ',' + y(v).toFixed(1); };
        var d = s.v.map(function (v, i) { return (i ? 'L' : 'M') + pt(v, i); }).join('');
        if (s.area && n > 1) el('path', { d: d + 'L' + x(n - 1) + ',' + y(0) + 'L' + x(0) + ',' + y(0) + 'Z', fill: 'rgba(107,15,40,.08)' });
        var cut = partial && !s.dash && n > 1; // the unfinished last bucket gets its own faded dashed segment
        var dMain = cut ? s.v.slice(0, n - 1).map(function (v, i) { return (i ? 'L' : 'M') + pt(v, i); }).join('') : d;
        var line = { fill: 'none', stroke: s.c, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' };
        el('path', Object.assign({ d: dMain, 'stroke-dasharray': s.dash ? '5 4' : 'none' }, line));
        if (cut) el('path', Object.assign({ d: 'M' + pt(s.v[n - 2], n - 2) + 'L' + pt(s.v[n - 1], n - 1), 'stroke-dasharray': '3 4', opacity: 0.55 }, line));
        if (n <= 1 || n <= 14) s.v.forEach(function (v, i) { el('circle', { cx: x(i), cy: y(v), r: 4, fill: s.dash ? '#FFFCF6' : s.c, stroke: s.dash ? s.c : '#FFFCF6', 'stroke-width': 2 }); });
      });
    }

    // hover layer: crosshair + tooltip for the nearest bucket
    var cross = el('line', { y1: M.t, y2: M.t + ih, stroke: '#5E434A', 'stroke-width': 1, 'stroke-dasharray': '3 3', visibility: 'hidden' });
    var hit = el('rect', { x: M.l, y: M.t, width: iw, height: ih, fill: 'transparent' });
    var tip = $('r-tip');
    hover = function (ev) {
      var rect = svg.getBoundingClientRect(), px = (ev.clientX - rect.left) * W / rect.width;
      var i = Math.max(0, Math.min(n - 1, Math.floor((px - M.l) / step)));
      cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
      var o = grid[i], list = names.filter(function (nm) { return o[nm]; }).sort(function (p, q) { return o[q] - o[p]; });
      tip.innerHTML = '<b>' + esc(label(buckets[i], g, true)) + (partial && i === n - 1 ? ' · so far' : '') + '</b>' +
        (mode === 'total' ? '' : list.map(function (nm) { return '<div class="tr"><span><i style="background:' + colorOf[nm] + '"></i>' + esc(nm) + '</span><span>' + fmt(o[nm]) + '</span></div>'; }).join('')) +
        '<div class="tr" style="border-top:1px solid #EBDCCD;margin-top:4px;padding-top:4px"><span>total</span><span><b style="display:inline;margin:0">' + fmt(o._t) + '</b></span></div>' +
        (mode === 'total' && prevRows ? '<div class="tr muted"><span>period before</span><span>' + fmt(prevT[i]) + '</span></div>' : '');
      tip.hidden = false;
      var left = (x(i) / W) * rect.width, tw = tip.offsetWidth;
      tip.style.left = Math.max(0, Math.min(rect.width - tw, left + (left > rect.width / 2 ? -tw - 12 : 12))) + 'px';
      tip.style.top = '8px';
    };
    hit.addEventListener('mousemove', hover);
    hit.addEventListener('touchstart', function (e) { hover(e.touches[0]); }, { passive: true });
    hit.addEventListener('mouseleave', function () { cross.setAttribute('visibility', 'hidden'); tip.hidden = true; });
  }
  function niceTicks(max) {
    var raw = max / 4, mag = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / mag;
    var st = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag;
    if (S.metric === 'units') st = Math.max(1, Math.ceil(st));
    var out = []; for (var v = 0; v <= max + st * 0.001 || out.length < 2; v += st) out.push(+v.toFixed(2));
    if (out[out.length - 1] < max) out.push(+(out[out.length - 1] + st).toFixed(2));
    return out;
  }

  // ---------- breakdown table ----------
  function dimOf(s) { return S.dim === 'product' ? s.name : S.dim === 'store' ? s.store : S.dim === 'source' ? (s.source || 'not tracked') : countryName(s.country); }
  function table(r, len, rows, prev) {
    var by = {}, pb = {};
    var add = function (m, s) { var k = dimOf(s); m[k] = m[k] || { units: 0, rev: 0, orders: {}, refunds: 0 }; m[k].units += s.qty; m[k].rev += s.net; m[k].orders[s.order] = 1; m[k].refunds += s.refunded || 0; };
    var hasPrev = !!prev; prev = prev || [];
    rows.forEach(function (s) { add(by, s); }); prev.forEach(function (s) { add(pb, s); });
    var total = Object.keys(by).reduce(function (a, k) { return a + by[k].rev; }, 0) || 1;
    var isP = S.dim === 'product', firstOf = {}; products.forEach(function (p) { firstOf[p.name] = p.first; });
    var cols = [['name', S.dim], ['units', 'units'], ['rev', 'revenue'], ['share', 'share']].concat(hasPrev ? [['prev', 'period before'], ['chg', 'change']] : []);
    if (isP) cols.push(['first', 'first sale'], ['pd', 'per day since launch']);
    var list = Object.keys(by).map(function (k) {
      var live = isP ? Math.max(1, diffDays(firstOf[k], today()) + 1) : 0, allRev = isP ? products.filter(function (p) { return p.name === k; })[0].allTime : 0;
      return { name: k, units: by[k].units, rev: by[k].rev, share: by[k].rev / total, prev: (pb[k] || {}).rev || 0, chg: ((by[k].rev - ((pb[k] || {}).rev || 0)) / (((pb[k] || {}).rev) || 1)), first: firstOf[k] || '', pd: isP ? allRev / live : 0 };
    });
    var sk = S.sort && cols.some(function (c) { return c[0] === S.sort.k; }) ? S.sort : { k: 'rev', d: -1 };
    list.sort(function (p, q) { return (p[sk.k] > q[sk.k] ? 1 : p[sk.k] < q[sk.k] ? -1 : 0) * sk.d; });
    var a = sum(rows), b = sum(prev);
    var newCut = addDays(today(), -30);
    $('r-table').innerHTML = '<thead><tr>' + cols.map(function (c) { return '<th data-k="' + c[0] + '">' + c[1] + (sk.k === c[0] ? (sk.d < 0 ? ' ↓' : ' ↑') : '') + '</th>'; }).join('') + '</tr></thead><tbody>' +
      (list.length ? list.map(function (x) {
        return '<tr><td>' + (isP ? '<span class="sw" style="background:' + colorOf[x.name] + '"></span>' : '') + esc(x.name) + (isP && x.first >= newCut ? ' <span class="tag new">new</span>' : '') + '</td><td>' + x.units + '</td><td>' + money(x.rev) + '</td>' +
          '<td><span class="share"><i style="width:' + (x.share * 100).toFixed(0) + '%"></i></span>' + (x.share * 100).toFixed(0) + '%</td>' + (hasPrev ? '<td>' + money(x.prev) + '</td><td>' + change(x.rev, x.prev) + '</td>' : '') +
          (isP ? '<td>' + esc(label(x.first, 'day', true)) + '</td><td>' + money(x.pd) + '</td>' : '') + '</tr>';
      }).join('') + '<tr class="tot"><td>total</td><td>' + a.units + '</td><td>' + money(a.rev) + '</td><td>100%</td>' + (hasPrev ? '<td>' + money(b.rev) + '</td><td>' + change(a.rev, b.rev) + '</td>' : '') + (isP ? '<td></td><td></td>' : '') + '</tr>'
        : '<tr><td colspan="' + cols.length + '" class="muted">no sales in this period</td></tr>') + '</tbody>';
  }

  function months(r) {
    var by = {};
    rowsIn(r).forEach(function (s) { var m = s.day.slice(0, 7); by[m] = by[m] || { units: 0, rev: 0, refunds: 0, orders: {} }; by[m].units += s.qty; by[m].rev += s.net; by[m].refunds += s.refunded || 0; by[m].orders[s.order] = 1; });
    var keys = Object.keys(by).sort().reverse(), max = Math.max.apply(null, keys.map(function (k) { return by[k].rev; }).concat([1]));
    var rf = keys.some(function (k) { return by[k].refunds; }), cur = today().slice(0, 7);
    $('r-months').innerHTML = '<thead><tr><th>month</th><th>orders</th><th>units</th><th>revenue</th>' + (rf ? '<th>refunds</th>' : '') + '</tr></thead><tbody>' + (keys.length ? keys.map(function (k) {
      return '<tr><td>' + label(k, 'month', true) + (k === cur ? ' <span class="muted">so far</span>' : '') + '</td><td>' + Object.keys(by[k].orders).length + '</td><td>' + by[k].units + '</td><td><span class="share"><i style="width:' + (by[k].rev / max * 100).toFixed(0) + '%"></i></span>' + money(by[k].rev) + '</td>' + (rf ? '<td>' + money(by[k].refunds) + '</td>' : '') + '</tr>';
    }).join('') : '<tr><td colspan="5" class="muted">no sales in this period</td></tr>') + '</tbody>';
  }

  function salesList(rows) {
    var list = rows.slice().reverse(), cap = 300;
    $('r-sales').innerHTML = list.length ? list.slice(0, cap).map(function (s) {
      return '<div class="row"><div class="l"><div><span class="sw" style="background:' + colorOf[s.name] + '"></span>' + esc(s.name) + (s.qty > 1 ? ' × ' + s.qty : '') + '</div>' +
        '<div class="small">' + esc(new Date(s.when).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })) + ' · ' + esc(s.store) + (s.country ? ' · ' + esc(countryName(s.country)) : '') + '</div>' +
        '<span class="tag src">' + esc(s.source) + '</span>' + (s.campaign ? '<span class="tag">campaign ' + esc(s.campaign) + '</span>' : '') + (s.refunded ? '<span class="tag bad">refunded ' + money(s.refunded) + '</span>' : '') +
        '</div><div class="r amt">' + money(s.amount) + '</div></div>';
    }).join('') + (list.length > cap ? '<div class="empty">showing the latest ' + cap + ' of ' + list.length + '. download the csv for all.</div>' : '') : '<div class="empty">no sales in this period.</div>';
  }

  function csv() {
    var r = range(), rows = rowsIn(r);
    var q = function (v) { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var out = [['date (new york)', 'time (utc)', 'order', 'product', 'units', 'amount', 'refunded', 'net', 'currency', 'store', 'source', 'campaign', 'country']]
      .concat(rows.map(function (s) { return [s.day, s.when, s.order, s.name, s.qty, s.amount.toFixed(2), (s.refunded || 0).toFixed(2), s.net.toFixed(2), s.currency, s.store, s.source, s.campaign, s.country]; }))
      .map(function (l) { return l.map(q).join(','); }).join('\n');
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([out], { type: 'text/csv' }));
    a.download = 'sales-' + r[0] + '-to-' + r[1] + '.csv'; document.body.appendChild(a); a.click(); a.remove();
  }

  // ---------- controls ----------
  $('r-period').addEventListener('change', function () {
    S.period = this.value; S.group = null; store('period', S.period);
    if (S.period === 'custom') { var t = today(); $('r-from').value = S.from = S.from || addDays(t, -29); $('r-to').value = S.to = S.to || t; }
    render();
  });
  ['r-from', 'r-to'].forEach(function (id) { $(id).addEventListener('change', function () { S[id === 'r-from' ? 'from' : 'to'] = this.value; S.group = null; render(); }); });
  var seg = function (id, fn) { $(id).addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) { fn(b.dataset.v); render(); } }); };
  seg('r-group', function (v) { S.group = v; });
  seg('r-metric', function (v) { S.metric = v; store('metric', v); });
  seg('r-chart', function (v) { S.chart = v; store('chart', v); });
  seg('r-dim', function (v) { S.dim = v; S.sort = null; });
  $('r-store').addEventListener('change', function () { S.store = this.value; render(); });
  $('r-legend').addEventListener('click', function (e) {
    var b = e.target.closest('.lg'); if (!b) return;
    if (b.dataset.n === '*') S.hidden = {}; else if (S.hidden[b.dataset.n]) delete S.hidden[b.dataset.n]; else S.hidden[b.dataset.n] = true;
    store('hidden', JSON.stringify(S.hidden)); render();
  });
  $('r-table').addEventListener('click', function (e) {
    var th = e.target.closest('th'); if (!th) return;
    S.sort = S.sort && S.sort.k === th.dataset.k ? { k: th.dataset.k, d: -S.sort.d } : { k: th.dataset.k, d: th.dataset.k === 'name' || th.dataset.k === 'first' ? 1 : -1 }; render();
  });
  $('r-reload').addEventListener('click', function () { load(true); });
  $('r-csv').addEventListener('click', csv);
  var rt; window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(render, 150); });

  // ---------- tabs ----------
  var tab = store('tab') || 'reports', opsLoaded = false;
  function show(t) {
    tab = t; store('tab', t);
    document.querySelectorAll('.tab').forEach(function (b) { b.setAttribute('aria-selected', b.dataset.tab === t); });
    $('reports').hidden = t !== 'reports'; $('ops').hidden = t !== 'ops';
    if (t === 'ops' && !opsLoaded) { opsLoaded = true; window.hqLoadOps(); }
    if (t === 'reports') { if (S.data) render(); else load(); }
  }
  document.querySelectorAll('.tab').forEach(function (b) { b.addEventListener('click', function () { show(b.dataset.tab); }); });
  window.hqStart = function () { opsLoaded = false; S.data = null; show(tab); };
  window.hqStart();
})();
