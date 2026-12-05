// NGL-Salary — інтерфейс. Дані лежать на пристрої (localStorage) і, якщо підключено Firebase,
// синхронізуються з профілем користувача в хмарі. Без інтернету все працює з локальною копією.
(() => {
  'use strict';
  const C = window.NGLCalc;
  const KEY = 'ngl-salary:v1';

  // ---------- Сховище ----------
  const cloud = window.NGLCloud || { enabled: false };
  let me = null;            // профіль, що увійшов: { uid, name, email, photo }
  let authState = cloud.enabled ? 'wait' : 'local'; // wait | out | in | local
  const keyFor = () => (me ? KEY + ':' + me.uid : KEY);
  let role = 'worker';      // admin | manager | worker
  let membership = null;    // { projectName, managerName } — якщо працівник у проєкті
  const ROLES = { admin: 'Адмін', manager: 'Керівник', worker: 'Працівник' };
  const isStaff = () => role === 'admin' || role === 'manager';
  // Дані команди (для керівника й адміна)
  const team = { seq: 0, loading: false, loaded: false, err: '', projects: [], members: [], people: [], roles: {}, users: {}, open: null };
  let readOnly = false;     // показуємо чужі години — без редагування

  function normalize(d) {
    if (d && typeof d === 'object') {
      return { settings: { ...C.DEFAULT_SETTINGS, ...(d.settings || {}) }, entries: Array.isArray(d.entries) ? d.entries : [], running: d.running || null, updatedAt: +d.updatedAt || 0 };
    }
    return { settings: { ...C.DEFAULT_SETTINGS }, entries: [], running: null, updatedAt: 0 };
  }
  function load(key) {
    try { return normalize(JSON.parse(localStorage.getItem(key) || 'null')); } catch (e) { return normalize(null); }
  }
  let db = load(keyFor());
  const store = () => {
    try { localStorage.setItem(keyFor(), JSON.stringify(db)); } catch (e) { toast('Не вдалося зберегти: ' + e.message, true); }
  };
  const save = () => {
    db.updatedAt = Date.now();
    store();
    if (me && cloud.enabled) cloud.push(me.uid, db);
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
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    team: '<rect x="3" y="7" width="18" height="13" rx="3"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6.5 6.5 0 0 1 3.5 6"/>',
    back: '<path d="M15 18l-6-6 6-6"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'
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
  const NAV_ALL = [
    { id: 'home', name: 'Години', icon: 'clock' },
    { id: 'calendar', name: 'Календар', icon: 'cal' },
    { id: 'team', name: 'Проєкти', icon: 'team', staff: true },
    { id: 'users', name: 'Користувачі', icon: 'users', admin: true },
    { id: 'settings', name: 'Налаштування', icon: 'gear' }
  ];
  const navItems = () => NAV_ALL.filter((n) => (!n.staff || isStaff()) && (!n.admin || role === 'admin'));

  function renderNav() {
    document.getElementById('side').innerHTML = `
      <div class="brand"><div class="logo">${ic('logo')}</div><span><span style="color:#22c55e">N</span><span style="color:#86efac">G</span><span style="color:#22c55e">L</span><b style="color:#93c5fd">-Salary</b></span></div>
      <nav>${navItems().map((n) => `<button class="nav ${ui.view === n.id || (ui.view === 'worker' && n.id === 'team') ? 'on' : ''}" data-act="view" data-v="${n.id}"><span>${ic(n.icon)}</span>${n.name}</button>`).join('')}</nav>
      <button class="btn pri add" data-act="add">${ic('plus')} Додати години</button>
      <button class="btn" data-act="export">${ic('down')} Excel за місяць</button>
      ${me ? `<button class="who" data-act="view" data-v="settings" aria-label="Профіль">${avatar()}<span><b>${esc(me.name || 'Без імені')}</b><small>${ROLES[role]} · ${esc(me.email)}</small></span></button>` : ''}
      <div class="foot">${me ? 'Дані синхронізуються з вашим профілем. Без інтернету теж працює.' : 'Дані зберігаються лише на цьому пристрої.'}</div>`;
    if (!document.getElementById('scrim')) { const sc = document.createElement('div'); sc.id = 'scrim'; sc.className = 'scrim'; sc.dataset.act = 'drawer-close'; document.body.appendChild(sc); }
  }

  function avatar(big) {
    const letter = esc(((me && (me.name || me.email)) || '?').trim().charAt(0).toUpperCase());
    return me && me.photo ? `<img class="ava${big ? ' big' : ''}" src="${esc(me.photo)}" alt="" referrerpolicy="no-referrer">` : `<span class="ava${big ? ' big' : ''}">${letter}</span>`;
  }

  // ---------- Вхід ----------
  const auth = { mode: 'login', busy: false, err: '', info: '' };
  function viewAuth() {
    const reg = auth.mode === 'register';
    return `<div class="auth-wrap"><div class="card auth">
      <div class="auth-logo"><div class="logo">${ic('logo')}</div><span><span style="color:#22c55e">N</span><span style="color:#86efac">G</span><span style="color:#22c55e">L</span><b style="color:#93c5fd">-Salary</b></span></div>
      <h1 class="hello" style="margin:18px 0 4px">${reg ? 'Новий профіль' : 'Вхід у профіль'}</h1>
      <p class="note" style="margin:0 0 18px">Свої години, ставки й заробіток — на телефоні та ПК.</p>
      <button class="btn google" data-act="g-login" ${auth.busy ? 'disabled' : ''}><svg viewBox="0 0 48 48" width="22" height="22" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg> Увійти через Google</button>
      <div class="or"><span>або e-mail</span></div>
      <form id="authForm" class="auth-form" novalidate>
        ${reg ? `<label class="lbl">Імʼя<input class="tx" id="a-name" autocomplete="name" placeholder="Як тебе звати"></label>` : ''}
        <label class="lbl">E-mail<input class="tx" id="a-email" type="email" autocomplete="email" inputmode="email" placeholder="name@example.com" required></label>
        <label class="lbl">Пароль<input class="tx" id="a-pass" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}" placeholder="${reg ? 'Щонайменше 6 символів' : 'Пароль'}" required></label>
        ${auth.err ? `<div class="auth-err" role="alert">${esc(auth.err)}</div>` : ''}
        ${auth.info ? `<div class="auth-info" role="status">${esc(auth.info)}</div>` : ''}
        <button class="btn pri" type="submit" ${auth.busy ? 'disabled' : ''}>${auth.busy ? 'Зачекай…' : reg ? 'Створити профіль' : 'Увійти'}</button>
      </form>
      <div class="auth-links">
        ${reg ? `<button class="link" data-act="a-mode" data-v="login">Уже є профіль? Увійти</button>` : `<button class="link" data-act="a-mode" data-v="register">Створити профіль</button><button class="link" data-act="a-reset">Забули пароль?</button>`}
      </div>
    </div></div>`;
  }
  async function authRun(fn) {
    auth.busy = true; auth.err = ''; auth.info = ''; render();
    try { await fn(); } catch (e) { auth.err = cloud.errorText(e); }
    auth.busy = false; if (authState !== 'in') render();
  }
  function keepAuthFields(fn) {
    const v = (id) => (document.getElementById(id) || {}).value || '';
    const s = { name: v('a-name'), email: v('a-email') };
    fn();
    if (document.getElementById('a-name')) document.getElementById('a-name').value = s.name;
    if (document.getElementById('a-email')) document.getElementById('a-email').value = s.email;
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
    return `<${readOnly ? 'div' : 'button'} class="item" ${readOnly ? '' : `data-act="edit" data-id="${esc(e.id)}"`}>
      <div class="ico ${isToday ? 'live' : ''}">${ic('check')}</div>
      <div class="tx"><b>${esc(dayLabel(e.date))}</b><span>${esc(typeName(e.type))} · ${esc(e.start)}–${esc(e.end)}${C.num(e.brk) ? ' · перерва ' + C.num(e.brk) + ' хв' : ''}</span></div>
      <div class="rt">${C.num(e.bonus) ? '<span class="pill ok">вихідний</span>' : (C.nightMinutes(e, db.settings) ? '<span class="pill">нічні</span>' : '')}<b>${C.fmtHM(w)}</b></div>
    </${readOnly ? 'div' : 'button'}>`;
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
        ${me ? `<div class="sec"><span class="eyebrow">Профіль</span></div>
        <div class="card prof">
          <div class="prof-head">${avatar(true)}<div><b>${esc(me.name || 'Без імені')}</b><small>${esc(me.email)}</small></div><span class="pill role-${role}">${ROLES[role]}</span></div>
          ${membership ? `<div class="note">Проєкт: <b style="color:var(--text)">${esc(membership.projectName)}</b> · керівник ${esc(membership.managerName || '—')}</div>` : (role === 'worker' ? '<div class="note">Ти ще не в проєкті. Керівник може додати тебе за e-mail.</div>' : '')}
          <label class="lbl">Імʼя<input class="tx" id="p-name" data-prof="name" value="${esc(me.name)}" placeholder="Як тебе звати" autocomplete="name"></label>
          <button class="btn" data-act="logout">${ic('x')} Вийти з профілю</button>
        </div>` : ''}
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
          <div class="note" style="margin-bottom:12px">${me ? 'Усе зберігається у вашому профілі й на цьому пристрої. Копія у файл — на всяк випадок.' : 'Усе зберігається лише на цьому пристрої. Роби копію, щоб не втратити дані або перенести їх на інший пристрій.'}</div>
          <div class="btns">
            <button class="btn" data-act="export">${ic('down')} Excel (CSV)</button>
            <button class="btn" data-act="backup">${ic('down')} Зберегти копію</button>
            <button class="btn" data-act="import">${ic('up')} Відновити з копії</button>
            <button class="btn danger" data-act="wipe">${ic('x')} Видалити все</button>
          </div>
        </div>
      </div></div>`;
  }

  // ---------- Команда: проєкти, працівники, користувачі ----------
  const personName = (uid) => {
    const p = team.people.find((x) => x.id === uid) || {}, m = team.members.find((x) => x.id === uid) || {};
    return p.name || m.name || p.email || m.email || 'Без імені';
  };
  const personEmail = (uid) => { const p = team.people.find((x) => x.id === uid) || team.members.find((x) => x.id === uid); return (p && p.email) || ''; };
  // Тимчасово показати дані іншої людини тими самими картками (її валюта й ставки)
  function asUser(data, fn) {
    const saved = db, savedRo = readOnly;
    db = normalize(data); readOnly = true;
    try { return fn(); } finally { db = saved; readOnly = savedRo; }
  }

  async function loadTeam(force) {
    if (!me || !isStaff() || (team.loading && !force)) return;
    team.loading = true; team.err = '';
    const seq = ++team.seq; // застосовуємо лише найновіше завантаження
    try {
      const mine = role === 'admin' ? null : me.uid;
      const [projects, members, people, rs] = await Promise.all([cloud.listProjects(mine), cloud.listMembers(mine), cloud.listPeople(), role === 'admin' ? cloud.listRoles() : []]);
      const users = await Promise.all(members.map((m) => cloud.readUser(m.id).catch(() => null)));
      if (seq !== team.seq) return;
      team.projects = projects.sort((x, y) => String(x.name).localeCompare(String(y.name), 'uk'));
      team.members = members; team.people = people;
      if (role === 'admin') team.roles = Object.fromEntries(rs.map((r) => [r.id, r.role]));
      team.users = Object.fromEntries(members.map((m, i) => [m.id, users[i]]));
      team.loaded = true;
    } catch (e) { if (seq !== team.seq) return; team.err = cloud.errorText(e); }
    team.loading = false;
    if (ui.view === 'team' || ui.view === 'users' || ui.view === 'worker') render();
  }

  function teamState() {
    if (team.err) return `<div class="card empty"><b>Не вдалося завантажити</b>${esc(team.err)}<div class="btns" style="margin-top:14px"><button class="btn" data-act="t-reload">Спробувати ще</button></div></div>`;
    if (!team.loaded) return `<div class="card empty"><div class="spin" style="margin:0 auto"></div></div>`;
    return '';
  }

  function memberRow(m) {
    const d = team.users[m.id];
    let right = '<span class="sub">ще без записів</span>';
    if (d) {
      const s = asUser(d, () => C.monthSummary(db.entries, db.settings, ui.ym));
      right = `<b>${C.fmtHM(s.workMin)}</b><span class="money">${C.fmtMoney(s.pay.total, normalize(d).settings.currency)}</span>`;
    }
    return `<div class="mrow">
      <span class="ava">${esc(personName(m.id).charAt(0).toUpperCase())}</span>
      <button class="mtx" data-act="w-open" data-uid="${esc(m.id)}"><b>${esc(personName(m.id))}</b><small>${esc(personEmail(m.id))}</small></button>
      <div class="mval">${right}</div>
      <button class="tile-btn sm" data-act="w-open" data-uid="${esc(m.id)}" aria-label="Відкрити години">${ic('eye')}</button>
      <button class="tile-btn sm danger" data-act="m-del" data-uid="${esc(m.id)}" aria-label="Прибрати з проєкту">${ic('x')}</button>
    </div>`;
  }

  function viewTeam() {
    const st = teamState();
    const body = st || (team.projects.length ? team.projects.map((p) => {
      const ms = team.members.filter((m) => m.projectId === p.id);
      let tot = 0, cur = null;
      ms.forEach((m) => { const d = team.users[m.id]; if (d) { const n = normalize(d); const s = C.monthSummary(n.entries, n.settings, ui.ym); tot += s.workMin; cur = cur || n.settings.currency; } });
      return `<div class="card proj">
        <div class="proj-head">
          <div class="logo sm">${ic('team')}</div>
          <div class="proj-tx"><b>${esc(p.name)}</b><small>${role === 'admin' ? 'Керівник: ' + esc(p.ownerName || personName(p.ownerUid)) + ' · ' : ''}${ms.length} ${ms.length === 1 ? 'працівник' : 'працівників'} · ${C.fmtHM(tot)}</small></div>
          <button class="tile-btn sm" data-act="p-rename" data-pid="${esc(p.id)}" aria-label="Перейменувати">${ic('edit')}</button>
          <button class="tile-btn sm danger" data-act="p-del" data-pid="${esc(p.id)}" aria-label="Видалити проєкт">${ic('x')}</button>
        </div>
        <div class="mlist">${ms.length ? ms.map(memberRow).join('') : '<div class="note" style="padding:6px 2px">Ще немає працівників. Додай за e-mail — людина має один раз увійти в NGL-Salary.</div>'}</div>
        <form class="addrow" data-form="m-add" data-pid="${esc(p.id)}">
          <input class="tx" type="email" name="email" inputmode="email" autocomplete="off" placeholder="e-mail працівника" aria-label="E-mail працівника для проєкту ${esc(p.name)}">
          <button class="btn pri" type="submit">${ic('plus')} Додати</button>
        </form>
      </div>`;
    }).join('') : `<div class="card empty"><b>Ще немає проєктів</b>Створи перший проєкт і додай до нього працівників.</div>`);
    return topBar() + `
      <div class="eyebrow">${role === 'admin' ? 'Усі проєкти' : 'Мої проєкти'}</div>
      <h1 class="hello">Проєкти</h1>
      ${monthBar()}
      <form class="addrow card" data-form="p-add" style="margin-top:14px">
        <input class="tx" name="name" maxlength="60" placeholder="Назва нового проєкту" aria-label="Назва нового проєкту">
        <button class="btn pri" type="submit">${ic('plus')} Створити</button>
      </form>
      <div class="sec"><span class="eyebrow">${team.loaded ? team.projects.length + ' ' + (team.projects.length === 1 ? 'проєкт' : 'проєктів') : ''}</span><button class="link" data-act="t-reload">Оновити</button></div>
      <div class="projs">${body}</div>`;
  }

  function viewWorker() {
    const uidW = ui.worker, d = team.users[uidW];
    const head = `<div class="top"><button class="tile-btn" data-act="view" data-v="team" aria-label="Назад до проєктів">${ic('back')}</button><div class="brand"><span>${esc(personName(uidW))}</span></div></div>`;
    if (!d) return head + `<div class="card empty"><b>Ще немає записів</b>${esc(personName(uidW))} ще не вносив(ла) години.</div>`;
    return asUser(d, () => {
      const sum = C.monthSummary(db.entries, db.settings, ui.ym);
      const list = sum.entries.slice().sort((a, b) => (b.date + b.start).localeCompare(a.date + a.start));
      const mem = team.members.find((m) => m.id === uidW);
      return head + `
        <div class="eyebrow">${esc(personEmail(uidW))}${mem ? ' · ' + esc(mem.projectName) : ''}</div>
        <h1 class="hello">Години працівника</h1>
        <div class="cols"><div>
          ${monthBar()}
          <div class="stats" style="margin-top:14px">
            <div class="stat"><div class="eyebrow">Години</div><div class="v">${C.fmtHM(sum.workMin)}</div></div>
            <div class="stat"><div class="eyebrow">Днів</div><div class="v">${sum.workedDays}</div></div>
            <div class="stat"><div class="eyebrow">Нічні</div><div class="v">${C.fmtHM(sum.nightMin)}</div></div>
          </div>
          <div class="sec"><span class="eyebrow">Заробіток</span><span class="eyebrow">${esc(sym())}</span></div>
          ${earningsCard(sum)}
          <div class="btns" style="margin-top:12px"><button class="btn" data-act="w-export">${ic('down')} Excel за місяць</button></div>
        </div><div>
          <div class="sec"><span class="eyebrow">Записи</span><span class="eyebrow">${list.length}</span></div>
          <div class="feed">${list.length ? list.map(feedItem).join('') : '<div class="card empty"><b>За цей місяць записів немає</b></div>'}</div>
        </div></div>`;
    });
  }

  function viewUsers() {
    const st = teamState();
    const people = team.people.slice().sort((x, y) => String(x.name || x.email).localeCompare(String(y.name || y.email), 'uk'));
    const rows = people.map((p) => {
      const r = team.roles[p.id] || 'worker';
      const m = team.members.find((x) => x.id === p.id);
      return `<div class="urow">
        <span class="ava">${esc((p.name || p.email || '?').charAt(0).toUpperCase())}</span>
        <div class="mtx"><b>${esc(p.name || 'Без імені')}${p.id === me.uid ? ' (ти)' : ''}</b><small>${esc(p.email)}${m ? ' · ' + esc(m.projectName) : ''}</small></div>
        <select class="tx sel" data-role-uid="${esc(p.id)}" aria-label="Роль: ${esc(p.name || p.email)}" ${p.id === me.uid ? 'disabled' : ''}>
          ${Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${r === k ? 'selected' : ''}>${v}</option>`).join('')}
        </select>
      </div>`;
    }).join('');
    return topBar() + `
      <div class="eyebrow">Адміністрування</div>
      <h1 class="hello">Користувачі</h1>
      <div class="note" style="margin:-4px 0 14px">Тут зʼявляється кожен, хто хоч раз увійшов у NGL-Salary. Вибери роль: <b>Працівник</b> веде свої години, <b>Керівник</b> створює проєкти й додає працівників, <b>Адмін</b> бачить усе й призначає ролі.</div>
      <div class="sec"><span class="eyebrow">${team.loaded ? people.length + ' осіб' : ''}</span><button class="link" data-act="t-reload">Оновити</button></div>
      ${st || `<div class="card ulist">${rows || '<div class="note">Поки нікого немає.</div>'}</div>`}`;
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
  function exportCsv(who) {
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
    download(`NGL-Salary-${who ? who.replace(/[\\/:*?"<>|]+/g, '_') + '-' : ''}${ui.ym}.csv`, csv, 'text/csv;charset=utf-8');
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
      case 'view': document.body.classList.remove('drawer'); ui.view = el.dataset.v; render(); window.scrollTo(0, 0); if ((ui.view === 'team' || ui.view === 'users') && !team.loaded) loadTeam(); break;
      case 'month': ui.ym = shiftYm(ui.ym, +el.dataset.k); if (ymOf(ui.sel) !== ui.ym) ui.sel = ui.ym + '-01'; render(); if (ui.view === 'team' || ui.view === 'worker') loadTeam(true); break;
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
      case 'w-export': { const d = team.users[ui.worker]; if (d) asUser(d, () => exportCsv(personName(ui.worker))); break; }
      case 'g-login': authRun(() => cloud.google()); break;
      case 't-reload': team.loaded = false; render(); loadTeam(true); break;
      case 'w-open': ui.worker = el.dataset.uid; ui.view = 'worker'; render(); window.scrollTo(0, 0); break;
      case 'm-del':
        if (confirm(`Прибрати ${personName(el.dataset.uid)} з проєкту? Записи людини залишаться в її профілі.`)) {
          cloud.removeMember(el.dataset.uid).then(() => { toast('Прибрано з проєкту'); loadTeam(true); }).catch((e) => toast(cloud.errorText(e), true));
        }
        break;
      case 'p-rename': {
        const p = team.projects.find((x) => x.id === el.dataset.pid);
        const name = p && prompt('Нова назва проєкту', p.name);
        if (name && name.trim()) cloud.renameProject(p.id, name).then(() => loadTeam(true)).catch((e) => toast(cloud.errorText(e), true));
        break;
      }
      case 'p-del': {
        const p = team.projects.find((x) => x.id === el.dataset.pid);
        const ms = team.members.filter((m) => m.projectId === el.dataset.pid);
        if (p && confirm(`Видалити проєкт «${p.name}»?${ms.length ? ' Працівників (' + ms.length + ') буде прибрано з нього, їхні години залишаться.' : ''}`)) {
          Promise.all(ms.map((m) => cloud.removeMember(m.id))).then(() => cloud.deleteProject(p.id)).then(() => { toast('Проєкт видалено'); loadTeam(true); }).catch((e) => toast(cloud.errorText(e), true));
        }
        break;
      }
      case 'a-mode': auth.mode = el.dataset.v; auth.err = ''; auth.info = ''; keepAuthFields(render); break;
      case 'a-reset': {
        const email = (document.getElementById('a-email') || {}).value || '';
        if (!email.trim()) { auth.err = 'Введи e-mail, і ми надішлемо посилання для нового пароля.'; keepAuthFields(render); break; }
        authRun(async () => { await cloud.reset(email); auth.info = 'Лист для зміни пароля надіслано на ' + email.trim() + '.'; });
        break;
      }
      case 'logout':
        if (confirm('Вийти з профілю на цьому пристрої?')) {
          try { localStorage.removeItem(keyFor()); } catch (e) { /* */ }
          cloud.logout().finally(() => location.reload());
        }
        break;
      case 'backup': download(`NGL-Salary-копія-${today()}.json`, JSON.stringify({ app: 'NGL-Salary', v: 1, ...db }, null, 2), 'application/json'); break;
      case 'import': document.getElementById('importFile').click(); break;
      case 'wipe':
        if (confirm(me ? 'Видалити всі записи й налаштування з профілю (на всіх пристроях)? Це не можна скасувати.' : 'Видалити всі записи й налаштування з цього пристрою? Це не можна скасувати.')) { db = normalize(null); save(); render(); toast('Усе видалено'); }
        break;
    }
  });

  document.addEventListener('submit', (ev) => {
    const f = ev.target;
    if (f.dataset.form === 'p-add') {
      ev.preventDefault();
      const name = f.elements.name.value.trim();
      if (!name) return toast('Впиши назву проєкту', true);
      cloud.createProject(name, me).then(() => { toast('Проєкт створено'); loadTeam(true); }).catch((e) => toast(cloud.errorText(e), true));
      f.reset();
      return;
    }
    if (f.dataset.form === 'm-add') {
      ev.preventDefault();
      const email = f.elements.email.value.trim();
      const p = team.projects.find((x) => x.id === f.dataset.pid);
      if (!email || !p) return toast('Впиши e-mail працівника', true);
      (async () => {
        const person = await cloud.findPerson(email);
        if (!person) return toast('Такої людини ще немає. Нехай один раз увійде в NGL-Salary з цим e-mail.', true);
        const cur = team.members.find((m) => m.id === person.id);
        if (cur && cur.projectId === p.id) return toast('Ця людина вже в проєкті', true);
        if (cur && !confirm(`${person.name || person.email} зараз у проєкті «${cur.projectName}». Перевести в «${p.name}»?`)) return;
        await cloud.addMember(person.id, p, person);
        toast('Працівника додано'); f.reset(); loadTeam(true);
      })().catch((e) => toast(e && e.code === 'permission-denied' ? 'Ця людина вже в проєкті іншого керівника. Перевести може адмін.' : cloud.errorText(e), true));
      return;
    }
    if (f.id !== 'authForm') return;
    ev.preventDefault();
    const v = (id) => (document.getElementById(id) || {}).value || '';
    const name = v('a-name'), email = v('a-email'), pass = v('a-pass');
    authRun(async () => {
      if (auth.mode !== 'register') return cloud.login(email, pass);
      await cloud.register(name, email, pass);
      // імʼя зʼявляється в акаунті вже після входу — оновлюємо профіль і картку для пошуку
      if (me && name.trim()) { me.name = name.trim(); cloud.savePerson(me); render(); }
    });
  });

  document.addEventListener('change', (ev) => {
    const t = ev.target;
    if (t.dataset.roleUid) {
      const id = t.dataset.roleUid, r = t.value;
      cloud.setRole(id, r).then(() => { team.roles[id] = r; toast(`${personName(id)}: ${ROLES[r]}`); }).catch((e) => { toast(cloud.errorText(e), true); render(); });
      return;
    }
    if (t.dataset.prof === 'name' && me) {
      me.name = t.value.trim();
      cloud.savePerson(me);
      cloud.rename(me.name).then(() => toast('Імʼя збережено')).catch((e) => toast(cloud.errorText(e), true));
      renderNav();
      return;
    }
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
      db = normalize({ settings: d.settings, entries });
      save(); render(); toast('Дані відновлено');
    } catch (e) { toast('Не вдалося відкрити файл: ' + e.message, true); }
  });

  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { document.body.classList.remove('drawer'); if (ui.sheet) { ui.sheet = null; renderSheet(); } } });

  // ---------- Рендер ----------
  function render() {
    document.body.classList.toggle('signed-out', authState === 'out' || authState === 'wait');
    const main = document.getElementById('main');
    if (authState === 'wait') { document.getElementById('side').innerHTML = ''; main.innerHTML = '<div class="auth-wrap"><div class="spin" aria-label="Завантаження"></div></div>'; return; }
    if (authState === 'out') { document.getElementById('side').innerHTML = ''; ui.sheet = null; renderSheet(); main.innerHTML = viewAuth(); return; }
    renderNav();
    if ((ui.view === 'team' || ui.view === 'worker') && !isStaff()) ui.view = 'home';
    if (ui.view === 'users' && role !== 'admin') ui.view = 'home';
    const V = { calendar: viewCalendar, settings: viewSettings, team: viewTeam, worker: viewWorker, users: viewUsers };
    main.innerHTML = (V[ui.view] || viewHome)();
    renderSheet();
  }
  render();

  // ---------- Профіль і хмара ----------
  if (cloud.enabled) {
    cloud.onUser((u, err) => {
      if (err) { auth.err = err; if (authState === 'out') render(); return; }
      if (!u) { me = null; authState = 'out'; render(); return; }
      const first = !me || me.uid !== u.uid;
      me = u; authState = 'in';
      if (first) {
        cloud.savePerson(me);
        cloud.watchRole(me.uid, (r) => { const ch = r !== role; role = r; if (ch) { team.loaded = false; render(); } });
        cloud.watchMembership(me.uid, (m) => { membership = m; if (ui.view === 'settings') render(); });
        db = load(keyFor());
        ui.view = 'home';
        cloud.watch(me.uid, (remote) => {
          if (!remote) {
            // Новий профіль: якщо на пристрої вже були записи без профілю — переносимо їх.
            const old = load(KEY);
            if (!db.entries.length && old.entries.length && !localStorage.getItem(KEY + ':moved')) {
              db = old; localStorage.setItem(KEY + ':moved', me.uid);
              toast('Записи з цього пристрою перенесено у профіль');
            }
            save(); render();
            return;
          }
          const r = normalize(remote);
          if (r.updatedAt > db.updatedAt) {
            db = r; store();
            const keepSheet = ui.sheet;
            render();
            if (keepSheet) { ui.sheet = keepSheet; renderSheet(); }
          } else if (r.updatedAt < db.updatedAt) {
            cloud.push(me.uid, db, true); // на пристрої новіше (зміни без інтернету) — відправляємо
          }
        });
      }
      render();
    });
  }

  // Офлайн-робота (коли апка відкрита через http/https, а не як файл).
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
