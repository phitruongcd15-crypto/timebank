'use strict';
(function () {
  const T = window.TB;
  const { fmtDate, nowStr, toMin, fromMin, addDays, weekStart, weekdayShort, dayLabel, fmtDur, fmtClock, hhmm,
    noDiacritics, catMap, groupOf, catLabel, colorOf, typeOf, TYPE_NAME, intervals, sumBy, total, gaps,
    targetState, STATE_TEXT, applyOp, uid } = T;

  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const load = (k, def) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch (e) { return def; } };
  const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* đầy bộ nhớ */ } };

  const EMPTY = () => ({ cats: [], acts: [], tasks: [], targets: [], prefs: {} });
  const S = {
    cfg: load('tb_cfg', { url: '', key: '', worker: '' }),
    data: load('tb_data', EMPTY()),
    queue: load('tb_queue', []),
    tab: 'timer', ovRange: 'week', ovDate: fmtDate(new Date()), jDate: fmtDate(new Date()),
    online: true, syncing: false, err: '', showDone: false, loaded: false, pickCb: null
  };
  const SWATCHES = ['#2563EB', '#0D9488', '#DB2777', '#D97706', '#64748B', '#A16207', '#0891B2', '#7C3AED', '#16A34A', '#DC2626'];
  const TYPE_COLOR = { value: '#2563EB', maintain: '#64748B', free: '#7C3AED', none: '#94A3B8' };

  const ICON = {
    timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9.5 3h5"/>',
    overview: '<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="5" rx="2"/><rect x="13" y="10" width="8" height="11" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/>',
    journal: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
    tasks: '<path d="M5 12l4 4 10-10"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    cloud: '<path d="M18 10a6 6 0 0 0-11.6-1.5A4.5 4.5 0 0 0 7 18h11a4 4 0 0 0 0-8z"/>'
  };
  const svg = (n, s) => '<svg aria-hidden="true" width="' + (s || 24) + '" height="' + (s || 24) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + ICON[n] + '</svg>';

  /* ---------- Lưu trữ, đồng bộ ---------- */
  function persist() { store('tb_data', S.data); store('tb_queue', S.queue); }
  let syncTimer = null;
  function scheduleSync() { clearTimeout(syncTimer); syncTimer = setTimeout(sync, 500); }

  function mutate(op) {
    applyOp(S.data, op);
    S.queue.push(op);
    persist();
    render();
    scheduleSync();
  }

  async function api(body) {
    const r = await fetch(S.cfg.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ key: S.cfg.key }, body))
    });
    return r.json();
  }

  async function sync() {
    if (!S.cfg.url || !S.cfg.key || S.syncing) return;
    S.syncing = true;
    renderTop();
    const sent = S.queue.slice();
    try {
      const res = await api({ action: 'sync', ops: sent, from: addDays(fmtDate(new Date()), -70) });
      if (!res.ok) throw new Error(res.error || 'Lỗi máy chủ');
      S.queue = S.queue.slice(sent.length);
      const d = Object.assign(EMPTY(), res.data);
      S.queue.forEach(op => applyOp(d, op));
      S.data = d;
      S.online = true; S.err = ''; S.loaded = true;
      persist();
    } catch (e) {
      S.online = false;
      S.err = String(e && e.message || e);
    } finally {
      S.syncing = false;
      render();
    }
  }

  /* ---------- Bộ đếm ---------- */
  function getRunning() {
    const v = S.data.prefs.running;
    if (!v) return null;
    try { return JSON.parse(v); } catch (e) { return null; }
  }
  function setRunning(r) { mutate({ t: 'prefSet', v: { key: 'running', value: r ? JSON.stringify(r) : '' } }); }
  function saveSession(run, end) {
    if (toMin(end) - toMin(run.start) < 1) return false;
    mutate({ t: 'actSet', v: { id: uid('a'), start: run.start, end: end, cat: run.cat, note: run.note || '' } });
    return true;
  }
  function startCat(cat) {
    const run = getRunning();
    const now = nowStr();
    if (run && run.cat === cat) { toast('Đang chạy hoạt động này rồi'); return; }
    if (run) saveSession(run, now);
    setRunning({ cat: cat, start: now, ms: Date.now(), note: '' });
    S.tab = 'timer';
    render();
  }
  function stopTimer(endStr) {
    const run = getRunning();
    if (!run) return;
    const end = endStr || nowStr();
    if (toMin(end) <= toMin(run.start)) {
      if (!endStr) { setRunning(null); toast('Chạy chưa tới 1 phút nên không lưu phiên'); return; }
      toast('Giờ dừng phải sau giờ bắt đầu');
      return;
    }
    if (toMin(end) > toMin(nowStr())) { toast('Giờ dừng không được ở tương lai'); return; }
    saveSession(run, end);
    setRunning(null);
  }

  function topCats() {
    const cm = catMap(S.data.cats);
    const since = toMin(addDays(fmtDate(new Date()), -14));
    const cnt = {};
    S.data.acts.forEach(a => { if (toMin(a.start) >= since && cm[a.cat]) cnt[a.cat] = (cnt[a.cat] || 0) + 1; });
    let ids = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a]).slice(0, 6);
    if (ids.length < 6) {
      S.data.cats.filter(c => c.parent && !ids.includes(c.id)).sort((a, b) => (+a.sort || 0) - (+b.sort || 0))
        .forEach(c => { if (ids.length < 6) ids.push(c.id); });
    }
    return ids;
  }

  /* ---------- Giao diện chung ---------- */
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast.t);
    toast.t = setTimeout(() => t.classList.remove('show'), 2600);
  }
  function topBar(title, sub) {
    const q = S.queue.length;
    const stat = S.syncing ? 'Đang đồng bộ' : (!S.online ? 'Ngoại tuyến' : (q ? q + ' chờ gửi' : 'Đã đồng bộ'));
    return '<header class="top"><div><h1>' + esc(title) + '</h1>' + (sub ? '<div class="sub">' + esc(sub) + '</div>' : '') + '</div>' +
      '<div class="tools"><button class="icon' + (S.online ? '' : ' warn') + '" data-act="sync" aria-label="' + stat + '">' + svg('cloud', 22) + (q ? '<span class="badge">' + q + '</span>' : '') + '</button>' +
      '<button class="icon" data-act="settings" aria-label="Cài đặt">' + svg('gear', 22) + '</button></div></header>';
  }
  function renderTop() { const b = $('[data-act=sync]'); if (b) b.classList.toggle('spin', S.syncing); }

  function pill(label, act, id, on) {
    return '<button class="seg' + (on ? ' on' : '') + '" data-act="' + act + '" data-id="' + id + '">' + label + '</button>';
  }

  function bar24(ints, from, to, nowMark) {
    const segs = gaps(ints, from, to, 5).map(g => '<i class="gap" style="left:' + ((g.s - from) / 14.4) + '%;width:' + ((g.e - g.s) / 14.4) + '%"></i>').join('');
    const cm = catMap(S.data.cats);
    const used = ints.filter(x => x.e > from && x.s < from + 1440).map(x => {
      const s = Math.max(x.s, from), e = Math.min(x.e, from + 1440);
      return '<i style="left:' + ((s - from) / 14.4) + '%;width:' + ((e - s) / 14.4) + '%;background:' + colorOf(cm, x.cat) + '"></i>';
    }).join('');
    const mark = nowMark != null ? '<b class="now" style="left:' + ((nowMark - from) / 14.4) + '%"></b>' : '';
    return '<div class="bar24" role="img" aria-label="Thanh 24 giờ">' + segs + used + mark + '</div>' +
      '<div class="ticks"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span></div>';
  }

  /* ---------- Màn: Bộ đếm ---------- */
  function timerView() {
    const d = S.data, cm = catMap(d.cats), run = getRunning();
    const now = toMin(nowStr()), today = fmtDate(new Date()), from = toMin(today);
    const ints = intervals(d.acts, run, now);
    const logged = total(sumBy(ints, from, now, () => 'x'));
    const unlogged = Math.max(0, now - from - logged);
    const longH = +(JSON.parse(d.prefs.settings || '{}').longTimerHours) || 3;
    let card;
    if (run) {
      const el = now - toMin(run.start);
      const ms = run.ms || (Date.now() - el * 60000);
      card = '<div class="run"><div class="lbl"><span class="dot"></span>Đang chạy · bắt đầu ' + esc(run.start.slice(run.start.slice(0, 10) === today ? 11 : 5)) + '</div>' +
        '<div class="big" id="clock" data-ms="' + ms + '">' + fmtClock((Date.now() - ms) / 1000) + '</div>' +
        '<div class="what">' + esc(catLabel(cm, run.cat)) + '</div>' +
        (el >= longH * 60 ? '<div class="long">Bộ đếm đã chạy ' + fmtDur(el) + '. Nếu đã xong, hãy dừng hoặc chọn "Dừng lúc…".</div>' : '') +
        '<div class="btns"><button class="btn light" data-act="stop">Dừng</button><button class="btn line" data-act="stopAt">Dừng lúc…</button></div>' +
        '<button class="btn line wide" data-act="switch">Đổi hoạt động</button></div>';
    } else {
      card = '<div class="run idle"><div class="lbl">Chưa chạy</div><div class="what">Chạm một hoạt động bên dưới để bắt đầu</div></div>';
    }
    const tiles = topCats().map(id => {
      const c = cm[id], g = groupOf(cm, id);
      return '<button class="tile" data-act="startCat" data-id="' + esc(id) + '"><span class="stripe" style="background:' + esc(g.color) + '"></span><span><b>' + esc(g.name) + '</b><small>' + esc(c.parent ? c.name : 'Chung') + '</small></span></button>';
    }).join('');
    return topBar('Bộ đếm giờ', dayLabel(today) + '/' + today.slice(0, 4)) +
      '<div class="pad">' + card +
      '<div class="rowh"><h2>Chọn nhanh</h2><button class="link" data-act="manual">Nhập tay</button></div>' +
      '<div class="grid2">' + (tiles || '<p class="muted">Chưa có danh mục. Kết nối để tải danh mục mẫu.</p>') + '</div>' +
      '<button class="btn line wide" data-act="switch">Chọn hoạt động khác…</button>' +
      '<div class="card"><div class="rowh"><b>Hôm nay đã ghi</b><span class="muted">' + fmtDur(logged) + ' / ' + fmtDur(now - from) + ' đã trôi qua</span></div>' +
      '<div class="prog"><i style="width:' + Math.min(100, (now - from) ? logged / (now - from) * 100 : 0) + '%;background:var(--accent)"></i></div>' +
      (unlogged >= 5 ? '<div class="warnTxt">Còn ' + fmtDur(unlogged) + ' chưa ghi. <button class="link" data-act="tab" data-id="journal">Xem Nhật ký</button></div>' : '<div class="okTxt">Đã ghi gần như đủ.</div>') +
      '</div></div>';
  }

  /* ---------- Màn: Tổng quan ---------- */
  function overviewView() {
    const d = S.data, cm = catMap(d.cats), run = getRunning();
    const nowMin = toMin(nowStr());
    const ints = intervals(d.acts, run, nowMin);
    const wk = S.ovRange === 'week';
    const start = wk ? weekStart(S.ovDate) : S.ovDate;
    const from = toMin(start), len = wk ? 10080 : 1440;
    const to = Math.max(from, Math.min(from + len, nowMin));
    const gt = sumBy(ints, from, to, x => { const g = groupOf(cm, x.cat); return g ? g.id : 'none'; });
    const tt = sumBy(ints, from, to, x => typeOf(cm, x.cat));
    const sum = total(gt);
    const prev = total(sumBy(ints, from - len, from - len + (to - from), () => 'x'));
    const delta = sum - prev;
    const isCur = from + len > nowMin && from <= nowMin;
    const periodLabel = wk ? 'Tuần ' + start.slice(8, 10) + '/' + start.slice(5, 7) + ' – ' + addDays(start, 6).slice(8, 10) + '/' + addDays(start, 6).slice(5, 7) : dayLabel(start);

    const ids = Object.keys(gt).sort((a, b) => gt[b] - gt[a]);
    let acc = 0;
    const stops = ids.map(id => { const c = id === 'none' ? '#94A3B8' : cm[id].color; const a = acc / sum * 100; acc += gt[id]; return c + ' ' + a.toFixed(2) + '% ' + (acc / sum * 100).toFixed(2) + '%'; }).join(',');
    const legend = ids.map(id => '<div class="lg"><span class="sw" style="background:' + (id === 'none' ? '#94A3B8' : esc(cm[id].color)) + '"></span><span>' + esc(id === 'none' ? 'Chưa phân loại' : cm[id].name) + '</span><b>' + fmtDur(gt[id]) + '</b></div>').join('');
    const donut = sum ? '<div class="donut" style="background:conic-gradient(' + stops + ')"><div><b>' + fmtDur(sum) + '</b><small>đã ghi</small></div></div>' : '<div class="donut empty"><div><b>0p</b><small>chưa có dữ liệu</small></div></div>';

    let html = topBar('Tổng quan') + '<div class="pad">' +
      '<div class="seggrp">' + pill('Hôm nay', 'ovRange', 'day', !wk) + pill('Tuần', 'ovRange', 'week', wk) + '</div>' +
      '<div class="navrow"><button class="icon" data-act="ovPrev" aria-label="Kỳ trước">‹</button><div><b>' + esc(periodLabel) + '</b><div class="sub">' + (isCur ? 'Hiện tại' : '') + '</div></div><button class="icon" data-act="ovNext" aria-label="Kỳ sau">›</button></div>' +
      '<div class="card"><div class="donutrow">' + donut + '<div class="legend">' + (legend || '<span class="muted">Chưa có phiên nào trong kỳ này.</span>') + '</div></div>' +
      (prev || sum ? '<div class="note">' + (delta >= 0 ? 'Ghi nhiều hơn' : 'Ghi ít hơn') + ' kỳ trước ' + fmtDur(Math.abs(delta)) + '</div>' : '') + '</div>';

    // Phân loại giá trị / duy trì / tự do
    const typeIds = ['value', 'maintain', 'free', 'none'].filter(k => tt[k]);
    if (typeIds.length) {
      html += '<div class="card"><b>Tạo giá trị · Duy trì · Tự do</b><div class="stack">' +
        typeIds.map(k => '<i style="width:' + (tt[k] / sum * 100) + '%;background:' + TYPE_COLOR[k] + '"></i>').join('') + '</div>' +
        '<div class="legend row3">' + typeIds.map(k => '<div class="lg"><span class="sw" style="background:' + TYPE_COLOR[k] + '"></span><span>' + TYPE_NAME[k] + '</span><b>' + fmtDur(tt[k]) + '</b></div>').join('') + '</div></div>';
    }

    if (!wk) {
      html += '<div class="card"><div class="rowh"><b>24 giờ</b><span class="muted">' + (to - from < 1440 ? 'còn ' + fmtDur(1440 - (to - from)) : 'đủ ngày') + '</span></div>' +
        bar24(ints, from, to, isCur ? nowMin : null) +
        (to - from - sum >= 5 ? '<div class="warnTxt">Chưa ghi ' + fmtDur(to - from - sum) + '</div>' : '') + '</div>';
    } else {
      // 7 cột theo ngày
      const days = [];
      for (let i = 0; i < 7; i++) {
        const f = from + i * 1440;
        days.push({ lbl: weekdayShort(addDays(start, i)), v: total(sumBy(ints, f, Math.min(f + 1440, to), () => 'x')) });
      }
      const mx = Math.max.apply(null, days.map(x => x.v).concat([60]));
      html += '<div class="card"><b>Giờ ghi theo ngày</b><div class="cols">' + days.map(x => '<div class="col"><small>' + (x.v ? fmtDur(x.v) : '') + '</small><i style="height:' + (x.v / mx * 90) + 'px"></i><span>' + x.lbl + '</span></div>').join('') + '</div></div>';

      // Mục tiêu tuần
      const groups = d.cats.filter(c => !c.parent).sort((a, b) => (+a.sort || 0) - (+b.sort || 0));
      const tg = d.targets.filter(t => cm[t.cat]);
      html += '<div class="card"><div class="rowh"><b>Mục tiêu tuần</b><button class="link" data-act="targetsEdit">' + (tg.length ? 'Sửa' : 'Đặt mục tiêu') + '</button></div>' +
        (tg.length ? tg.map(t => {
          const act = gt[t.cat] || 0, st = targetState(act, t), den = ((+t.max || +t.min) || 1) * 60;
          const rng = (+t.min && +t.max) ? t.min + '–' + t.max + 'h' : (+t.min ? '≥ ' + t.min + 'h' : '≤ ' + t.max + 'h');
          return '<div class="tg"><div class="rowh"><span>' + esc(cm[t.cat].name) + '</span><span class="st ' + st + '">' + fmtDur(act) + ' / ' + rng + ' · ' + STATE_TEXT[st] + '</span></div><div class="prog"><i class="' + st + '" style="width:' + Math.min(100, act / den * 100) + '%"></i></div></div>';
        }).join('') : '<p class="muted">Chưa đặt mục tiêu. Ví dụ Học ≥ 6h, Giải trí ≤ 10h mỗi tuần.</p>') + '</div>';

      // Biên lai tuần
      const elapsed = to - from;
      html += '<div class="card receipt"><b>Biên lai tuần</b>' +
        '<div class="rc"><span>Đã trôi qua</span><b>' + fmtDur(elapsed) + '</b></div>' +
        '<div class="rc"><span>Đã ghi</span><b>' + fmtDur(sum) + '</b></div>' +
        ['value', 'maintain', 'free'].map(k => '<div class="rc sub2"><span>' + TYPE_NAME[k] + '</span><b>' + fmtDur(tt[k] || 0) + '</b></div>').join('') +
        '<div class="rc"><span>Chưa ghi</span><b class="' + (elapsed - sum >= 60 ? 'warnTxt' : '') + '">' + fmtDur(Math.max(0, elapsed - sum)) + '</b></div>' +
        (ids.length ? '<div class="rc"><span>Nhiều nhất</span><b>' + esc(ids[0] === 'none' ? 'Chưa phân loại' : cm[ids[0]].name) + ' · ' + fmtDur(gt[ids[0]]) + '</b></div>' : '') + '</div>';
    }

    // Việc đến hạn
    const today = fmtDate(new Date());
    const due = d.tasks.filter(t => !(+t.done) && t.due && t.due <= addDays(today, 1)).sort((a, b) => a.due < b.due ? -1 : 1).slice(0, 3);
    const inbox = d.tasks.filter(t => !(+t.done) && !t.due).length;
    html += '<div class="card"><div class="rowh"><b>Việc sắp đến hạn</b><button class="link" data-act="tab" data-id="tasks">Inbox: ' + inbox + ' việc</button></div>' +
      (due.length ? due.map(t => '<div class="trow"><span>' + esc(t.title) + '</span><small class="' + (t.due < today ? 'over' : '') + '">' + (t.due < today ? 'Quá hạn ' : (t.due === today ? 'Hôm nay' : 'Mai')) + (t.due < today ? t.due.slice(5) : '') + '</small></div>').join('') : '<p class="muted">Không có việc nào đến hạn hôm nay hoặc ngày mai.</p>') + '</div></div>';
    return html;
  }

  /* ---------- Màn: Nhật ký ---------- */
  function journalView() {
    const d = S.data, cm = catMap(d.cats), run = getRunning();
    const nowMin = toMin(nowStr()), from = toMin(S.jDate), end = from + 1440;
    const isToday = S.jDate === fmtDate(new Date());
    const to = isToday ? nowMin : end;
    const ints = intervals(d.acts, run, nowMin);
    const dayInts = ints.filter(x => x.e > from && x.s < end);
    const logged = total(sumBy(dayInts, from, to, () => 'x'));
    const gp = to > from ? gaps(dayInts, from, to, 5) : [];
    const rows = dayInts.map(x => ({ k: 'act', s: Math.max(x.s, from), e: Math.min(x.e, end), x: x }))
      .concat(gp.map(g => ({ k: 'gap', s: g.s, e: g.e }))).sort((a, b) => b.s - a.s || (a.k === 'gap' ? -1 : 1));
    const list = rows.map(r => {
      if (r.k === 'gap') {
        return '<div class="jr gapr"><span class="stripe" style="background:#F59E0B"></span><div><b>Chưa ghi</b><small>' + hhmm(r.s) + ' – ' + hhmm(r.e) + ' · ' + fmtDur(r.e - r.s) + '</small></div><button class="btn small" data-act="gapAdd" data-s="' + r.s + '" data-e="' + r.e + '">Thêm</button></div>';
      }
      const x = r.x;
      return '<button class="jr' + (x.running ? ' live' : '') + '" data-act="' + (x.running ? 'tab' : 'editAct') + '" data-id="' + (x.running ? 'timer' : esc(x.id)) + '"><span class="stripe" style="background:' + esc(colorOf(cm, x.cat)) + '"></span><div><b>' + esc(catLabel(cm, x.cat)) + '</b><small>' + hhmm(r.s) + ' – ' + (x.running ? 'đang chạy' : (r.e === end ? '24:00' : hhmm(r.e))) + (x.note ? ' · ' + esc(x.note) : '') + '</small></div><b class="dur">' + fmtDur(r.e - r.s) + '</b></button>';
    }).join('');
    return topBar('Nhật ký') + '<div class="pad">' +
      '<div class="navrow"><button class="icon" data-act="jPrev" aria-label="Ngày trước">‹</button><div><b>' + dayLabel(S.jDate) + '</b><div class="sub">' + (isToday ? 'Hôm nay · ' : '') + 'đã ghi ' + fmtDur(logged) + '</div></div><button class="icon" data-act="jNext" aria-label="Ngày sau">›</button></div>' +
      '<div class="card">' + bar24(dayInts, from, to, isToday ? nowMin : null) + '<div class="note">Vạch sọc vàng là khoảng trống chưa ghi' + (gp.length ? ' (' + fmtDur(gp.reduce((a, g) => a + g.e - g.s, 0)) + ')' : '') + '</div></div>' +
      '<div class="list">' + (list || '<p class="muted pad2">Chưa có phiên nào trong ngày này.</p>') + '</div>' +
      '<div class="rowh"><button class="link" data-act="manual">+ Thêm phiên thủ công</button><button class="link" data-act="jToday">Về hôm nay</button></div></div>';
  }

  /* ---------- Màn: Việc cần làm ---------- */
  function tasksView() {
    const d = S.data, cm = catMap(d.cats), today = fmtDate(new Date());
    const open = d.tasks.filter(t => !(+t.done));
    const row = t => '<div class="trow2"><button class="chk' + (+t.done ? ' on' : '') + '" data-act="taskToggle" data-id="' + esc(t.id) + '" aria-label="Đánh dấu xong">' + (+t.done ? '✓' : '') + '</button>' +
      '<button class="tt" data-act="taskEdit" data-id="' + esc(t.id) + '"><b' + (+t.done ? ' class="done"' : '') + '>' + esc(t.title) + '</b><small>' + (t.cat && cm[t.cat] ? esc(catLabel(cm, t.cat)) : 'Chưa chọn danh mục') + (t.due ? ' · ' + (t.due < today && !(+t.done) ? '<span class="over">quá hạn ' + t.due.slice(5) + '</span>' : t.due.slice(5)) : '') + '</small></button>' +
      (+t.done ? '' : '<button class="btn small" data-act="taskStart" data-id="' + esc(t.id) + '">Bắt đầu</button>') + '</div>';
    const sec = (title, arr) => arr.length ? '<h2>' + title + ' <small>' + arr.length + '</small></h2><div class="card nopad">' + arr.map(row).join('') + '</div>' : '';
    const dated = open.filter(t => t.due).sort((a, b) => a.due < b.due ? -1 : 1);
    const done = d.tasks.filter(t => +t.done).slice(-10).reverse();
    return topBar('Việc cần làm') + '<div class="pad"><button class="btn primary wide" data-act="taskAdd">+ Thêm việc</button>' +
      sec('Có hạn', dated) + sec('Inbox (không ngày)', open.filter(t => !t.due)) +
      (done.length ? '<button class="link" data-act="toggleDone">' + (S.showDone ? 'Ẩn' : 'Hiện') + ' việc đã xong (' + done.length + ')</button>' + (S.showDone ? '<div class="card nopad">' + done.map(row).join('') + '</div>' : '') : '') +
      (!open.length && !done.length ? '<p class="muted">Chưa có việc nào. Thêm việc để gắn với danh mục và bắt đầu bộ đếm nhanh.</p>' : '') + '</div>';
  }

  /* ---------- Điều hướng, vẽ ---------- */
  function connectView() {
    const dr = load('tb_draft', {});
    const val = k => esc(dr[k] !== undefined ? dr[k] : (S.cfg[k] || ''));
    return '<div class="pad connect"><h1>TimeBank</h1><p class="muted">Kết nối với Google Sheet của bạn. Dán URL Web App và mã truy cập (menu <b>⏳ TimeBank → Hiện URL &amp; mã truy cập</b> trong Sheet).</p>' +
      '<form data-form="cfg" class="form"><label>URL Web App<input name="url" required placeholder="Dán URL Web App hoặc cả link cài nhanh" value="' + val('url') + '"></label>' +
      '<label>Mã truy cập<input name="key" required autocomplete="off" value="' + val('key') + '"></label>' +
      '<label>URL Worker thông báo (không bắt buộc)<input name="worker" placeholder="https://….workers.dev" value="' + val('worker') + '"></label>' +
      '<button class="btn primary wide" type="submit">Lưu &amp; kết nối</button></form></div>';
  }

  function render() {
    const app = $('#app');
    if (!S.cfg.url || !S.cfg.key) { if (!app.querySelector('form[data-form=cfg]')) app.innerHTML = connectView(); $('#nav').classList.add('hidden'); return; }
    $('#nav').classList.remove('hidden');
    if (!S.loaded && !S.data.cats.length) {
      app.innerHTML = topBar('TimeBank') + '<div class="pad"><p class="muted">' + (S.err ? 'Không kết nối được: ' + esc(S.err) : 'Đang tải dữ liệu…') + '</p>' + (S.err ? '<button class="btn primary" data-act="sync">Thử lại</button> <button class="btn line" data-act="settings">Sửa kết nối</button>' : '') + '</div>';
      return;
    }
    const v = { timer: timerView, overview: overviewView, journal: journalView, tasks: tasksView }[S.tab];
    const sy = window.scrollY;
    app.innerHTML = v();
    window.scrollTo(0, sy);
    document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.id === S.tab));
  }

  /* ---------- Sheet (form) ---------- */
  function openSheet(html) { $('#sheetBody').innerHTML = html; $('#sheet').classList.remove('hidden'); }
  function closeSheet() { $('#sheet').classList.add('hidden'); $('#sheetBody').innerHTML = ''; }
  function openPicker(cb) { S.pickCb = cb; $('#picker').classList.remove('hidden'); $('#pickQ').value = ''; renderPicker(''); setTimeout(() => $('#pickQ').focus(), 50); }
  function closePicker() { $('#picker').classList.add('hidden'); S.pickCb = null; }
  function renderPicker(q) {
    q = noDiacritics(q);
    const cats = S.data.cats;
    const groups = cats.filter(c => !c.parent).sort((a, b) => (+a.sort || 0) - (+b.sort || 0));
    let html = '';
    groups.forEach(g => {
      const kids = cats.filter(c => c.parent === g.id).sort((a, b) => (+a.sort || 0) - (+b.sort || 0));
      const items = [{ id: g.id, name: g.name + ' (chung)' }].concat(kids.map(k => ({ id: k.id, name: k.name })))
        .filter(it => !q || noDiacritics(it.name + ' ' + g.name).includes(q));
      if (!items.length) return;
      html += '<div class="pg"><span class="sw" style="background:' + esc(g.color) + '"></span>' + esc(g.name) + ' <small>' + esc(TYPE_NAME[g.type] || '') + '</small></div>' +
        items.map(it => '<button class="pi" data-act="pick" data-id="' + esc(it.id) + '">' + esc(it.name) + '</button>').join('');
    });
    $('#pickList').innerHTML = html || '<p class="muted pad2">Không tìm thấy.</p>';
  }

  const dtl = s => s.replace(' ', 'T');
  const ltd = s => s.replace('T', ' ');
  const catBtn = (name, id) => {
    const cm = catMap(S.data.cats);
    return '<input type="hidden" name="' + name + '" value="' + esc(id || '') + '"><button type="button" class="btn line wide left" data-act="fieldCat" data-field="' + name + '">' + esc(id && cm[id] ? catLabel(cm, id) : 'Chọn danh mục…') + '</button>';
  };

  function actForm(a) {
    a = a || {};
    const now = nowStr();
    return '<h2>' + (a.id ? 'Sửa phiên' : 'Thêm phiên') + '</h2><form data-form="act" class="form"><input type="hidden" name="id" value="' + esc(a.id || '') + '">' +
      '<label>Danh mục' + catBtn('cat', a.cat) + '</label>' +
      '<div class="two"><label>Bắt đầu<input type="datetime-local" name="start" required value="' + dtl(a.start || now) + '"></label>' +
      '<label>Kết thúc<input type="datetime-local" name="end" required value="' + dtl(a.end || now) + '"></label></div>' +
      '<label>Ghi chú<input name="note" maxlength="200" value="' + esc(a.note || '') + '"></label>' +
      '<div class="btns"><button class="btn primary" type="submit">Lưu</button>' + (a.id ? '<button class="btn danger" type="button" data-act="delAct" data-id="' + esc(a.id) + '">Xóa</button>' : '') + '<button class="btn line" type="button" data-act="close">Hủy</button></div></form>';
  }
  function taskForm(t) {
    t = t || {};
    return '<h2>' + (t.id ? 'Sửa việc' : 'Thêm việc') + '</h2><form data-form="task" class="form"><input type="hidden" name="id" value="' + esc(t.id || '') + '">' +
      '<label>Tên việc<input name="title" required maxlength="200" value="' + esc(t.title || '') + '"></label>' +
      '<label>Hạn (bỏ trống = Inbox)<input type="date" name="due" value="' + esc(t.due || '') + '"></label>' +
      '<label>Danh mục' + catBtn('cat', t.cat) + '</label>' +
      '<div class="btns"><button class="btn primary" type="submit">Lưu</button>' + (t.id ? '<button class="btn danger" type="button" data-act="taskDel" data-id="' + esc(t.id) + '">Xóa</button>' : '') + '<button class="btn line" type="button" data-act="close">Hủy</button></div></form>';
  }
  function catForm(c, parentId) {
    c = c || {};
    const groups = S.data.cats.filter(x => !x.parent && x.id !== c.id);
    const par = c.id ? c.parent : (parentId || '');
    return '<h2>' + (c.id ? 'Sửa danh mục' : 'Thêm danh mục') + '</h2><form data-form="cat" class="form"><input type="hidden" name="id" value="' + esc(c.id || '') + '">' +
      '<label>Tên<input name="name" required maxlength="60" value="' + esc(c.name || '') + '"></label>' +
      '<label>Nhóm cha<select name="parent"><option value="">— Là nhóm chính —</option>' + groups.map(g => '<option value="' + esc(g.id) + '"' + (g.id === par ? ' selected' : '') + '>' + esc(g.name) + '</option>').join('') + '</select></label>' +
      '<label>Loại (chỉ áp dụng cho nhóm chính)<select name="type">' + ['value', 'maintain', 'free'].map(k => '<option value="' + k + '"' + ((c.type || 'value') === k ? ' selected' : '') + '>' + TYPE_NAME[k] + '</option>').join('') + '</select></label>' +
      '<fieldset><legend>Màu</legend><div class="sws">' + SWATCHES.map((s, i) => '<label class="swl"><input type="radio" name="color" value="' + s + '"' + ((c.color || SWATCHES[0]) === s ? ' checked' : '') + '><span style="background:' + s + '"></span></label>').join('') + '</div></fieldset>' +
      '<div class="btns"><button class="btn primary" type="submit">Lưu</button>' + (c.id ? '<button class="btn danger" type="button" data-act="catDel" data-id="' + esc(c.id) + '">Xóa</button>' : '') + '<button class="btn line" type="button" data-act="cats">Quay lại</button></div></form>';
  }
  function catsManager() {
    const cats = S.data.cats, groups = cats.filter(c => !c.parent).sort((a, b) => (+a.sort || 0) - (+b.sort || 0));
    return '<h2>Danh mục</h2><div class="cmgr">' + groups.map(g => {
      const kids = cats.filter(c => c.parent === g.id).sort((a, b) => (+a.sort || 0) - (+b.sort || 0));
      return '<div class="cg"><div class="rowh"><button class="link strong" data-act="catEdit" data-id="' + esc(g.id) + '"><span class="sw" style="background:' + esc(g.color) + '"></span>' + esc(g.name) + ' <small>' + TYPE_NAME[g.type] + '</small></button><button class="link" data-act="catAdd" data-id="' + esc(g.id) + '">+ con</button></div>' +
        kids.map(k => '<button class="ci" data-act="catEdit" data-id="' + esc(k.id) + '">' + esc(k.name) + '</button>').join('') + '</div>';
    }).join('') + '</div><div class="btns"><button class="btn primary" data-act="catAdd" data-id="">+ Nhóm mới</button><button class="btn line" data-act="close">Đóng</button></div>';
  }
  function targetsForm() {
    const groups = S.data.cats.filter(c => !c.parent).sort((a, b) => (+a.sort || 0) - (+b.sort || 0));
    const tm = {};
    S.data.targets.forEach(t => { tm[t.cat] = t; });
    return '<h2>Mục tiêu giờ mỗi tuần</h2><p class="muted">Để trống nếu không đặt. "Tối thiểu" là mức cần đạt, "tối đa" là mức không nên vượt.</p><form data-form="targets" class="form">' +
      groups.map(g => '<div class="tgf"><span><span class="sw" style="background:' + esc(g.color) + '"></span>' + esc(g.name) + '</span><label>Tối thiểu<input inputmode="decimal" name="min_' + esc(g.id) + '" value="' + (tm[g.id] && +tm[g.id].min ? tm[g.id].min : '') + '"></label><label>Tối đa<input inputmode="decimal" name="max_' + esc(g.id) + '" value="' + (tm[g.id] && +tm[g.id].max ? tm[g.id].max : '') + '"></label></div>').join('') +
      '<div class="btns"><button class="btn primary" type="submit">Lưu</button><button class="btn line" type="button" data-act="close">Hủy</button></div></form>';
  }
  function settingsSheet() {
    const st = JSON.parse(S.data.prefs.settings || '{}');
    const host = S.cfg.url ? S.cfg.url.replace(/^https?:\/\//, '').slice(0, 34) + '…' : 'chưa kết nối';
    return '<h2>Cài đặt</h2><div class="card"><div class="rowh"><span>Kết nối</span><span class="muted">' + esc(S.online ? 'Đã kết nối' : 'Ngoại tuyến') + '</span></div><small class="muted">' + esc(host) + '</small>' +
      (S.err ? '<div class="warnTxt">' + esc(S.err) + '</div>' : '') + '<button class="btn line wide" data-act="editCfg">Sửa kết nối</button></div>' +
      '<form data-form="settings" class="form card"><label>Nhắc khi bộ đếm chạy quá (giờ)<input inputmode="decimal" name="longTimerHours" value="' + esc(st.longTimerHours || 3) + '"></label><button class="btn primary wide" type="submit">Lưu</button></form>' +
      '<div class="btns col"><button class="btn line wide" data-act="enablePush">Bật thông báo đẩy</button><button class="btn line wide" data-act="cats">Quản lý danh mục</button><button class="btn line wide" data-act="exportCsv">Xuất CSV</button><button class="btn line wide" data-act="close">Đóng</button></div>' +
      '<p class="muted small">TimeBank v1 · dữ liệu nằm trong Google Sheet của bạn</p>';
  }

  /* ---------- Xử lý form ---------- */
  // Nhận cả link cài nhanh (có #url=&key=&worker=) hoặc chỉ URL Web App.
  function parseLink(v) {
    v = String(v || '').trim();
    const i = v.indexOf('#');
    if (i >= 0) {
      const p = new URLSearchParams(v.slice(i + 1));
      if (p.get('url')) return { url: p.get('url'), key: p.get('key') || '', worker: p.get('worker') || '' };
    }
    return { url: v, key: '', worker: '' };
  }
  document.addEventListener('input', e => {
    const f = e.target.closest && e.target.closest('form[data-form=cfg]');
    if (!f) return;
    if (e.target.name === 'url' && e.target.value.indexOf('#url=') >= 0) {
      const q = parseLink(e.target.value);
      f.elements.url.value = q.url;
      if (q.key) f.elements.key.value = q.key;
      if (q.worker) f.elements.worker.value = q.worker;
    }
    store('tb_draft', { url: f.elements.url.value, key: f.elements.key.value, worker: f.elements.worker.value });
  });
  const forms = {
    cfg(fd) {
      const q = parseLink(fd.get('url'));
      S.cfg = { url: q.url, key: q.key || fd.get('key').trim(), worker: (q.worker || fd.get('worker') || '').trim().replace(/\/$/, '') };
      store('tb_cfg', S.cfg); try { localStorage.removeItem('tb_draft'); } catch (e) { } closeSheet(); S.err = ''; render(); sync();
    },
    act(fd) {
      const start = ltd(fd.get('start')), end = ltd(fd.get('end')), cat = fd.get('cat');
      if (!cat) return toast('Chọn danh mục');
      if (toMin(end) <= toMin(start)) return toast('Giờ kết thúc phải sau giờ bắt đầu');
      mutate({ t: 'actSet', v: { id: fd.get('id') || uid('a'), start: start, end: end, cat: cat, note: fd.get('note').trim() } });
      closeSheet(); toast('Đã lưu');
    },
    task(fd) {
      const old = S.data.tasks.find(t => t.id === fd.get('id')) || {};
      mutate({ t: 'taskSet', v: { id: old.id || uid('t'), title: fd.get('title').trim(), due: fd.get('due') || '', done: +old.done || 0, cat: fd.get('cat') || '' } });
      closeSheet();
    },
    cat(fd) {
      const id = fd.get('id') || uid('c'), parent = fd.get('parent') || '';
      const par = parent ? S.data.cats.find(c => c.id === parent) : null;
      const sort = (S.data.cats.filter(c => (c.parent || '') === parent).reduce((m, c) => Math.max(m, +c.sort || 0), -1)) + 1;
      const old = S.data.cats.find(c => c.id === id);
      mutate({ t: 'catSet', v: { id: id, parent: parent, name: fd.get('name').trim(), color: par ? par.color : fd.get('color'), type: par ? par.type : fd.get('type'), sort: old ? old.sort : sort, archived: 0 } });
      if (!parent) S.data.cats.filter(c => c.parent === id).forEach(k => mutate({ t: 'catSet', v: { id: k.id, color: fd.get('color'), type: fd.get('type') } }));
      openSheet(catsManager());
    },
    targets(fd) {
      S.data.cats.filter(c => !c.parent).forEach(g => {
        const mn = parseFloat(String(fd.get('min_' + g.id) || '').replace(',', '.')) || 0;
        const mx = parseFloat(String(fd.get('max_' + g.id) || '').replace(',', '.')) || 0;
        const old = S.data.targets.find(t => t.cat === g.id);
        if ((old ? (+old.min || 0) : 0) !== mn || (old ? (+old.max || 0) : 0) !== mx) mutate({ t: 'targetSet', v: { cat: g.id, min: mn, max: mx } });
      });
      closeSheet();
    },
    settings(fd) {
      const h = parseFloat(String(fd.get('longTimerHours')).replace(',', '.')) || 3;
      const st = JSON.parse(S.data.prefs.settings || '{}'); st.longTimerHours = Math.max(0.5, h);
      mutate({ t: 'prefSet', v: { key: 'settings', value: JSON.stringify(st) } });
      toast('Đã lưu');
    },
    stopAt(fd) { closeSheet(); stopTimer(ltd(fd.get('end'))); }
  };
  document.addEventListener('submit', e => {
    const f = e.target.closest('form[data-form]');
    if (!f) return;
    e.preventDefault();
    const fn = forms[f.dataset.form];
    if (fn) fn(new FormData(f), f);
  });

  /* ---------- Hành động ---------- */
  const actions = {
    tab(el, id) { S.tab = id; closeSheet(); render(); window.scrollTo(0, 0); },
    sync() { sync(); },
    settings() { openSheet(settingsSheet()); },
    close() { closeSheet(); },
    editCfg() { openSheet('<h2>Kết nối</h2>' + connectView().replace(/^<div class="pad connect"><h1>TimeBank<\/h1>/, '<div>')); },
    startCat(el, id) { startCat(id); },
    stop() { stopTimer(); },
    stopAt() { openSheet('<h2>Dừng lúc</h2><form data-form="stopAt" class="form"><label>Giờ kết thúc thật<input type="datetime-local" name="end" required value="' + dtl(nowStr()) + '" max="' + dtl(nowStr()) + '"></label><div class="btns"><button class="btn primary" type="submit">Dừng</button><button class="btn line" type="button" data-act="close">Hủy</button></div></form>'); },
    switch() { openPicker(id => { closePicker(); startCat(id); }); },
    manual() { openSheet(actForm()); },
    gapAdd(el) { openSheet(actForm({ start: fromMin(+el.dataset.s), end: fromMin(+el.dataset.e) })); },
    editAct(el, id) { const a = S.data.acts.find(x => x.id === id); if (a) openSheet(actForm(a)); },
    delAct(el, id) { if (confirm('Xóa phiên này?')) { mutate({ t: 'actDel', id: id }); closeSheet(); } },
    fieldCat(el) {
      const form = el.closest('form'), name = el.dataset.field;
      openPicker(id => {
        form.querySelector('[name=' + name + ']').value = id;
        el.textContent = catLabel(catMap(S.data.cats), id);
        closePicker();
      });
    },
    pick(el, id) { const cb = S.pickCb; if (cb) cb(id); },
    pickClose() { closePicker(); },
    jPrev() { S.jDate = addDays(S.jDate, -1); render(); },
    jNext() { S.jDate = addDays(S.jDate, 1); render(); },
    jToday() { S.jDate = fmtDate(new Date()); render(); },
    ovRange(el, id) { S.ovRange = id; render(); },
    ovPrev() { S.ovDate = addDays(S.ovDate, S.ovRange === 'week' ? -7 : -1); render(); },
    ovNext() { S.ovDate = addDays(S.ovDate, S.ovRange === 'week' ? 7 : 1); render(); },
    targetsEdit() { openSheet(targetsForm()); },
    taskAdd() { openSheet(taskForm()); },
    taskEdit(el, id) { const t = S.data.tasks.find(x => x.id === id); if (t) openSheet(taskForm(t)); },
    taskDel(el, id) { if (confirm('Xóa việc này?')) { mutate({ t: 'taskDel', id: id }); closeSheet(); } },
    taskToggle(el, id) { const t = S.data.tasks.find(x => x.id === id); if (t) mutate({ t: 'taskSet', v: { id: id, done: +t.done ? 0 : 1 } }); },
    taskStart(el, id) {
      const t = S.data.tasks.find(x => x.id === id);
      if (!t) return;
      if (t.cat && catMap(S.data.cats)[t.cat]) startCat(t.cat);
      else openPicker(c => { closePicker(); mutate({ t: 'taskSet', v: { id: id, cat: c } }); startCat(c); });
    },
    toggleDone() { S.showDone = !S.showDone; render(); },
    cats() { openSheet(catsManager()); },
    catAdd(el, id) { openSheet(catForm(null, id)); },
    catEdit(el, id) { const c = S.data.cats.find(x => x.id === id); if (c) openSheet(catForm(c)); },
    catDel(el, id) {
      if (S.data.cats.some(c => c.parent === id)) return toast('Hãy xóa hoặc chuyển các danh mục con trước');
      if (confirm('Xóa danh mục này? Các phiên cũ sẽ hiện "Chưa phân loại".')) { mutate({ t: 'catDel', id: id }); openSheet(catsManager()); }
    },
    exportCsv() { exportCsv(); },
    enablePush() { enablePush(); }
  };
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const fn = actions[el.dataset.act];
    if (fn) fn(el, el.dataset.id, e);
  });
  $('#pickQ').addEventListener('input', e => renderPicker(e.target.value));
  $('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') closeSheet(); });
  $('#picker').addEventListener('click', e => { if (e.target.id === 'picker') closePicker(); });

  /* ---------- Xuất CSV, thông báo ---------- */
  function csvCell(v) {
    v = String(v == null ? '' : v);
    if (/^[=+\-@]/.test(v)) v = "'" + v;
    return '"' + v.replace(/"/g, '""') + '"';
  }
  function exportCsv() {
    const cm = catMap(S.data.cats);
    const rows = [['Bắt đầu', 'Kết thúc', 'Phút', 'Nhóm', 'Danh mục', 'Ghi chú']].concat(
      S.data.acts.slice().sort((a, b) => a.start < b.start ? -1 : 1).map(a => {
        const g = groupOf(cm, a.cat), c = cm[a.cat];
        return [a.start, a.end, toMin(a.end) - toMin(a.start), g ? g.name : '', c ? c.name : '', a.note];
      }));
    const blob = new Blob(['﻿' + rows.map(r => r.map(csvCell).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'timebank-' + fmtDate(new Date()) + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
  }
  const b64u = s => { s = s.replace(/-/g, '+').replace(/_/g, '/'); const p = atob(s + '='.repeat((4 - s.length % 4) % 4)); return Uint8Array.from(p, c => c.charCodeAt(0)); };
  async function enablePush() {
    try {
      if (!S.cfg.worker) return toast('Chưa nhập URL Worker trong phần Kết nối');
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) return toast('Thiết bị chưa hỗ trợ thông báo. Trên iPhone hãy thêm app vào Màn hình chính trước.');
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') return toast('Chưa được cấp quyền thông báo');
      const reg = await navigator.serviceWorker.ready;
      const vap = await (await fetch(S.cfg.worker + '/vapid')).json();
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(vap.key) });
      mutate({ t: 'pushSub', v: sub.toJSON() });
      toast('Đã bật thông báo');
    } catch (e) { toast('Không bật được thông báo: ' + (e.message || e)); }
  }

  /* ---------- Khởi động ---------- */
  function readHash() {
    const h = location.hash.slice(1);
    if (!h) return;
    const p = new URLSearchParams(h);
    if (p.get('url') || p.get('key')) {
      S.cfg = { url: p.get('url') || S.cfg.url, key: p.get('key') || S.cfg.key, worker: p.get('worker') || S.cfg.worker || '' };
      store('tb_cfg', S.cfg);
      history.replaceState(null, '', location.pathname + location.search);
    }
  }
  readHash();
  document.querySelectorAll('#nav button').forEach(b => { b.innerHTML = svg(b.dataset.id) + '<span>' + b.dataset.label + '</span>'; });
  render();
  sync();
  window.addEventListener('online', sync);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { render(); sync(); } });
  setInterval(() => { const c = $('#clock'); if (c) c.textContent = fmtClock((Date.now() - (+c.dataset.ms)) / 1000); }, 1000);
  setInterval(() => { if ($('#sheet').classList.contains('hidden') && $('#picker').classList.contains('hidden') && !document.hidden) render(); }, 60000);
  setInterval(() => { if (!document.hidden) sync(); }, 120000);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
})();
