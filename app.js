// NGL-Salary — інтерфейс. Усі дані лежать лише на цьому пристрої (localStorage), інтернет не потрібен.
(() => {
  'use strict';
  const C = window.NGLCalc;
  const KEY = 'ngl-salary:v1';

  // ---------- Сховище ----------
  function load() {
    try {
      const d = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (d && typeof d === 'object') {
        return { settings: { ...C.DEFAULT_SETTINGS, ...(d.settings || {}) }, entries: Array.isArray(d.entries) ? d.entries : [], running: d.running || null };
      }
    } catch (e) { /* пошкоджені дані — починаємо з чистого */ }
    return { settings: { ...C.DEFAULT_SETTINGS }, entries: [], running: null };
  }
  let db = load();
  const save = () => {
    try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { toast('Не вдалося зберегти: ' + e.message, true); }
  };

  // ---------- Дати ----------
  const pad = (n) => String(n).padStart(2, '0');
  const dstr = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const today = () => dstr(new Date());
  const hm = (d) => pad(d.getHours()) + ':' + pad(d.getMinutes());
  const MONTHS = ['Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень', 'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень'];
  const MONTHS_GEN = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
  const WD = ['Неділя', 'Понеділок', 'Вівторок', 'Середа', 'Четвер', 'Пʼятниця', 'Субота'];
  const WD_S = ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
  const parseD = (s) => new Date(s + 'T12:00:00');
  const dayLabel = (s) => { const d = parseD(s); return WD_S[d.getDay()] + ', ' + d.getDate() + ' ' + MONTHS_GEN[d.getMonth()]; };
  const ymOf = (s) => s.slice(0, 7);
  const shiftYm = (ym, k) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + k, 1); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };

  const TYPES = [{ id: 'office', name: 'Офіс' }, { id: 'remote', name: 'Віддалено' }, { id: 'trip', name: 'Відрядження' }, { id: 'other', name: 'Інше' }];
  const typeName = (id) => (TYPES.find((t) => t.id === id) || TYPES[0]).name;

  // ---------- Стан екрана ----------
  const ui = { view: 'home', ym: ymOf(today()), sel: today(), sheet: null };

  // ---------- Допоміжне ----------
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (v) => C.fmtMoney(v, db.settings.currency);
  const sym = () => (C.CURRENCIES[db.settings.currency] || C.CURRENCIES.EUR).sym;
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const numStr = (v) => String(v).replace('.', ',');

  const ICONS = {
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    logo: '<circle cx="12" cy="12" r="9"/><path d="M12 12V7"/><path d="M12 12l4.6-4.6"/><path d="M13.4 7.2h3.4v3.4"/>',
    cal: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    left: '<path d="M15 18l-6-6 6-6"/>',
    right: '<path d="M9 18l6-6-6-6"/>',
    play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke="none"/>',
    stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor" stroke="none"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    down: '<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>',
    up: '<path d="M12 21V9M7 14l5-5 5 5M4 3h16"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'
  };
  const ic = (n) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;

  function toast(msg, bad) {
    const t = document.createElement('div');
    t.className = 'toast';
    if (bad) t.style.background = '#dc2626';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 2200);
  }

  // ---------- Навігація ----------
  const NAV = [{ id: 'home', name: 'Години', icon: 'clock' }, { id: 'calendar', name: 'Календар', icon: 'cal' }, { id: 'settings', name: 'Налаштування', icon: 'gear' }];

  function renderNav() {
    document.getElementById('side').innerHTML = `
      <div class="brand"><div class="logo">${ic('logo')}</div><span><span style="color:#22c55e">N</span><span style="color:#86efac">G</span><span style="color:#22c55e">L</span><b style="color:#93c5fd">-Salary</b></span></div>
      <nav>${NAV.map((n) => `<button class="nav ${ui.view === n.id ? 'on' : ''}" data-act="view" data-v="${n.id}"><span>${ic(n.icon)}</span>${n.name}</button>`).join('')}</nav>
      <button class="btn pri add" data-act="add">${ic('plus')} Додати години</button>
      <button class="btn" data-act="export">${ic('down')} Excel за місяць</button>
      <div class="foot">Дані зберігаються лише на цьому пристрої.</div>`;
    if (!document.getElementById('scrim')) { const sc = document.createElement('div'); sc.id = 'scrim'; sc.className = 'scrim'; sc.dataset.act = 'drawer-close'; document.body.appendChild(sc); }
  }

  function topBar() {
    return `<div class="top">
      <button class="tile-btn menu-btn" data-act="menu" aria-label="Меню">${ic('menu')}</button>
      <div class="logo">${ic('logo')}</div>
      <div class="brand"><span><span style="color:#22c55e">N</span><span style="color:#86efac">G</span><span style="color:#22c55e">L</span><b>-Salary</b></span></div>
      <button class="tile-btn add-btn" data-act="add" aria-label="Додати години">${ic('plus')}</button>
    </div>`;
  }

  function monthBar() {
    const [y, m] = ui.ym.split('-').map(Number);
    return `<div class="month">
      <button class="tile-btn" data-act="month" data-k="-1" aria-label="Попередній місяць">${ic('left')}</button>
      <h2>${MONTHS[m - 1]} ${y}</h2>
      <button class="tile-btn" data-act="month" data-k="1" aria-label="Наступний місяць">${ic('right')}</button>
    </div>`;
  }

  // ---------- Головна ----------
  function shiftCard() {
    const r = db.running;
    if (r) {
      const started = new Date(r.startedAt);
      return `<div class="card hl shift">
        <div class="t"><div class="eyebrow">На зміні з ${hm(started)}</div><div class="timer" id="timer">${elapsed(r.startedAt)}</div></div>
        <button class="big-btn stop" data-act="stop">${ic('stop')} Закінчити</button>
      </div>`;
    }
    return `<div class="card shift">
      <div class="t"><div class="eyebrow">Зміна</div><div class="timer">0:00:00</div></div>
      <button class="big-btn" data-act="start">${ic('play')} Почати</button>
    </div>`;
  }
  function elapsed(ts) {
    const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    return Math.floor(s / 3600) + ':' + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60);
  }

  function earningsCard(sum) {
    const st = db.settings;
    const rows = [
      ['Години · ' + C.fmtHM(sum.workMin) + ' × ' + money(C.num(st.rate)), sum.pay.base],
      ['Нічні · ' + C.fmtHM(sum.nightMin) + ' · +' + C.num(st.nightPct) + '%', sum.pay.night],
      ['Переробка · ' + C.fmtHM(sum.overMin) + ' · +' + C.num(st.overPct) + '%', sum.pay.over],
      ['Строчки · ' + sum.lines.toLocaleString('uk-UA'), sum.pay.lines],
      ['Тонаж · ' + numStr(C.round2(sum.tons)) + ' т', sum.pay.tons],
      ['Вихідні · ' + sum.weekendDays, sum.pay.weekend]
    ];
    return `<div class="card hl">
      <div class="rows">${rows.map(([l, v]) => `<div class="row"><span>${esc(l)}</span><span>${money(v)}</span></div>`).join('')}</div>
      <div class="total"><span class="eyebrow">Разом за місяць</span><b>${money(sum.pay.total)}</b></div>
    </div>`;
  }

  function feedItem(e) {
    const w = C.workMinutes(e);
    const isToday = e.date === today();
    return `<button class="item" data-act="edit" data-id="${esc(e.id)}">
      <div class="ico ${isToday ? 'live' : ''}">${ic('check')}</div>
      <div class="tx"><b>${esc(dayLabel(e.date))}</b><span>${esc(typeName(e.type))} · ${esc(e.start)}–${esc(e.end)}${C.num(e.brk) ? ' · перерва ' + C.num(e.brk) + ' хв' : ''}</span></div>
      <div class="rt">${C.num(e.bonus) ? '<span class="pill ok">вихідний</span>' : (C.nightMinutes(e, db.settings) ? '<span class="pill">нічні</span>' : '')}<b>${C.fmtHM(w)}</b></div>
    </button>`;
  }

  function viewHome() {
    const sum = C.monthSummary(db.entries, db.settings, ui.ym);
    const pct = sum.normMin ? Math.round(sum.workMin / sum.normMin * 100) : 0;
    const R = 54, L = 2 * Math.PI * R, dash = Math.min(1, pct / 100) * L;
    const left = Math.max(0, sum.normMin - sum.workMin);
    const now = new Date();
    const [y, m] = ui.ym.split('-').map(Number);
    const dim = new Date(y, m, 0).getDate();
    const maxDay = Math.max(600, ...Object.values(sum.days));
    const bars = Array.from({ length: dim }, (_, i) => {
      const ds = ui.ym + '-' + pad(i + 1), v = sum.days[ds] || 0;
      return `<i class="${v ? '' : 'zero'} ${ds === today() ? 'today' : ''}" style="height:${v ? Math.max(6, v / maxDay * 100) : 3}%" title="${i + 1}: ${C.fmtHM(v)}"></i>`;
    }).join('');
    const list = sum.entries.slice().sort((a, b) => (b.date + b.start).localeCompare(a.date + a.start));
    const todayMin = (sum.days[today()] || 0);

    return topBar() + `
      <div class="eyebrow">${WD[now.getDay()]}, ${now.getDate()} ${MONTHS_GEN[now.getMonth()]}</div>
      <h1 class="hello">${greet()}</h1>
      <div class="cols"><div>
        ${shiftCard()}
        <div class="sec"><span class="eyebrow">Місяць</span></div>
        ${monthBar()}
        <div class="card hero">
          <div class="ring">
            <svg viewBox="0 0 132 132" aria-hidden="true"><defs><linearGradient id="rg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#60a5fa"/><stop offset="1" stop-color="#2563eb"/></linearGradient></defs>
              <circle cx="66" cy="66" r="${R}" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="16"/>
              ${dash > 0.5 ? `<circle cx="66" cy="66" r="${R}" fill="none" stroke="url(#rg)" stroke-width="16" stroke-linecap="round" stroke-dasharray="${dash.toFixed(1)} ${L.toFixed(1)}"/>` : ''}</svg>
            <div class="c"><b>${pct}<span style="font-size:18px;color:#c7d2fe">%</span></b><small>НОРМИ</small></div>
          </div>
          <div class="kv">
            <div><div class="eyebrow">Відпрацьовано</div><div class="v xl">${C.fmtHM(sum.workMin)}</div><div class="sub">з ${C.fmtHM(sum.normMin)} · ${left ? 'ще ' + C.fmtHM(left) : 'норму виконано'}</div></div>
            <div><div class="eyebrow">Заробіток</div><div class="v money">${money(sum.pay.total)}</div></div>
          </div>
        </div>
        <div class="stats">
          <div class="stat"><div class="eyebrow">Сьогодні</div><div class="v">${C.fmtHM(todayMin)}</div></div>
          <div class="stat"><div class="eyebrow">Днів</div><div class="v">${sum.workedDays}</div></div>
          <div class="stat"><div class="eyebrow">Середнє</div><div class="v">${C.fmtHM(sum.avgMin)}</div></div>
        </div>
        <div class="sec"><span class="eyebrow">Дні місяця</span><span class="eyebrow">${C.fmtHM(sum.workMin)}</span></div>
        <div class="card"><div class="bars">${bars}</div><div class="bars-axis"><span>1</span><span>${Math.ceil(dim / 2)}</span><span>${dim}</span></div></div>
      </div><div>
        <div class="sec"><span class="eyebrow">Заробіток</span><span class="eyebrow">${esc(sym())}</span></div>
        ${earningsCard(sum)}
        <div class="sec"><span class="eyebrow">Записи</span><span class="eyebrow">${list.length}</span></div>
        <div class="feed">${list.length ? list.map(feedItem).join('') : `<div class="card empty"><b>Ще немає записів за цей місяць</b>Натисни «Почати», коли починаєш працювати, або додай години вручну.<div class="btns" style="margin-top:14px"><button class="btn pri" data-act="add">${ic('plus')} Додати години</button></div></div>`}</div>
      </div></div>`;
  }
  function greet() {
    const h = new Date().getHours();
    return h < 5 ? 'Доброї ночі!' : h < 12 ? 'Доброго ранку!' : h < 18 ? 'Добрий день!' : 'Добрий вечір!';
  }

  // ---------- Календар ----------
  function viewCalendar() {
    const sum = C.monthSummary(db.entries, db.settings, ui.ym);
    const [y, m] = ui.ym.split('-').map(Number);
    const first = new Date(y, m - 1, 1);
    const offset = (first.getDay() + 6) % 7;
    const dim = new Date(y, m, 0).getDate();
    const normDay = 8 * 60;
    let cells = '';
    for (let i = 0; i < offset; i++) cells += '<div class="day blank"></div>';
    for (let d = 1; d <= dim; d++) {
      const ds = ui.ym + '-' + pad(d), v = sum.days[ds] || 0;
      const cls = ['day', C.isWeekend(ds) ? 'we' : '', v ? (v > normDay ? 'more' : v === normDay ? 'norm' : 'less') : '', ds === today() ? 'today' : '', ds === ui.sel ? 'sel' : ''].join(' ');
      cells += `<button class="${cls}" data-act="sel" data-d="${ds}" aria-label="${d} ${MONTHS_GEN[m - 1]}${v ? ', ' + C.fmtHM(v) + ' год' : ''}"><b>${d}</b><small>${v ? C.fmtHM(v) : ''}</small></button>`;
    }
    const dayEntries = db.entries.filter((e) => e.date === ui.sel).sort((a, b) => a.start.localeCompare(b.start));
    return topBar() + `
      <div class="cols"><div>
        ${monthBar()}
        <div class="card">
          <div class="cal-head">${['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'].map((x) => `<span>${x}</span>`).join('')}</div>
          <div class="cal">${cells}</div>
          <div class="legend"><span><i style="background:rgba(37,99,235,.7)"></i>8 год</span><span><i style="background:rgba(34,197,94,.5)"></i>Більше 8</span><span><i style="background:rgba(255,255,255,.18)"></i>Менше 8</span></div>
        </div>
        <div class="stats">
          <div class="stat"><div class="eyebrow">Разом</div><div class="v">${C.fmtHM(sum.workMin)}</div></div>
          <div class="stat"><div class="eyebrow">Норма</div><div class="v">${C.fmtHM(sum.normMin)}</div></div>
          <div class="stat"><div class="eyebrow">Заробіток</div><div class="v" style="color:#4ade80;font-size:16px">${money(sum.pay.total)}</div></div>
        </div>
      </div><div>
        <div class="sec"><span class="eyebrow">${esc(dayLabel(ui.sel))}</span><span class="eyebrow">${C.fmtHM(dayEntries.reduce((a, e) => a + C.workMinutes(e), 0))}</span></div>
        <div class="feed">${dayEntries.map(feedItem).join('') || `<div class="card empty"><b>${C.isWeekend(ui.sel) ? 'Вихідний' : 'Немає запису'}</b>За цей день годин ще немає.</div>`}</div>
        <div class="btns" style="margin-top:12px"><button class="btn dash" data-act="add" data-d="${ui.sel}">${ic('plus')} Додати години за цей день</button></div>
      </div></div>`;
  }

  // ---------- Налаштування ----------
  function field(key, glyph, cls, title, hint, unit, presets) {
    const v = db.settings[key];
    const val = typeof v === 'number' ? numStr(v) : esc(v);
    const isTime = key === 'nightFrom' || key === 'nightTo';
    const chips = presets ? `<div class="chips ind">${presets.map((p) => `<button class="chip ${C.num(v) === p ? 'on' : ''}" data-act="preset" data-k="${key}" data-v="${p}">${p}%</button>`).join('')}</div>` : '';
    return `<div class="field"><div class="gl ${cls}">${glyph}</div>
      <label for="s-${key}"><b>${title}</b><span>${hint}</span></label>
      <div class="inp"><input id="s-${key}" data-set="${key}" ${isTime ? 'type="time"' : 'inputmode="decimal"'} value="${val}">${unit ? `<em>${unit}</em>` : ''}</div></div>${chips}`;
  }

  function viewSettings() {
    const st = db.settings, s = sym();
    const tiers = (st.weekendTiers || []).map((t, i) => `<div class="inp"><em>${i + 1}-й</em><input id="tier-${i}" data-tier="${i}" inputmode="decimal" value="${numStr(t)}" aria-label="Доплата за вихідний ${i + 1}"><em>${s}</em><button class="x" data-act="tier-del" data-i="${i}" aria-label="Прибрати суму ${i + 1}">${ic('x')}</button></div>`).join('');
    return topBar() + `
      <div class="eyebrow">Оплата і норми</div>
      <h1 class="hello">Налаштування</h1>
      <div class="cols"><div>
        <div class="sec"><span class="eyebrow">Валюта</span></div>
        <div class="seg">${Object.entries(C.CURRENCIES).map(([k, c]) => `<button class="chip ${st.currency === k ? 'on' : ''}" data-act="cur" data-v="${k}">${c.sym} ${c.name}</button>`).join('')}</div>
        <div class="sec"><span class="eyebrow">Робочий час</span></div>
        <div class="card" style="padding:4px 16px">
          ${field('norm', 'Н', 'b', 'Норма на місяць', 'Скільки годин — повна норма', 'год')}
          ${field('rate', esc(s), 'b', 'Ставка за годину', 'Звичайна година', esc(s))}
        </div>
        <div class="sec"><span class="eyebrow">Доплати</span></div>
        <div class="card" style="padding:4px 16px">
          ${field('nightPct', '☾', 'v', 'Нічні години', 'Доплата до ставки', '%', [10, 15, 20, 25, 50])}
          ${field('nightFrom', '→', 'v', 'Ніч з', 'Початок нічних годин', '')}
          ${field('nightTo', '←', 'v', 'Ніч до', 'Кінець нічних годин', '')}
          ${field('overPct', '+', 'g', 'Переробка', 'Доплата до ставки', '%', [10, 15, 20, 25, 50, 100])}
          ${field('overFrom', '≥', 'g', 'Переробка після', 'Годин на місяць', 'год')}
        </div>
      </div><div>
        <div class="sec"><span class="eyebrow">Відрядна оплата</span></div>
        <div class="card" style="padding:4px 16px">
          ${field('lineRate', '≡', 'a', 'Строчки', 'Оплата за 1 строчку', esc(s))}
          ${field('tonRate', 'т', 'a', 'Тонаж', 'Оплата за 1 тонну', esc(s))}
        </div>
        <div class="sec"><span class="eyebrow">Доплата за вихідний</span></div>
        <div class="card">
          <div class="note">Суми, які можна вибрати в записі, коли працюєш у вихідний.</div>
          <div class="tiers">${tiers}</div>
          <div class="btns" style="margin-top:10px"><button class="btn dash" data-act="tier-add">${ic('plus')} Додати суму</button></div>
        </div>
        <div class="sec"><span class="eyebrow">Дані</span></div>
        <div class="card">
          <div class="note" style="margin-bottom:12px">Усе зберігається лише на цьому пристрої. Роби копію, щоб не втратити дані або перенести їх на інший пристрій.</div>
          <div class="btns">
            <button class="btn" data-act="export">${ic('down')} Excel (CSV)</button>
            <button class="btn" data-act="backup">${ic('down')} Зберегти копію</button>
            <button class="btn" data-act="import">${ic('up')} Відновити з копії</button>
            <button class="btn danger" data-act="wipe">${ic('x')} Видалити все</button>
          </div>
        </div>
      </div></div>`;
  }

  // ---------- Форма запису ----------
  function openSheet(entry) {
    ui.sheet = entry;
    renderSheet();
  }
  function renderSheet() {
    const box = document.getElementById('sheet');
    const e = ui.sheet;
    if (!e) { box.innerHTML = ''; return; }
    const isNew = !db.entries.some((x) => x.id === e.id);
    const tiers = db.settings.weekendTiers || [];
    const brkPresets = [0, 15, 30, 45, 60];
    box.innerHTML = `<div class="sheet-bg" data-act="close-bg"><form class="sheet" id="entryForm" role="dialog" aria-modal="true" aria-labelledby="sheetTitle" novalidate>
      <div style="display:flex;align-items:center;gap:12px">
        <h3 id="sheetTitle" style="flex:1">${isNew ? 'Новий запис' : 'Змінити запис'}</h3>
        <button type="button" class="tile-btn" data-act="close" aria-label="Закрити">${ic('x')}</button>
      </div>
      <label class="lbl" for="f-date">Дата</label>
      <div class="inp"><input id="f-date" name="date" type="date" value="${esc(e.date)}" required></div>
      <div class="grid2">
        <div><label class="lbl" for="f-start">Початок</label><div class="inp"><input id="f-start" name="start" type="time" value="${esc(e.start)}" required></div></div>
        <div><label class="lbl" for="f-end">Кінець</label><div class="inp"><input id="f-end" name="end" type="time" value="${esc(e.end)}" required></div></div>
      </div>
      <label class="lbl" for="f-brk">Перерва, хв</label>
      <div class="chips" style="margin-bottom:8px">${brkPresets.map((b) => `<button type="button" class="chip ${C.num(e.brk) === b ? 'on' : ''}" data-act="brk" data-v="${b}">${b ? (b === 60 ? '1 год' : b + ' хв') : 'Без'}</button>`).join('')}</div>
      <div class="inp"><input id="f-brk" name="brk" inputmode="numeric" value="${C.num(e.brk)}"><em>хв</em></div>
      <span class="lbl">Тип роботи</span>
      <div class="chips">${TYPES.map((t) => `<button type="button" class="chip ${e.type === t.id ? 'on' : ''}" data-act="type" data-v="${t.id}">${t.name}</button>`).join('')}</div>
      <div class="grid2">
        <div><label class="lbl" for="f-lines">Строчки</label><div class="inp"><input id="f-lines" name="lines" inputmode="numeric" value="${C.num(e.lines) || ''}" placeholder="0"></div></div>
        <div><label class="lbl" for="f-tons">Тонаж</label><div class="inp"><input id="f-tons" name="tons" inputmode="decimal" value="${C.num(e.tons) ? numStr(e.tons) : ''}" placeholder="0"><em>т</em></div></div>
      </div>
      <span class="lbl">Доплата за вихідний${C.isWeekend(e.date) ? ' · сьогодні вихідний' : ''}</span>
      <div class="chips">${[0, ...tiers].map((t) => `<button type="button" class="chip ${C.num(e.bonus) === C.num(t) ? 'on' : ''}" data-act="bonus" data-v="${t}">${C.num(t) ? numStr(t) + ' ' + esc(sym()) : 'Немає'}</button>`).join('')}</div>
      <label class="lbl" for="f-note">Коментар</label>
      <textarea class="ta" id="f-note" name="note" placeholder="Маршрут, завдання…">${esc(e.note || '')}</textarea>
      <div class="sum"><span class="eyebrow" id="sumHint">Разом</span><b id="sumVal"></b></div>
      <div class="btns">
        ${isNew ? '' : '<button type="button" class="btn danger" data-act="del">Видалити</button>'}
        <button type="submit" class="btn pri">Зберегти</button>
      </div>
    </form></div>`;
    updateSheetSum();
    const f = document.getElementById('entryForm');
    f.addEventListener('input', updateSheetSum);
    f.addEventListener('submit', (ev) => { ev.preventDefault(); saveSheet(); });
  }
  function readSheet() {
    const f = document.getElementById('entryForm');
    const e = ui.sheet;
    return { ...e, date: f.date.value, start: f.start.value, end: f.end.value, brk: Math.max(0, C.num(f.brk.value)), lines: Math.max(0, C.num(f.lines.value)), tons: Math.max(0, C.num(f.tons.value)), note: f.note.value.trim() };
  }
  function updateSheetSum() {
    if (!ui.sheet) return;
    const e = readSheet();
    const w = C.workMinutes(e), n = C.nightMinutes(e, db.settings);
    const st = db.settings, rate = C.num(st.rate);
    const pay = (w / 60) * rate + (n / 60) * rate * C.num(st.nightPct) / 100 + e.lines * C.num(st.lineRate) + e.tons * C.num(st.tonRate) + C.num(e.bonus);
    document.getElementById('sumVal').textContent = C.fmtHM(w) + ' год · ' + money(pay);
    document.getElementById('sumHint').textContent = n ? 'Разом · нічних ' + C.fmtHM(n) : 'Разом';
  }
  function saveSheet() {
    const e = readSheet();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) return toast('Вкажи дату', true);
    if (!Number.isFinite(C.toMin(e.start)) || !Number.isFinite(C.toMin(e.end))) return toast('Вкажи час початку й кінця', true);
    const i = db.entries.findIndex((x) => x.id === e.id);
    if (i >= 0) db.entries[i] = e; else db.entries.push(e);
    save();
    ui.sheet = null;
    ui.ym = ymOf(e.date);
    ui.sel = e.date;
    render();
    toast('Збережено');
  }
  function newEntry(date) {
    const d = date || today();
    return { id: uid(), date: d, start: '09:00', end: '17:00', brk: 0, type: 'office', lines: 0, tons: 0, bonus: 0, note: '' };
  }

  // ---------- Файли ----------
  function download(name, text, type) {
    const blob = new Blob([text], { type });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function exportCsv() {
    const sum = C.monthSummary(db.entries, db.settings, ui.ym);
    const q = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
    const head = ['Дата', 'Початок', 'Кінець', 'Перерва, хв', 'Години', 'Нічні', 'Тип', 'Строчки', 'Тонаж', 'Доплата за вихідний', 'Коментар'];
    const rows = sum.entries.slice().sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)).map((e) => [
      e.date, e.start, e.end, C.num(e.brk), C.fmtHM(C.workMinutes(e)), C.fmtHM(C.nightMinutes(e, db.settings)), typeName(e.type), C.num(e.lines), numStr(C.num(e.tons)), numStr(C.num(e.bonus)), e.note || ''
    ]);
    const p = sum.pay;
    rows.push([], ['Разом годин', C.fmtHM(sum.workMin)], ['Заробіток', numStr(p.total) + ' ' + sym()],
      ['Години', numStr(p.base)], ['Нічні', numStr(p.night)], ['Переробка', numStr(p.over)], ['Строчки', numStr(p.lines)], ['Тонаж', numStr(p.tons)], ['Вихідні', numStr(p.weekend)]);
    const csv = '﻿' + [head, ...rows].map((r) => r.map(q).join(';')).join('\r\n');
    download(`NGL-Salary-${ui.ym}.csv`, csv, 'text/csv;charset=utf-8');
  }

  // ---------- Таймер зміни ----------
  function startShift() {
    db.running = { startedAt: Date.now() };
    save();
    render();
  }
  function stopShift() {
    const r = db.running;
    if (!r) return;
    const s = new Date(r.startedAt), e = new Date();
    db.running = null;
    save();
    const entry = newEntry(dstr(s));
    entry.start = hm(s);
    entry.end = hm(e);
    if (entry.end === entry.start) entry.end = hm(new Date(e.getTime() + 60000));
    render();
    openSheet(entry);
  }
  setInterval(() => {
    const t = document.getElementById('timer');
    if (t && db.running) t.textContent = elapsed(db.running.startedAt);
  }, 1000);

  // ---------- Події ----------
  document.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    if (act === 'close-bg' && ev.target !== el) return; // клік усередині шторки
    switch (act) {
      case 'menu': document.body.classList.add('drawer'); break;
      case 'drawer-close': document.body.classList.remove('drawer'); break;
      case 'view': document.body.classList.remove('drawer'); ui.view = el.dataset.v; render(); window.scrollTo(0, 0); break;
      case 'month': ui.ym = shiftYm(ui.ym, +el.dataset.k); if (ymOf(ui.sel) !== ui.ym) ui.sel = ui.ym + '-01'; render(); break;
      case 'sel': ui.sel = el.dataset.d; render(); break;
      case 'add': document.body.classList.remove('drawer'); openSheet(newEntry(el.dataset.d || (ui.view === 'calendar' ? ui.sel : today()))); break;
      case 'edit': { const e = db.entries.find((x) => x.id === el.dataset.id); if (e) openSheet({ ...e }); break; }
      case 'close': case 'close-bg': ui.sheet = null; renderSheet(); break;
      case 'brk': document.getElementById('f-brk').value = el.dataset.v; ui.sheet = readSheet(); renderSheet(); break;
      case 'type': ui.sheet = { ...readSheet(), type: el.dataset.v }; renderSheet(); break;
      case 'bonus': ui.sheet = { ...readSheet(), bonus: C.num(el.dataset.v) }; renderSheet(); break;
      case 'del':
        if (confirm('Видалити цей запис?')) { db.entries = db.entries.filter((x) => x.id !== ui.sheet.id); save(); ui.sheet = null; render(); toast('Видалено'); }
        break;
      case 'start': startShift(); break;
      case 'stop': stopShift(); break;
      case 'cur': db.settings.currency = el.dataset.v; save(); render(); break;
      case 'preset': db.settings[el.dataset.k] = C.num(el.dataset.v); save(); render(); break;
      case 'tier-add': db.settings.weekendTiers = [...(db.settings.weekendTiers || []), 0]; save(); render(); break;
      case 'tier-del': db.settings.weekendTiers = db.settings.weekendTiers.filter((_, i) => i !== +el.dataset.i); save(); render(); break;
      case 'export': exportCsv(); break;
      case 'backup': download(`NGL-Salary-копія-${today()}.json`, JSON.stringify({ app: 'NGL-Salary', v: 1, ...db }, null, 2), 'application/json'); break;
      case 'import': document.getElementById('importFile').click(); break;
      case 'wipe':
        if (confirm('Видалити всі записи й налаштування з цього пристрою? Це не можна скасувати.')) { db = { settings: { ...C.DEFAULT_SETTINGS }, entries: [], running: null }; save(); render(); toast('Усе видалено'); }
        break;
    }
  });

  document.addEventListener('change', (ev) => {
    const t = ev.target;
    if (t.dataset.set) {
      const k = t.dataset.set;
      db.settings[k] = (k === 'nightFrom' || k === 'nightTo') ? t.value : Math.max(0, C.num(t.value));
      save(); render();
    } else if (t.dataset.tier) {
      db.settings.weekendTiers[+t.dataset.tier] = Math.max(0, C.num(t.value));
      save(); render();
    }
  });

  document.getElementById('importFile').addEventListener('change', async (ev) => {
    const file = ev.target.files[0];
    ev.target.value = '';
    if (!file) return;
    try {
      const d = JSON.parse(await file.text());
      if (!d || !Array.isArray(d.entries)) throw new Error('це не копія NGL-Salary');
      const entries = d.entries.filter((e) => e && typeof e.date === 'string' && typeof e.start === 'string' && typeof e.end === 'string')
        .map((e) => ({ ...newEntry(e.date), ...e, id: String(e.id || uid()) }));
      if (!confirm(`Замінити поточні дані копією? Записів у копії: ${entries.length}.`)) return;
      db = { settings: { ...C.DEFAULT_SETTINGS, ...(d.settings || {}) }, entries, running: null };
      save(); render(); toast('Дані відновлено');
    } catch (e) { toast('Не вдалося відкрити файл: ' + e.message, true); }
  });

  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { document.body.classList.remove('drawer'); if (ui.sheet) { ui.sheet = null; renderSheet(); } } });

  // ---------- Рендер ----------
  function render() {
    renderNav();
    const main = document.getElementById('main');
    main.innerHTML = ui.view === 'calendar' ? viewCalendar() : ui.view === 'settings' ? viewSettings() : viewHome();
    renderSheet();
  }
  render();

  // Офлайн-робота (коли апка відкрита через http/https, а не як файл).
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
