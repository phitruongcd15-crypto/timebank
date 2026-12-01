'use strict';
/* TimeBank – logic thuần (không đụng DOM) để dùng chung với bộ kiểm thử. */
(function (root) {
  const pad = n => String(n).padStart(2, '0');

  function fmtDate(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function nowStr(d) { d = d || new Date(); return fmtDate(d) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }

  // Chuỗi 'yyyy-MM-dd[ HH:mm]' -> số phút (giờ địa phương, không lệch múi giờ)
  function toMin(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(s || '');
    if (!m) return NaN;
    return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)) / 60000;
  }
  function fromMin(min) {
    const d = new Date(min * 60000);
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()) + ' ' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes());
  }
  function addDays(ds, n) { return fromMin(toMin(ds) + n * 1440).slice(0, 10); }
  function weekStart(ds) {
    const wd = (new Date(toMin(ds) * 60000).getUTCDay() + 6) % 7;
    return addDays(ds, -wd);
  }
  function weekdayShort(ds) { return ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][new Date(toMin(ds) * 60000).getUTCDay()]; }
  function dayLabel(ds) {
    const wd = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'][new Date(toMin(ds) * 60000).getUTCDay()];
    return wd + ', ' + ds.slice(8, 10) + '/' + ds.slice(5, 7);
  }

  function fmtDur(min) {
    min = Math.max(0, Math.round(min));
    const h = Math.floor(min / 60), m = min % 60;
    if (h && m) return h + 'h ' + pad(m) + 'p';
    if (h) return h + 'h';
    return m + 'p';
  }
  function fmtClock(sec) {
    sec = Math.max(0, Math.floor(sec));
    return pad(Math.floor(sec / 3600)) + ':' + pad(Math.floor(sec % 3600 / 60)) + ':' + pad(sec % 60);
  }
  function hhmm(min) { return fromMin(min).slice(11); }

  function noDiacritics(s) {
    return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
  }

  /* ----- Danh mục ----- */
  function catMap(cats) { const m = {}; cats.forEach(c => { m[c.id] = c; }); return m; }
  function groupOf(cm, id) {
    const c = cm[id];
    if (!c) return null;
    return c.parent && cm[c.parent] ? cm[c.parent] : c;
  }
  function catLabel(cm, id) {
    const c = cm[id];
    if (!c) return 'Chưa phân loại';
    const g = groupOf(cm, id);
    return g && g.id !== c.id ? g.name + ' › ' + c.name : c.name;
  }
  function colorOf(cm, id) { const g = groupOf(cm, id); return g ? g.color : '#94A3B8'; }
  function typeOf(cm, id) { const g = groupOf(cm, id); return g ? g.type : 'none'; }
  const TYPE_NAME = { value: 'Tạo giá trị', maintain: 'Duy trì', free: 'Tự do', none: 'Chưa phân loại' };

  /* ----- Khoảng thời gian ----- */
  function intervals(acts, running, nowMin) {
    const out = acts.map(a => ({ id: a.id, s: toMin(a.start), e: toMin(a.end), cat: a.cat, note: a.note }))
      .filter(x => x.e > x.s);
    if (running) {
      const s = toMin(running.start);
      if (nowMin > s) out.push({ id: 'running', s: s, e: nowMin, cat: running.cat, note: running.note, running: true });
    }
    return out.sort((a, b) => a.s - b.s);
  }
  function sumBy(ints, from, to, keyFn) {
    const r = {};
    ints.forEach(x => {
      const s = Math.max(x.s, from), e = Math.min(x.e, to);
      if (e > s) { const k = keyFn(x); r[k] = (r[k] || 0) + (e - s); }
    });
    return r;
  }
  function total(map) { return Object.keys(map).reduce((a, k) => a + map[k], 0); }
  // Khoảng trống chưa ghi trong [from, to]
  function gaps(ints, from, to, minGap) {
    minGap = minGap || 5;
    let cur = from;
    const res = [];
    ints.filter(x => x.e > from && x.s < to).sort((a, b) => a.s - b.s).forEach(x => {
      if (x.s - cur >= minGap) res.push({ s: cur, e: Math.min(x.s, to) });
      cur = Math.max(cur, x.e);
    });
    if (to - cur >= minGap) res.push({ s: cur, e: to });
    return res;
  }

  /* ----- Mục tiêu tuần: xanh / vàng / đỏ ----- */
  function targetState(actualMin, t) {
    const min = (+t.min || 0) * 60, max = (+t.max || 0) * 60;
    if (max && actualMin > max) return 'over';
    if (max && actualMin >= max * 0.8) return 'near';
    if (min && actualMin < min) return 'under';
    return 'ok';
  }
  const STATE_TEXT = { over: 'Vượt mức', near: 'Gần chạm trần', under: 'Chưa đủ', ok: 'Đạt' };

  /* ----- Áp dụng thao tác lên dữ liệu (dùng cho offline) ----- */
  function applyOp(d, op) {
    function upsert(arr, keyField, v) {
      const i = arr.findIndex(x => x[keyField] === v[keyField]);
      if (i >= 0) arr[i] = Object.assign({}, arr[i], v); else arr.push(Object.assign({}, v));
    }
    switch (op.t) {
      case 'actSet': upsert(d.acts, 'id', op.v); break;
      case 'actDel': d.acts = d.acts.filter(a => a.id !== op.id); break;
      case 'catSet': upsert(d.cats, 'id', op.v); break;
      case 'catDel': d.cats = d.cats.filter(c => c.id !== op.id); break;
      case 'taskSet': upsert(d.tasks, 'id', op.v); break;
      case 'taskDel': d.tasks = d.tasks.filter(t => t.id !== op.id); break;
      case 'targetSet':
        if (!(+op.v.min) && !(+op.v.max)) d.targets = d.targets.filter(t => t.cat !== op.v.cat);
        else upsert(d.targets, 'cat', op.v);
        break;
      case 'prefSet': d.prefs[op.v.key] = op.v.value; break;
      default: break;
    }
    return d;
  }

  function uid(p) { return (p || 'x') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  const api = {
    pad, fmtDate, nowStr, toMin, fromMin, addDays, weekStart, weekdayShort, dayLabel,
    fmtDur, fmtClock, hhmm, noDiacritics, catMap, groupOf, catLabel, colorOf, typeOf, TYPE_NAME,
    intervals, sumBy, total, gaps, targetState, STATE_TEXT, applyOp, uid
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TB = api;
})(typeof window !== 'undefined' ? window : globalThis);
