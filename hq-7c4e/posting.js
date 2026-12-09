// HQ "posting": a month calendar of the @celestwritings Instagram posts. Planned posts come from the queue
// (api/_lib/ig-queue.json, dated in New York time like the poster), and each is matched to what is really on the account
// by the first line of its caption, the same check the poster uses to skip a post that is already up.
// Data: /api/admin?view=ig (same private key as the reports).
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var NY = 'America/New_York', POST_HOUR = 18; // the Mac posts after 6pm New York
  var nyDay = function (d) { return new Intl.DateTimeFormat('en-CA', { timeZone: NY, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d); };
  var nyHour = function (d) { return +new Intl.DateTimeFormat('en-US', { timeZone: NY, hour: '2-digit', hourCycle: 'h23' }).format(d); };
  var clock = function (iso) { return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); };
  var MON = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  var WD = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  var toD = function (k) { return new Date(k + 'T00:00:00Z'); };
  var keyOf = function (d) { return d.toISOString().slice(0, 10); };
  var longDay = function (k) { var d = toD(k); return WD[(d.getUTCDay() + 6) % 7] + ' ' + MON[d.getUTCMonth()].slice(0, 3) + ' ' + d.getUTCDate(); };
  var firstLine = function (c) { return String(c || '').split('\n')[0].slice(0, 60); };
  var store = function (k, v) { try { if (v === undefined) return localStorage.getItem('hqp_' + k); localStorage.setItem('hqp_' + k, v); } catch (e) {} };

  var P = { data: null, days: {}, month: '', sel: '', loading: false, view: store('view') === 'posting' ? 'posting' : 'sales' };
  var LABEL = { posted: 'posted', scheduled: 'scheduled', due: 'due now', missed: 'missed', other: 'other post' };

  // ---------- view switch (sales | posting) ----------
  function setView(v) {
    P.view = v; store('view', v);
    $('reports').hidden = v !== 'sales'; $('posting').hidden = v !== 'posting';
    [].forEach.call($('hq-view').children, function (b) { b.setAttribute('aria-pressed', String(b.dataset.v === v)); });
    if (v === 'posting' && !P.data) load();
  }
  $('hq-view').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) setView(b.dataset.v); });

  // ---------- loading ----------
  function load() {
    var key = ''; try { key = localStorage.getItem('hq_key') || ''; } catch (e) {}
    if (!key || P.loading) return;
    P.loading = true; $('p-status').textContent = '…';
    fetch('/api/admin?view=ig', { headers: { 'x-key': key } }).then(function (r) {
      if (r.status === 404) { try { localStorage.removeItem('hq_key'); } catch (e) {} window.hqGate('that key did not work'); throw 0; }
      return r.json();
    }).then(function (d) {
      $('gate').hidden = true; $('app').hidden = false;
      P.data = d; prepare(); render();
      var st = $('p-status');
      if (d.ig_error) { st.textContent = '⚠ instagram'; st.title = 'could not read the account: ' + d.ig_error; }
      else { st.textContent = 'updated ' + clock(new Date().toISOString()); st.title = ''; }
    }).catch(function (e) { if (e) { $('p-status').textContent = '⚠ error'; $('p-status').title = 'could not load: ' + (e.message || e); } })
      .then(function () { P.loading = false; });
  }
  $('p-reload').addEventListener('click', load);

  // One entry per New York day: the planned post (if any) with its status, plus any other posts that went out that day.
  function prepare() {
    var now = new Date(), today = nyDay(now), late = nyHour(now) >= POST_HOUR, days = {}, used = {};
    var day = function (k) { return days[k] || (days[k] = { plan: null, status: '', posted: null, other: [] }); };
    var media = P.data.media || [], igOk = !P.data.ig_error;
    P.data.queue.forEach(function (q) {
      var fl = firstLine(q.caption), hit = null;
      media.forEach(function (m, i) { if (!hit && !used[i] && fl && m.caption.indexOf(fl) === 0) { hit = m; used[i] = 1; } });
      var d = day(q.date);
      if (d.plan) { d.other.push({ plan: q, posted: hit }); return; } // a second post planned on one day (the early test)
      d.plan = q; d.posted = hit;
      d.status = hit ? 'posted' : !igOk ? 'scheduled' : q.date > today || (q.date === today && !late) ? 'scheduled' : q.date === today ? 'due' : 'missed';
    });
    media.forEach(function (m, i) { if (!used[i]) day(nyDay(new Date(m.time))).other.push({ media: m }); });
    Object.keys(days).forEach(function (k) { var d = days[k]; if (!d.plan && d.other.length) d.status = 'other'; });
    P.days = days; P.today = today;
    if (!P.month) P.month = today.slice(0, 7);
    if (!P.sel) P.sel = today;
  }

  // ---------- calendar ----------
  function render() {
    if (!P.data) return;
    var y = +P.month.slice(0, 4), m = +P.month.slice(5, 7) - 1;
    $('p-month').textContent = MON[m] + ' ' + y;
    var first = new Date(Date.UTC(y, m, 1)), lead = (first.getUTCDay() + 6) % 7, n = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    var cells = WD.map(function (w) { return '<div class="wd">' + w + '</div>'; }).join('');
    var count = { posted: 0, scheduled: 0, due: 0, missed: 0 };
    for (var i = 0; i < 42; i++) {
      var dn = i - lead + 1;
      if (i >= 35 && dn > n) break;
      if (dn < 1 || dn > n) { cells += '<div class="d out"></div>'; continue; }
      var k = keyOf(new Date(Date.UTC(y, m, dn))), d = P.days[k], st = d && d.status;
      if (st && count[st] != null) count[st]++;
      (d ? d.other : []).forEach(function (o) { if (o.plan && o.posted) count.posted++; });
      var img = d && d.plan ? d.plan.image : d && d.other[0] && d.other[0].media ? d.other[0].media.thumb : '';
      var extra = d ? d.other.length : 0;
      cells += '<button class="d' + (k === P.today ? ' today' : '') + (k === P.sel ? ' on' : '') + '" data-k="' + k + '">' +
        '<span class="n"><span>' + dn + '</span><span>' + (extra && d.plan ? '+' + extra : '') + '</span></span>' +
        '<span class="th"' + (img ? ' style="background-image:url(\'' + esc(img) + '\')"' : '') + '></span>' +
        '<span class="st s-' + (st || 'none') + '">' + (st ? '<i></i><span>' + LABEL[st] + '</span>' : '') + '</span></button>';
    }
    $('p-cal').innerHTML = cells;
    var last = P.data.queue.reduce(function (a, q) { return q.date > a ? q.date : a; }, '');
    var left = last ? Math.round((toD(last) - toD(P.today)) / 864e5) : -1;
    $('p-sum').innerHTML = '<span class="tag ok">' + count.posted + ' posted</span><span class="tag">' + count.scheduled + ' scheduled</span>' +
      (count.due ? '<span class="tag warn">' + count.due + ' due</span>' : '') + (count.missed ? '<span class="tag bad">' + count.missed + ' missed</span>' : '') +
      (last ? '<span class="tag' + (left < 4 ? ' warn' : '') + '">queue ends ' + longDay(last).slice(4) + '</span>' : '');
    renderDay();
  }
  $('p-cal').addEventListener('click', function (e) { var b = e.target.closest('button.d'); if (!b) return; P.sel = b.dataset.k; render(); });
  function shift(n) { var d = toD(P.month + '-01'); d.setUTCMonth(d.getUTCMonth() + n); P.month = keyOf(d).slice(0, 7); render(); }
  $('p-prev').addEventListener('click', function () { shift(-1); });
  $('p-next').addEventListener('click', function () { shift(1); });

  // ---------- the picked day ----------
  function statusTag(st, posted) {
    var cls = { posted: 'ok', due: 'warn', missed: 'bad', other: 'src' }[st] || '';
    return '<span class="tag ' + cls + '">' + LABEL[st] + (posted ? ' ' + clock(posted.time) : st === 'scheduled' ? ' · 6pm new york' : '') + '</span>';
  }
  function renderDay() {
    var k = P.sel, d = P.days[k], box = $('p-day');
    if (!d) { box.innerHTML = '<span class="th"></span><div class="tx"><h2>' + longDay(k) + '</h2><div class="empty">nothing planned</div></div>'; return; }
    var main = d.plan, img = main ? main.image : d.other[0].media.thumb;
    var link = function (m) { return m ? ' <a class="link" href="' + esc(m.link) + '" target="_blank" rel="noopener">open on instagram ↗</a>' : ''; };
    var html = '<img src="' + esc(img) + '" alt="">' + '<div class="tx"><h2>' + longDay(k) + (main ? ' · ' + esc(main.theme) : '') + '</h2>';
    if (main) html += statusTag(d.status, d.posted) + link(d.posted) + '<pre>' + esc(main.caption) + '</pre>';
    d.other.forEach(function (o) {
      if (o.plan) html += '<div class="more"><b>' + esc(o.plan.theme) + '</b> ' + statusTag(o.posted ? 'posted' : 'scheduled', o.posted) + link(o.posted) + '</div>';
      else html += '<div class="more">' + statusTag('other', o.media) + ' <span class="small">' + esc(o.media.type.toLowerCase()) + ' · ' + esc(firstLine(o.media.caption)) + '</span>' + link(o.media) + '</div>';
    });
    box.innerHTML = html + '</div>';
  }

  // the key gate starts the reports; load the calendar too when it is the open view
  var start = window.hqStart;
  window.hqStart = function () { start(); if (P.view === 'posting') { P.data = null; load(); } };
  setView(P.view);
})();
