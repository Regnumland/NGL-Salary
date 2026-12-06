// NGL-Salary — інтерфейс. Дані лежать на пристрої (localStorage) і, якщо підключено Firebase,
// синхронізуються з профілем користувача в хмарі. Без інтернету все працює з локальною копією.
(() => {
  'use strict';
  const C = window.NGLCalc;
  const I18N = window.NGLi18n;
  const T = I18N.t;
  const VERSION = '0.0.2'; // такий самий номер — у sw.js
  const KEY = 'ngl-salary:v1';

  // ---------- Сховище ----------
  const cloud = window.NGLCloud || { enabled: false };
  let me = null;            // профіль, що увійшов: { uid, name, email, photo }
  const upd = { state: '', done: 0, total: 0, version: '' }; // state: checking | latest | loading | ready
  let swReg = null;
  let installEvt = null;    // подія браузера «можна встановити» (ПК, Android)
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isInstalled = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  let myPhoto = '';         // завантажений аватар (переважає фото з Google)
  let authState = cloud.enabled ? 'wait' : 'local'; // wait | out | in | local
  const keyFor = () => (me ? KEY + ':' + me.uid : KEY);
  let role = null;          // admin | manager | worker | pending (чекає підтвердження) | blocked; null — ще не відомо
  const isApproved = () => role === 'admin' || role === 'manager' || role === 'worker';
  let requests = [];        // для адміна: люди, які чекають підтвердження доступу
  let reqUnsub = null, dataStarted = false, welcomed = false;
  let membership = null;    // { projectName, managerName } — якщо працівник у проєкті
  const ROLES = { admin: T('Адмін'), manager: T('Керівник'), worker: T('Працівник'), pending: T('Очікує'), blocked: T('Заблоковано') };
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
    try { localStorage.setItem(keyFor(), JSON.stringify(db)); } catch (e) { toast(T('Не вдалося зберегти: ') + e.message, true); }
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
  const MONTHS = [T('Січень'), T('Лютий'), T('Березень'), T('Квітень'), T('Травень'), T('Червень'), T('Липень'), T('Серпень'), T('Вересень'), T('Жовтень'), T('Листопад'), T('Грудень')];
  const MONTHS_GEN = [T('січня'), T('лютого'), T('березня'), T('квітня'), T('травня'), T('червня'), T('липня'), T('серпня'), T('вересня'), T('жовтня'), T('листопада'), T('грудня')];
  const WD = [T('Неділя'), T('Понеділок'), T('Вівторок'), T('Середа'), T('Четвер'), T('Пʼятниця'), T('Субота')];
  const WD_S = [T('Нд'), T('Пн'), T('Вт'), T('Ср'), T('Чт'), T('Пт'), T('Сб')];
  const parseD = (s) => new Date(s + 'T12:00:00');
  const dayLabel = (s) => { const d = parseD(s); return WD_S[d.getDay()] + ', ' + d.getDate() + ' ' + MONTHS_GEN[d.getMonth()]; };
  const ymOf = (s) => s.slice(0, 7);
  const shiftYm = (ym, k) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + k, 1); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };

  const TYPES = [{ id: 'office', name: T('Офіс') }, { id: 'remote', name: T('Віддалено') }, { id: 'trip', name: T('Відрядження') }, { id: 'other', name: T('Інше') }];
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
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3z"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    team: '<rect x="3" y="7" width="18" height="13" rx="3"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6.5 6.5 0 0 1 3.5 6"/>',
    back: '<path d="M15 18l-6-6 6-6"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
    camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
    share: '<path d="M12 3v12M8 7l4-4 4 4"/><path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/>',
    addsq: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="3"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M4 7l8 6 8-6"/>',
    bell: '<path d="M6 9a6 6 0 0 1 12 0c0 5 2 7 2 7H4s2-2 2-7"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    refresh: '<path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4v5h-5"/>',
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
  // Пункти меню з кольоровими іконками, як у Driver-Aps. act — дія замість переходу.
  const NAV_ALL = [
    { id: 'home', name: T('Години'), icon: 'clock', c: 'green' },
    { id: 'calendar', name: T('Календар'), icon: 'cal', c: 'pink' },
    { act: 'add', name: T('Додати години'), icon: 'plus', c: 'blue' },
    { id: 'team', name: T('Проєкти'), icon: 'team', c: 'purple', staff: true },
    { id: 'users', name: T('Користувачі'), icon: 'users', c: 'orange', admin: true },
    { id: 'settings', name: T('Налаштування'), icon: 'gear', c: 'gray' }
  ];
  const navItems = () => NAV_ALL.filter((n) => (!n.staff || isStaff()) && (!n.admin || role === 'admin'));

  function renderNav() {
    const on = (n) => n.id && (ui.view === n.id || (ui.view === 'worker' && n.id === 'team'));
    document.getElementById('side').innerHTML = `
      <div class="brand"><div class="logo">${ic('logo')}</div><span><span style="color:#22c55e">N</span><span style="color:#86efac">G</span><span style="color:#22c55e">L</span><b style="color:#93c5fd">-Salary</b></span></div>
      <nav>${navItems().map((n) => `<button class="nav ${on(n) ? 'on' : ''}" ${n.act ? `data-act="${n.act}"` : `data-act="view" data-v="${n.id}"`}><span class="ni ni-${n.c}">${ic(n.icon)}</span>${n.name}</button>`).join('')}</nav>
      <div class="side-foot">
        ${me ? `<button class="who" data-act="view" data-v="settings" aria-label="${T('Профіль')}">${avatar()}<span><b>${esc(me.name || T('Без імені'))}</b><small>${ROLES[role] || ''}</small></span></button>
        <div class="who-mail">${esc(me.email)}</div>
        <button class="btn out" data-act="logout">${T('Вийти')}</button>`
        : `<div class="foot">${T('Дані зберігаються лише на цьому пристрої.')}</div>`}
        <p class="ver">${T('Версія')} ${VERSION} ${T('альфа')}</p>
      </div>`;
    if (!document.getElementById('scrim')) { const sc = document.createElement('div'); sc.id = 'scrim'; sc.className = 'scrim'; sc.dataset.act = 'drawer-close'; document.body.appendChild(sc); }
  }

  // Кружечок з фото або першою літерою імені
  function ava(photo, name, big) {
    const cls = 'ava' + (big ? ' big' : '');
    if (photo) return `<img class="${cls}" src="${esc(photo)}" alt="" referrerpolicy="no-referrer">`;
    return `<span class="${cls}">${esc((name || '?').trim().charAt(0).toUpperCase() || '?')}</span>`;
  }
  const avatar = (big) => ava(me && (myPhoto || me.photo), me && (me.name || me.email), big);

  // Окреме поле поза сторінкою: перемальовування під час вибору фото його не загубить
  function pickPhoto() {
    if (!me) return;
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*';
    inp.addEventListener('change', () => {
      const f = inp.files && inp.files[0];
      if (!f || !me) return;
      shrinkPhoto(f).then((url) => cloud.setPhoto(me, url).then(() => { myPhoto = url; render(); toast(T('Фото оновлено')); }))
        .catch((e) => toast(e && e.message === 'img' ? T('Не вдалося відкрити це зображення.') : cloud.errorText(e), true));
    });
    inp.click();
  }

  // Стиснути вибране фото в квадрат 192×192 (JPEG), щоб воно легко влазило в профіль
  function shrinkPhoto(file) {
    return new Promise((ok, bad) => {
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        const n = 192, side = Math.min(img.naturalWidth, img.naturalHeight);
        const c = document.createElement('canvas'); c.width = c.height = n;
        const g = c.getContext('2d');
        g.fillStyle = '#fff'; g.fillRect(0, 0, n, n);
        g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, n, n);
        URL.revokeObjectURL(url);
        ok(c.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => { URL.revokeObjectURL(url); bad(new Error('img')); };
      img.src = url;
    });
  }

  // ---------- Вхід ----------
  const auth = { mode: 'login', busy: false, err: '', info: '', remember: true };
  function langSelect(id) {
    return `<label class="login-lang">${ic('globe')}<select id="${id}" data-lang-select aria-label="${T('Мова / Language')}">${I18N.LANGS.map((l) => `<option value="${l.id}" ${l.id === I18N.lang ? 'selected' : ''}>${l.name}</option>`).join('')}</select></label>`;
  }
  function viewAuth() {
    const reg = auth.mode === 'register';
    return `<div class="login">
      <div class="login-hero">
        <div class="hero-icon">${ic('logo')}</div>
        <div class="hero-name"><span style="color:#22c55e">N</span><span style="color:#86efac">G</span><span style="color:#22c55e">L</span><span style="color:#eef2ff">-Salary</span></div>
        <div class="hero-sub">${T('Облік робочих годин і зарплати')}</div>
      </div>
      ${langSelect('loginLang')}
      <section class="card auth">
        <h2 class="auth-h">${reg ? T('Новий профіль') : T('Вхід')}</h2>
        <form id="authForm" class="auth-form" novalidate>
          ${reg ? `<label class="lbl">${T('Імʼя')}<input class="tx" id="a-name" autocomplete="name"></label>` : ''}
          <label class="lbl">Email<input class="tx" id="a-email" type="email" autocomplete="email" inputmode="email" value="${esc(sessionStorage.getItem('ngl-salary:email') || '')}" required></label>
          <label class="lbl">${T('Пароль')}<input class="tx" id="a-pass" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}" placeholder="${reg ? T('Щонайменше 6 символів') : ''}" required></label>
          <label class="check"><input id="a-remember" type="checkbox" ${auth.remember ? 'checked' : ''}><span class="box">${ic('check')}</span>${T('Запамʼятати мене')}</label>
          ${auth.err ? `<div class="auth-err" role="alert">${esc(auth.err)}</div>` : ''}
          ${auth.info ? `<div class="auth-info" role="status">${esc(auth.info)}</div>` : ''}
          <button class="btn pri big" type="submit" ${auth.busy ? 'disabled' : ''}>${auth.busy ? T('Зачекай…') : reg ? T('Створити профіль') : T('Увійти')}</button>
        </form>
        <div class="or"><span>${T('або')}</span></div>
        <button class="btn google" data-act="g-login" ${auth.busy ? 'disabled' : ''}><svg viewBox="0 0 48 48" width="22" height="22" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg> ${T('Увійти через Google')}</button>
        ${reg ? '' : `<button class="link center" data-act="a-reset">${T('Забули пароль?')}</button>`}
        <p class="note center">${reg ? `${T('Уже є профіль?')} <button class="link" data-act="a-mode" data-v="login">${T('Увійти')}</button>` : `${T('Немає профілю?')} <button class="link" data-act="a-mode" data-v="register">${T('Створити профіль')}</button>`}</p>
      </section>
      <p class="ver">${T('Версія')} ${VERSION} ${T('альфа')}</p>
    </div>`;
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
      <button class="tile-btn menu-btn" data-act="menu" aria-label="${T('Меню')}">${ic('menu')}</button>
      <div class="logo">${ic('logo')}</div>
      <div class="brand"><span><span style="color:#22c55e">N</span><span style="color:#86efac">G</span><span style="color:#22c55e">L</span><b>-Salary</b></span></div>
      ${bellBtn()}
    </div>`;
  }

  const bellBtn = () => `<button class="tile-btn bell-btn" data-act="bell" aria-label="${T('Повідомлення')}${requests.length ? ': ' + requests.length : ''}">${ic('mail')}${requests.length ? `<span class="badge">${requests.length > 9 ? '9+' : requests.length}</span>` : ''}</button>`;

  // Панель повідомлень адміна: запити на доступ від нових людей
  function renderBell() {
    let el = document.getElementById('bellPanel');
    if (!ui.bell) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'bellPanel'; el.className = 'bell-bg'; el.dataset.act = 'bell-close'; document.body.appendChild(el); }
    const rows = requests.map((p) => `<div class="req">
        ${ava(p.photo, p.name || p.email)}
        <div class="mtx"><b>${esc(p.name || T('Без імені'))}</b><small>${esc(p.email)}</small></div>
        <div class="req-btns">
          <button class="btn pri sm" data-act="req-ok" data-uid="${esc(p.id)}">${ic('check')} ${T('Підтвердити')}</button>
          <button class="btn danger sm" data-act="req-no" data-uid="${esc(p.id)}" aria-label="${T('Відхилити')}: ${esc(p.name || p.email)}">${ic('x')}</button>
        </div>
      </div>`).join('');
    el.innerHTML = `<div class="bell-panel" role="dialog" aria-label="${T('Повідомлення')}">
      <div class="bell-head"><b>${T('Повідомлення')}</b><button class="tile-btn sm" data-act="bell-close" aria-label="${T('Закрити')}">${ic('x')}</button></div>
      ${requests.length ? `<div class="note">${T('Нові люди просять доступ. Після підтвердження вони стануть працівниками — роль можна змінити в розділі «Користувачі».')}</div>${rows}`
        : role === 'admin' ? `<div class="bell-empty">${ic('mail')}<b>${T('Нових запитів немає')}</b><span class="note">${T('Тут зʼявляться всі, хто зареєструється.')}</span></div>`
        : `<div class="bell-empty">${ic('mail')}<b>${T('Нових повідомлень немає')}</b><span class="note">${T('Тут зʼявлятимуться повідомлення для тебе.')}</span></div>`}
    </div>`;
  }

  // Екран для того, хто ще не має доступу
  function viewGate() {
    const blocked = role === 'blocked';
    return `<div class="auth-wrap"><div class="card gate">
      <div class="gate-ic ${blocked ? 'no' : ''}">${ic(blocked ? 'x' : 'clock')}</div>
      <h1>${blocked ? T('Доступ закрито') : T('Чекаємо підтвердження')}</h1>
      <p class="note">${blocked ? T('Адміністратор не підтвердив доступ для цього акаунта. Якщо це помилка — звернись до свого керівника.') : T('Акаунт створено. Адміністратор має підтвердити доступ — щойно це станеться, NGL-Salary відкриється сам.')}</p>
      <div class="gate-who">${avatar()}<div class="mtx"><b>${esc(me.name || T('Без імені'))}</b><small>${esc(me.email)}</small></div></div>
      <button class="btn" data-act="logout">${ic('x')} ${T('Вийти з профілю')}</button>
    </div></div>`;
  }

  function monthBar() {
    const [y, m] = ui.ym.split('-').map(Number);
    return `<div class="month">
      <button class="tile-btn" data-act="month" data-k="-1" aria-label="${T('Попередній місяць')}">${ic('left')}</button>
      <h2>${MONTHS[m - 1]} ${y}</h2>
      <button class="tile-btn" data-act="month" data-k="1" aria-label="${T('Наступний місяць')}">${ic('right')}</button>
    </div>`;
  }

  // ---------- Головна ----------
  function shiftCard() {
    const r = db.running;
    if (r) {
      const started = new Date(r.startedAt);
      return `<div class="card hl shift">
        <div class="t"><div class="eyebrow">${T('На зміні з')} ${hm(started)}</div><div class="timer" id="timer">${elapsed(r.startedAt)}</div></div>
        <button class="big-btn stop" data-act="stop">${ic('stop')} ${T('Закінчити')}</button>
      </div>`;
    }
    return `<div class="card shift">
      <div class="t"><div class="eyebrow">${T('Зміна')}</div><div class="timer">0:00:00</div></div>
      <button class="big-btn" data-act="start">${ic('play')} ${T('Почати')}</button>
    </div>`;
  }
  function elapsed(ts) {
    const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    return Math.floor(s / 3600) + ':' + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60);
  }

  function earningsCard(sum) {
    const st = db.settings;
    const rows = [
      [T('Години · ') + C.fmtHM(sum.workMin) + ' × ' + money(C.num(st.rate)), sum.pay.base],
      [T('Нічні · ') + C.fmtHM(sum.nightMin) + ' · +' + C.num(st.nightPct) + '%', sum.pay.night],
      [T('Переробка · ') + C.fmtHM(sum.overMin) + ' · +' + C.num(st.overPct) + '%', sum.pay.over],
      [T('Строчки · ') + sum.lines.toLocaleString('uk-UA'), sum.pay.lines],
      [T('Тонаж · ') + numStr(C.round2(sum.tons)) + T(' т'), sum.pay.tons],
      [T('Вихідні · ') + sum.weekendDays, sum.pay.weekend]
    ];
    return `<div class="card hl">
      <div class="rows">${rows.map(([l, v]) => `<div class="row"><span>${esc(l)}</span><span>${money(v)}</span></div>`).join('')}</div>
      <div class="total"><span class="eyebrow">${T('Разом за місяць')}</span><b>${money(sum.pay.total)}</b></div>
    </div>`;
  }

  function feedItem(e) {
    const w = C.workMinutes(e);
    const isToday = e.date === today();
    return `<${readOnly ? 'div' : 'button'} class="item" ${readOnly ? '' : `data-act="edit" data-id="${esc(e.id)}"`}>
      <div class="ico ${isToday ? 'live' : ''}">${ic('check')}</div>
      <div class="tx"><b>${esc(dayLabel(e.date))}</b><span>${esc(typeName(e.type))} · ${esc(e.start)}–${esc(e.end)}${C.num(e.brk) ? T(' · перерва ') + C.num(e.brk) + T(' хв') : ''}</span></div>
      <div class="rt">${C.num(e.bonus) ? `<span class="pill ok">${T('вихідний')}</span>` : (C.nightMinutes(e, db.settings) ? `<span class="pill">${T('нічні')}</span>` : '')}<b>${C.fmtHM(w)}</b></div>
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
        <div class="sec"><span class="eyebrow">${T('Місяць')}</span></div>
        ${monthBar()}
        <div class="card hero">
          <div class="ring">
            <svg viewBox="0 0 132 132" aria-hidden="true"><defs><linearGradient id="rg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#60a5fa"/><stop offset="1" stop-color="#2563eb"/></linearGradient></defs>
              <circle cx="66" cy="66" r="${R}" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="16"/>
              ${dash > 0.5 ? `<circle cx="66" cy="66" r="${R}" fill="none" stroke="url(#rg)" stroke-width="16" stroke-linecap="round" stroke-dasharray="${dash.toFixed(1)} ${L.toFixed(1)}"/>` : ''}</svg>
            <div class="c"><b>${pct}<span style="font-size:18px;color:#c7d2fe">%</span></b><small>${T('НОРМИ')}</small></div>
          </div>
          <div class="kv">
            <div><div class="eyebrow">${T('Відпрацьовано')}</div><div class="v xl">${C.fmtHM(sum.workMin)}</div><div class="sub">${T('з')} ${C.fmtHM(sum.normMin)} · ${left ? T('ще ') + C.fmtHM(left) : T('норму виконано')}</div></div>
            <div><div class="eyebrow">${T('Заробіток')}</div><div class="v money">${money(sum.pay.total)}</div></div>
          </div>
        </div>
        <div class="stats">
          <div class="stat"><div class="eyebrow">${T('Сьогодні')}</div><div class="v">${C.fmtHM(todayMin)}</div></div>
          <div class="stat"><div class="eyebrow">${T('Днів')}</div><div class="v">${sum.workedDays}</div></div>
          <div class="stat"><div class="eyebrow">${T('Середнє')}</div><div class="v">${C.fmtHM(sum.avgMin)}</div></div>
        </div>
        <div class="sec"><span class="eyebrow">${T('Дні місяця')}</span><span class="eyebrow">${C.fmtHM(sum.workMin)}</span></div>
        <div class="card"><div class="bars">${bars}</div><div class="bars-axis"><span>1</span><span>${Math.ceil(dim / 2)}</span><span>${dim}</span></div></div>
      </div><div>
        <div class="sec"><span class="eyebrow">${T('Заробіток')}</span><span class="eyebrow">${esc(sym())}</span></div>
        ${earningsCard(sum)}
        <div class="sec"><span class="eyebrow">${T('Записи')}</span><span class="eyebrow">${list.length}</span></div>
        <div class="feed">${list.length ? list.map(feedItem).join('') : `<div class="card empty"><b>${T('Ще немає записів за цей місяць')}</b>${T('Натисни «Почати», коли починаєш працювати, або додай години вручну.')}<div class="btns" style="margin-top:14px"><button class="btn pri" data-act="add">${ic('plus')} ${T('Додати години')}</button></div></div>`}</div>
      </div></div>`;
  }
  function greet() {
    const h = new Date().getHours();
    const g = h < 5 ? T('Доброї ночі!') : h < 12 ? T('Доброго ранку!') : h < 18 ? T('Добрий день!') : T('Добрий вечір!');
    const first = me && me.name ? me.name.trim().split(/\s+/)[0] : '';
    return first ? esc(g.replace(/!$/, '') + ', ' + first + '!') : g;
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
      cells += `<button class="${cls}" data-act="sel" data-d="${ds}" aria-label="${d} ${MONTHS_GEN[m - 1]}${v ? ', ' + C.fmtHM(v) + T(' год') : ''}"><b>${d}</b><small>${v ? C.fmtHM(v) : ''}</small></button>`;
    }
    const dayEntries = db.entries.filter((e) => e.date === ui.sel).sort((a, b) => a.start.localeCompare(b.start));
    return topBar() + `
      <div class="cols"><div>
        ${monthBar()}
        <div class="card">
          <div class="cal-head">${[T('Пн'), T('Вт'), T('Ср'), T('Чт'), T('Пт'), T('Сб'), T('Нд')].map((x) => `<span>${x}</span>`).join('')}</div>
          <div class="cal">${cells}</div>
          <div class="legend"><span><i style="background:rgba(37,99,235,.7)"></i>${T('8 год')}</span><span><i style="background:rgba(34,197,94,.5)"></i>${T('Більше 8')}</span><span><i style="background:rgba(255,255,255,.18)"></i>${T('Менше 8')}</span></div>
        </div>
        <div class="stats">
          <div class="stat"><div class="eyebrow">${T('Разом')}</div><div class="v">${C.fmtHM(sum.workMin)}</div></div>
          <div class="stat"><div class="eyebrow">${T('Норма')}</div><div class="v">${C.fmtHM(sum.normMin)}</div></div>
          <div class="stat"><div class="eyebrow">${T('Заробіток')}</div><div class="v" style="color:#4ade80;font-size:16px">${money(sum.pay.total)}</div></div>
        </div>
      </div><div>
        <div class="sec"><span class="eyebrow">${esc(dayLabel(ui.sel))}</span><span class="eyebrow">${C.fmtHM(dayEntries.reduce((a, e) => a + C.workMinutes(e), 0))}</span></div>
        <div class="feed">${dayEntries.map(feedItem).join('') || `<div class="card empty"><b>${C.isWeekend(ui.sel) ? T('Вихідний') : T('Немає запису')}</b>${T('За цей день годин ще немає.')}</div>`}</div>
        <div class="btns" style="margin-top:12px"><button class="btn dash" data-act="add" data-d="${ui.sel}">${ic('plus')} ${T('Додати години за цей день')}</button></div>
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

  // Зміна пароля в профілі (для входу через Google — лист для створення пароля)
  function passBlock() {
    if (!cloud.hasPassword()) {
      return `<details class="pass" data-keep="pass"><summary>${ic('lock')} ${T('Пароль')}</summary>
        <div class="note">${T('Ти входиш через Google. Можна створити ще й пароль, щоб входити за e-mail — ми надішлемо лист із посиланням.')}</div>
        <button class="btn" type="button" data-act="pass-mail">${ic('mail')} ${T('Створити пароль')}</button>
      </details>`;
    }
    return `<details class="pass" data-keep="pass"><summary>${ic('lock')} ${T('Змінити пароль')}</summary>
      <form class="pass-form" data-form="pass" autocomplete="on">
        <input type="email" name="username" value="${esc(me.email)}" autocomplete="username" hidden>
        <label class="lbl">${T('Поточний пароль')}<input class="tx" type="password" name="cur" autocomplete="current-password" required></label>
        <label class="lbl">${T('Новий пароль')}<input class="tx" type="password" name="next" autocomplete="new-password" minlength="6" required placeholder="${T('щонайменше 6 символів')}"></label>
        <label class="lbl">${T('Повтори новий пароль')}<input class="tx" type="password" name="next2" autocomplete="new-password" minlength="6" required></label>
        <button class="btn pri" type="submit">${ic('check')} ${T('Зберегти пароль')}</button>
        <button class="link center" type="button" data-act="pass-mail">${T('Забув поточний пароль?')}</button>
      </form>
    </details>`;
  }

  // Встановлення як застосунок: кнопка для ПК та Android, інструкція для iPhone
  function installCard() {
    const iosSteps = `<ol class="steps">
        <li>${T('Відкрий цю сторінку в Safari.')}</li>
        <li>${T('Натисни «Поділитися»')} <span class="kbd">${ic('share')}</span> ${T('внизу екрана.')}</li>
        <li>${T('Прогорни вниз і вибери «На початковий екран»')} <span class="kbd">${ic('addsq')}</span></li>
        <li>${T('Натисни «Додати» — іконка NGL-Salary зʼявиться на екрані.')}</li>
      </ol>`;
    let body;
    if (isInstalled()) body = `<div class="note">${ic('check')} ${T('Застосунок уже встановлено на цьому пристрої.')}</div>`;
    else if (isIOS) body = `<b class="inst-h">${T('Як встановити на iPhone')}</b>${iosSteps}`;
    else body = `<button class="btn pri" data-act="install">${ic('down')} ${T('Скачати для ПК та Android')}</button>
        <div class="note">${T('Встановлюється як звичайна програма: окреме вікно, іконка на робочому столі, працює без інтернету.')}</div>
        <details class="ios-help" data-keep="ios"><summary>${T('Інструкція для iPhone')}</summary>${iosSteps}</details>`;
    const verRow = `<div class="ver-row"><div><b>${T('Версія')} ${VERSION} ${T('альфа')}</b><small class="note">${upd.state === 'checking' ? T('Перевіряю…') : upd.state === 'latest' ? T('Це актуальна версія') : T('Оновлення приходять самі, коли є інтернет')}</small></div>
        <button class="btn" data-act="check-update" ${upd.state === 'checking' || upd.state === 'loading' ? 'disabled' : ''}>${ic('refresh')} ${T('Перевірити оновлення')}</button></div>`;
    return `<div class="sec"><span class="eyebrow">${T('Застосунок')}</span></div><div class="card inst">${body}${verRow}</div>`;
  }

  function viewSettings() {
    const st = db.settings, s = sym();
    const tiers = (st.weekendTiers || []).map((t, i) => `<div class="inp"><em>${i + 1}.</em><input id="tier-${i}" data-tier="${i}" inputmode="decimal" value="${numStr(t)}" aria-label="${T('Доплата за вихідний {0}', i + 1)}"><em>${s}</em><button class="x" data-act="tier-del" data-i="${i}" aria-label="${T('Прибрати суму {0}', i + 1)}">${ic('x')}</button></div>`).join('');
    return topBar() + `
      <div class="eyebrow">${T('Оплата і норми')}</div>
      <h1 class="hello">${T('Налаштування')}</h1>
      <div class="cols"><div>
        ${me ? `<div class="sec"><span class="eyebrow">${T('Профіль')}</span></div>
        <div class="card prof">
          <div class="prof-head"><button class="ava-edit" data-act="photo-pick" aria-label="${T('Змінити фото')}">${avatar(true)}<span class="ava-cam">${ic('camera')}</span></button><div><b>${esc(me.name || T('Без імені'))}</b><small>${esc(me.email)}</small></div><span class="pill role-${role}">${ROLES[role]}</span></div>
          ${membership ? `<div class="note">${T('Проєкт:')} <b style="color:var(--text)">${esc(membership.projectName)}</b> ${T('· керівник')} ${esc(membership.managerName || '—')}</div>` : (role === 'worker' ? `<div class="note">${T('Ти ще не в проєкті. Керівник може додати тебе за e-mail.')}</div>` : '')}
          <div class="photo-btns"><button class="btn" data-act="photo-pick">${ic('camera')} ${T('Змінити фото')}</button>${myPhoto ? `<button class="btn" data-act="photo-del">${ic('x')} ${T('Прибрати фото')}</button>` : ''}</div>
          ${passBlock()}
          <label class="lbl">${T('Імʼя')}<input class="tx" id="p-name" data-prof="name" value="${esc(me.name)}" placeholder="${T('Як тебе звати')}" autocomplete="name"></label>
          <button class="btn" data-act="logout">${ic('x')} ${T('Вийти з профілю')}</button>
        </div>` : ''}
        ${installCard()}
        <div class="sec"><span class="eyebrow">${T('Мова')}</span></div>
        <div class="card lang-card">${langSelect('settingsLang')}</div>
        <div class="sec"><span class="eyebrow">${T('Валюта')}</span></div>
        <div class="seg">${Object.entries(C.CURRENCIES).map(([k, c]) => `<button class="chip ${st.currency === k ? 'on' : ''}" data-act="cur" data-v="${k}">${c.sym} ${T(c.name)}</button>`).join('')}</div>
        <div class="sec"><span class="eyebrow">${T('Робочий час')}</span></div>
        <div class="card" style="padding:4px 16px">
          ${field('norm', T('Н'), 'b', T('Норма на місяць'), T('Скільки годин — повна норма'), T('год'))}
          ${field('rate', esc(s), 'b', T('Ставка за годину'), T('Звичайна година'), esc(s))}
        </div>
        <div class="sec"><span class="eyebrow">${T('Доплати')}</span></div>
        <div class="card" style="padding:4px 16px">
          ${field('nightPct', '☾', 'v', T('Нічні години'), T('Доплата до ставки'), '%', [10, 15, 20, 25, 50])}
          ${field('nightFrom', '→', 'v', T('Ніч з'), T('Початок нічних годин'), '')}
          ${field('nightTo', '←', 'v', T('Ніч до'), T('Кінець нічних годин'), '')}
          ${field('overPct', '+', 'g', T('Переробка'), T('Доплата до ставки'), '%', [10, 15, 20, 25, 50, 100])}
          ${field('overFrom', '≥', 'g', T('Переробка після'), T('Годин на місяць'), T('год'))}
        </div>
      </div><div>
        <div class="sec"><span class="eyebrow">${T('Відрядна оплата')}</span></div>
        <div class="card" style="padding:4px 16px">
          ${field('lineRate', '≡', 'a', T('Строчки'), T('Оплата за 1 строчку'), esc(s))}
          ${field('tonRate', T('т'), 'a', T('Тонаж'), T('Оплата за 1 тонну'), esc(s))}
        </div>
        <div class="sec"><span class="eyebrow">${T('Доплата за вихідний')}</span></div>
        <div class="card">
          <div class="note">${T('Суми, які можна вибрати в записі, коли працюєш у вихідний.')}</div>
          <div class="tiers">${tiers}</div>
          <div class="btns" style="margin-top:10px"><button class="btn dash" data-act="tier-add">${ic('plus')} ${T('Додати суму')}</button></div>
        </div>
        <div class="sec"><span class="eyebrow">${T('Дані')}</span></div>
        <div class="card">
          <div class="note" style="margin-bottom:12px">${me ? T('Усе зберігається у вашому профілі й на цьому пристрої. Копія у файл — на всяк випадок.') : T('Усе зберігається лише на цьому пристрої. Роби копію, щоб не втратити дані або перенести їх на інший пристрій.')}</div>
          <div class="btns">
            <button class="btn" data-act="export">${ic('down')} Excel (CSV)</button>
            <button class="btn" data-act="backup">${ic('down')} ${T('Зберегти копію')}</button>
            <button class="btn" data-act="import">${ic('up')} ${T('Відновити з копії')}</button>
            <button class="btn danger" data-act="wipe">${ic('x')} ${T('Видалити все')}</button>
          </div>
        </div>
      </div></div>`;
  }

  // ---------- Команда: проєкти, працівники, користувачі ----------
  const personName = (uid) => {
    const p = team.people.find((x) => x.id === uid) || {}, m = team.members.find((x) => x.id === uid) || {};
    return p.name || m.name || p.email || m.email || T('Без імені');
  };
  const personPhoto = (uid) => (me && uid === me.uid && myPhoto) || (team.people.find((x) => x.id === uid) || {}).photo || '';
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
    if (team.err) return `<div class="card empty"><b>${T('Не вдалося завантажити')}</b>${esc(team.err)}<div class="btns" style="margin-top:14px"><button class="btn" data-act="t-reload">${T('Спробувати ще')}</button></div></div>`;
    if (!team.loaded) return `<div class="card empty"><div class="spin" style="margin:0 auto"></div></div>`;
    return '';
  }

  function memberRow(m) {
    const d = team.users[m.id];
    let right = `<span class="sub">${T('ще без записів')}</span>`;
    if (d) {
      const s = asUser(d, () => C.monthSummary(db.entries, db.settings, ui.ym));
      right = `<b>${C.fmtHM(s.workMin)}</b><span class="money">${C.fmtMoney(s.pay.total, normalize(d).settings.currency)}</span>`;
    }
    return `<div class="mrow">
      ${ava(personPhoto(m.id), personName(m.id))}
      <button class="mtx" data-act="w-open" data-uid="${esc(m.id)}"><b>${esc(personName(m.id))}</b><small>${esc(personEmail(m.id))}</small></button>
      <div class="mval">${right}</div>
      <button class="tile-btn sm" data-act="w-open" data-uid="${esc(m.id)}" aria-label="${T('Відкрити години')}">${ic('eye')}</button>
      <button class="tile-btn sm danger" data-act="m-del" data-uid="${esc(m.id)}" aria-label="${T('Прибрати з проєкту')}">${ic('x')}</button>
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
          <div class="proj-tx"><b>${esc(p.name)}</b><small>${role === 'admin' ? T('Керівник: ') + esc(p.ownerName || personName(p.ownerUid)) + ' · ' : ''}${ms.length} ${ms.length === 1 ? T('працівник') : T('працівників')} · ${C.fmtHM(tot)}</small></div>
          <button class="tile-btn sm" data-act="p-rename" data-pid="${esc(p.id)}" aria-label="${T('Перейменувати')}">${ic('edit')}</button>
          <button class="tile-btn sm danger" data-act="p-del" data-pid="${esc(p.id)}" aria-label="${T('Видалити проєкт')}">${ic('x')}</button>
        </div>
        <div class="mlist">${ms.length ? ms.map(memberRow).join('') : `<div class="note" style="padding:6px 2px">${T('Ще немає працівників. Додай за e-mail — людина має один раз увійти в NGL-Salary.')}</div>`}</div>
        <form class="addrow" data-form="m-add" data-pid="${esc(p.id)}">
          <input class="tx" type="email" name="email" inputmode="email" autocomplete="off" placeholder="${T('e-mail працівника')}" aria-label="${T('E-mail працівника для проєкту {0}', esc(p.name))}">
          <button class="btn pri" type="submit">${ic('plus')} ${T('Додати')}</button>
        </form>
      </div>`;
    }).join('') : `<div class="card empty"><b>${T('Ще немає проєктів')}</b>${T('Створи перший проєкт і додай до нього працівників.')}</div>`);
    return topBar() + `
      <div class="eyebrow">${role === 'admin' ? T('Усі проєкти') : T('Мої проєкти')}</div>
      <h1 class="hello">${T('Проєкти')}</h1>
      ${monthBar()}
      <form class="addrow card" data-form="p-add" style="margin-top:14px">
        <input class="tx" name="name" maxlength="60" placeholder="${T('Назва нового проєкту')}" aria-label="${T('Назва нового проєкту')}">
        <button class="btn pri" type="submit">${ic('plus')} ${T('Створити')}</button>
      </form>
      <div class="sec"><span class="eyebrow">${team.loaded ? team.projects.length + ' ' + (team.projects.length === 1 ? T('проєкт') : T('проєктів')) : ''}</span><button class="link" data-act="t-reload">${T('Оновити')}</button></div>
      <div class="projs">${body}</div>`;
  }

  function viewWorker() {
    const uidW = ui.worker, d = team.users[uidW];
    const head = `<div class="top"><button class="tile-btn" data-act="view" data-v="team" aria-label="${T('Назад до проєктів')}">${ic('back')}</button><div class="brand"><span>${esc(personName(uidW))}</span></div></div>`;
    if (!d) return head + `<div class="card empty"><b>${T('Ще немає записів')}</b>${esc(personName(uidW))} ${T('ще не вносив(ла) години.')}</div>`;
    return asUser(d, () => {
      const sum = C.monthSummary(db.entries, db.settings, ui.ym);
      const list = sum.entries.slice().sort((a, b) => (b.date + b.start).localeCompare(a.date + a.start));
      const mem = team.members.find((m) => m.id === uidW);
      return head + `
        <div class="eyebrow">${esc(personEmail(uidW))}${mem ? ' · ' + esc(mem.projectName) : ''}</div>
        <h1 class="hello">${T('Години працівника')}</h1>
        <div class="cols"><div>
          ${monthBar()}
          <div class="stats" style="margin-top:14px">
            <div class="stat"><div class="eyebrow">${T('Години')}</div><div class="v">${C.fmtHM(sum.workMin)}</div></div>
            <div class="stat"><div class="eyebrow">${T('Днів')}</div><div class="v">${sum.workedDays}</div></div>
            <div class="stat"><div class="eyebrow">${T('Нічні')}</div><div class="v">${C.fmtHM(sum.nightMin)}</div></div>
          </div>
          <div class="sec"><span class="eyebrow">${T('Заробіток')}</span><span class="eyebrow">${esc(sym())}</span></div>
          ${earningsCard(sum)}
          <div class="btns" style="margin-top:12px"><button class="btn" data-act="w-export">${ic('down')} ${T('Excel за місяць')}</button></div>
        </div><div>
          <div class="sec"><span class="eyebrow">${T('Записи')}</span><span class="eyebrow">${list.length}</span></div>
          <div class="feed">${list.length ? list.map(feedItem).join('') : `<div class="card empty"><b>${T('За цей місяць записів немає')}</b></div>`}</div>
        </div></div>`;
    });
  }

  function viewUsers() {
    const st = teamState();
    const people = team.people.slice().sort((x, y) => String(x.name || x.email).localeCompare(String(y.name || y.email), 'uk'));
    const rows = people.map((p) => {
      const r = team.roles[p.id] || 'pending';
      const m = team.members.find((x) => x.id === p.id);
      return `<div class="urow">
        ${ava(personPhoto(p.id), p.name || p.email)}
        <div class="mtx"><b>${esc(p.name || T('Без імені'))}${p.id === me.uid ? T(' (ти)') : ''}</b><small>${esc(p.email)}${m ? ' · ' + esc(m.projectName) : ''}</small></div>
        <select class="tx sel" data-role-uid="${esc(p.id)}" aria-label="${T('Роль')}: ${esc(p.name || p.email)}" ${p.id === me.uid ? 'disabled' : ''}>
          ${Object.entries(ROLES).filter(([k]) => k !== 'pending' || r === 'pending').map(([k, v]) => `<option value="${k}" ${r === k ? 'selected' : ''} ${k === 'pending' ? 'disabled' : ''}>${v}</option>`).join('')}
        </select>
      </div>`;
    }).join('');
    return topBar() + `
      <div class="eyebrow">${T('Адміністрування')}</div>
      <h1 class="hello">${T('Користувачі')}</h1>
      <div class="note" style="margin:-4px 0 14px">${T('Тут зʼявляється кожен, хто хоч раз увійшов у NGL-Salary. Вибери роль:')} <b>${T('Працівник')}</b> ${T('веде свої години,')} <b>${T('Керівник')}</b> ${T('створює проєкти й додає працівників,')} <b>${T('Адмін')}</b> ${T('бачить усе й призначає ролі.')}</div>
      <div class="sec"><span class="eyebrow">${team.loaded ? people.length + T(' осіб') : ''}</span><button class="link" data-act="t-reload">${T('Оновити')}</button></div>
      ${st || `<div class="card ulist">${rows || `<div class="note">${T('Поки нікого немає.')}</div>`}</div>`}`;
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
        <h3 id="sheetTitle" style="flex:1">${isNew ? T('Новий запис') : T('Змінити запис')}</h3>
        <button type="button" class="tile-btn" data-act="close" aria-label="${T('Закрити')}">${ic('x')}</button>
      </div>
      <label class="lbl" for="f-date">${T('Дата')}</label>
      <div class="inp"><input id="f-date" name="date" type="date" value="${esc(e.date)}" required></div>
      <div class="grid2">
        <div><label class="lbl" for="f-start">${T('Початок')}</label><div class="inp"><input id="f-start" name="start" type="time" value="${esc(e.start)}" required></div></div>
        <div><label class="lbl" for="f-end">${T('Кінець')}</label><div class="inp"><input id="f-end" name="end" type="time" value="${esc(e.end)}" required></div></div>
      </div>
      <label class="lbl" for="f-brk">${T('Перерва, хв')}</label>
      <div class="chips" style="margin-bottom:8px">${brkPresets.map((b) => `<button type="button" class="chip ${C.num(e.brk) === b ? 'on' : ''}" data-act="brk" data-v="${b}">${b ? (b === 60 ? T('1 год') : b + T(' хв')) : T('Без')}</button>`).join('')}</div>
      <div class="inp"><input id="f-brk" name="brk" inputmode="numeric" value="${C.num(e.brk)}"><em>${T('хв')}</em></div>
      <span class="lbl">${T('Тип роботи')}</span>
      <div class="chips">${TYPES.map((t) => `<button type="button" class="chip ${e.type === t.id ? 'on' : ''}" data-act="type" data-v="${t.id}">${t.name}</button>`).join('')}</div>
      <div class="grid2">
        <div><label class="lbl" for="f-lines">${T('Строчки')}</label><div class="inp"><input id="f-lines" name="lines" inputmode="numeric" value="${C.num(e.lines) || ''}" placeholder="0"></div></div>
        <div><label class="lbl" for="f-tons">${T('Тонаж')}</label><div class="inp"><input id="f-tons" name="tons" inputmode="decimal" value="${C.num(e.tons) ? numStr(e.tons) : ''}" placeholder="0"><em>${T('т')}</em></div></div>
      </div>
      <span class="lbl">${T('Доплата за вихідний')}${C.isWeekend(e.date) ? T(' · сьогодні вихідний') : ''}</span>
      <div class="chips">${[0, ...tiers].map((t) => `<button type="button" class="chip ${C.num(e.bonus) === C.num(t) ? 'on' : ''}" data-act="bonus" data-v="${t}">${C.num(t) ? numStr(t) + ' ' + esc(sym()) : T('Немає')}</button>`).join('')}</div>
      <label class="lbl" for="f-note">${T('Коментар')}</label>
      <textarea class="ta" id="f-note" name="note" placeholder="${T('Маршрут, завдання…')}">${esc(e.note || '')}</textarea>
      <div class="sum"><span class="eyebrow" id="sumHint">${T('Разом')}</span><b id="sumVal"></b></div>
      <div class="btns">
        ${isNew ? '' : `<button type="button" class="btn danger" data-act="del">${T('Видалити')}</button>`}
        <button type="submit" class="btn pri">${T('Зберегти')}</button>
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
    document.getElementById('sumVal').textContent = C.fmtHM(w) + T(' год · ') + money(pay);
    document.getElementById('sumHint').textContent = n ? T('Разом · нічних ') + C.fmtHM(n) : T('Разом');
  }
  function saveSheet() {
    const e = readSheet();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) return toast(T('Вкажи дату'), true);
    if (!Number.isFinite(C.toMin(e.start)) || !Number.isFinite(C.toMin(e.end))) return toast(T('Вкажи час початку й кінця'), true);
    const i = db.entries.findIndex((x) => x.id === e.id);
    if (i >= 0) db.entries[i] = e; else db.entries.push(e);
    save();
    ui.sheet = null;
    ui.ym = ymOf(e.date);
    ui.sel = e.date;
    render();
    toast(T('Збережено'));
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
    const head = [T('Дата'), T('Початок'), T('Кінець'), T('Перерва, хв'), T('Години'), T('Нічні'), T('Тип'), T('Строчки'), T('Тонаж'), T('Доплата за вихідний'), T('Коментар')];
    const rows = sum.entries.slice().sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)).map((e) => [
      e.date, e.start, e.end, C.num(e.brk), C.fmtHM(C.workMinutes(e)), C.fmtHM(C.nightMinutes(e, db.settings)), typeName(e.type), C.num(e.lines), numStr(C.num(e.tons)), numStr(C.num(e.bonus)), e.note || ''
    ]);
    const p = sum.pay;
    rows.push([], [T('Разом годин'), C.fmtHM(sum.workMin)], [T('Заробіток'), numStr(p.total) + ' ' + sym()],
      [T('Години'), numStr(p.base)], [T('Нічні'), numStr(p.night)], [T('Переробка'), numStr(p.over)], [T('Строчки'), numStr(p.lines)], [T('Тонаж'), numStr(p.tons)], [T('Вихідні'), numStr(p.weekend)]);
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
        if (confirm(T('Видалити цей запис?'))) { db.entries = db.entries.filter((x) => x.id !== ui.sheet.id); save(); ui.sheet = null; render(); toast(T('Видалено')); }
        break;
      case 'start': startShift(); break;
      case 'stop': stopShift(); break;
      case 'cur': db.settings.currency = el.dataset.v; save(); render(); break;
      case 'preset': db.settings[el.dataset.k] = C.num(el.dataset.v); save(); render(); break;
      case 'tier-add': db.settings.weekendTiers = [...(db.settings.weekendTiers || []), 0]; save(); render(); break;
      case 'tier-del': db.settings.weekendTiers = db.settings.weekendTiers.filter((_, i) => i !== +el.dataset.i); save(); render(); break;
      case 'export': exportCsv(); break;
      case 'w-export': { const d = team.users[ui.worker]; if (d) asUser(d, () => exportCsv(personName(ui.worker))); break; }
      case 'g-login': authRun(async () => { auth.remember = !!(document.getElementById('a-remember') || { checked: true }).checked; await cloud.remember(auth.remember); await cloud.google(); }); break;
      case 't-reload': team.loaded = false; render(); loadTeam(true); break;
      case 'w-open': ui.worker = el.dataset.uid; ui.view = 'worker'; render(); window.scrollTo(0, 0); break;
      case 'm-del':
        if (confirm(T('Прибрати {0} з проєкту? Записи людини залишаться в її профілі.', personName(el.dataset.uid)))) {
          cloud.removeMember(el.dataset.uid).then(() => { toast(T('Прибрано з проєкту')); loadTeam(true); }).catch((e) => toast(cloud.errorText(e), true));
        }
        break;
      case 'p-rename': {
        const p = team.projects.find((x) => x.id === el.dataset.pid);
        const name = p && prompt(T('Нова назва проєкту'), p.name);
        if (name && name.trim()) cloud.renameProject(p.id, name).then(() => loadTeam(true)).catch((e) => toast(cloud.errorText(e), true));
        break;
      }
      case 'p-del': {
        const p = team.projects.find((x) => x.id === el.dataset.pid);
        const ms = team.members.filter((m) => m.projectId === el.dataset.pid);
        if (p && confirm(T('Видалити проєкт «{0}»?', p.name) + (ms.length ? ' ' + T('Працівників ({0}) буде прибрано з нього, їхні години залишаться.', ms.length) : ''))) {
          Promise.all(ms.map((m) => cloud.removeMember(m.id))).then(() => cloud.deleteProject(p.id)).then(() => { toast(T('Проєкт видалено')); loadTeam(true); }).catch((e) => toast(cloud.errorText(e), true));
        }
        break;
      }
      case 'a-mode': auth.mode = el.dataset.v; auth.err = ''; auth.info = ''; keepAuthFields(render); break;
      case 'a-reset': {
        const email = (document.getElementById('a-email') || {}).value || '';
        if (!email.trim()) { auth.err = T('Введи e-mail, і ми надішлемо посилання для нового пароля.'); keepAuthFields(render); break; }
        authRun(async () => { await cloud.reset(email); auth.info = T('Лист для зміни пароля надіслано на ') + email.trim() + '.'; });
        break;
      }
      case 'photo-pick': pickPhoto(); break;
      case 'check-update': checkUpdate(); break;
      case 'update-reload': location.reload(); break;
      case 'pass-mail':
        if (me) cloud.reset(me.email).then(() => toast(T('Лист надіслано на {0}', me.email))).catch((e) => toast(cloud.errorText(e), true));
        break;
      case 'bell': ui.bell = true; renderBell(); break;
      case 'bell-close': if (ev.target === el || el.tagName === 'BUTTON') { ui.bell = false; renderBell(); } break;
      case 'req-ok': case 'req-no': {
        const id = el.dataset.uid, r = act === 'req-ok' ? 'worker' : 'blocked';
        const who = (requests.find((x) => x.id === id) || {});
        if (r === 'blocked' && !confirm(T('Відхилити доступ для {0}?', who.name || who.email || ''))) break;
        el.disabled = true;
        cloud.setRole(id, r).then(() => { team.roles[id] = r; toast(r === 'worker' ? T('Доступ підтверджено: {0}', who.name || who.email || '') : T('Доступ відхилено')); })
          .catch((e) => { el.disabled = false; toast(cloud.errorText(e), true); });
        break;
      }
      case 'install':
        if (installEvt) {
          const ev = installEvt; installEvt = null;
          ev.prompt();
        } else {
          alert(T('Браузер не дав кнопку встановлення. Відкрий меню браузера (⋮ або ⋯) і вибери «Встановити застосунок» або «Додати на головний екран». Найкраще працює в Chrome або Edge.'));
        }
        break;
      case 'photo-del':
        if (me && confirm(T('Прибрати фото профілю?'))) {
          cloud.setPhoto(me, '').then(() => { myPhoto = ''; render(); toast(T('Фото прибрано')); }).catch((e) => toast(cloud.errorText(e), true));
        }
        break;
      case 'logout':
        if (confirm(T('Вийти з профілю на цьому пристрої?'))) {
          try { localStorage.removeItem(keyFor()); } catch (e) { /* */ }
          cloud.logout().finally(() => location.reload());
        }
        break;
      case 'backup': download(`NGL-Salary-копія-${today()}.json`, JSON.stringify({ app: 'NGL-Salary', v: 1, ...db }, null, 2), 'application/json'); break;
      case 'import': document.getElementById('importFile').click(); break;
      case 'wipe':
        if (confirm(me ? T('Видалити всі записи й налаштування з профілю (на всіх пристроях)? Це не можна скасувати.') : T('Видалити всі записи й налаштування з цього пристрою? Це не можна скасувати.'))) { db = normalize(null); save(); render(); toast(T('Усе видалено')); }
        break;
    }
  });

  document.addEventListener('submit', (ev) => {
    const f = ev.target;
    if (f.dataset.form === 'pass') {
      ev.preventDefault();
      const cur = f.elements.cur.value, next = f.elements.next.value, next2 = f.elements.next2.value;
      if (next.length < 6) return toast(T('Пароль має бути щонайменше 6 символів.'), true);
      if (next !== next2) return toast(T('Нові паролі не збігаються.'), true);
      if (next === cur) return toast(T('Новий пароль такий самий, як поточний.'), true);
      const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
      cloud.changePassword(cur, next).then(() => { f.reset(); f.closest('details').open = false; toast(T('Пароль змінено')); })
        .catch((e) => toast(cloud.errorText(e), true)).finally(() => { btn.disabled = false; });
      return;
    }
    if (f.dataset.form === 'p-add') {
      ev.preventDefault();
      const name = f.elements.name.value.trim();
      if (!name) return toast(T('Впиши назву проєкту'), true);
      cloud.createProject(name, me).then(() => { toast(T('Проєкт створено')); loadTeam(true); }).catch((e) => toast(cloud.errorText(e), true));
      f.reset();
      return;
    }
    if (f.dataset.form === 'm-add') {
      ev.preventDefault();
      const email = f.elements.email.value.trim();
      const p = team.projects.find((x) => x.id === f.dataset.pid);
      if (!email || !p) return toast(T('Впиши e-mail працівника'), true);
      (async () => {
        const person = await cloud.findPerson(email);
        if (!person) return toast(T('Такої людини ще немає. Нехай один раз увійде в NGL-Salary з цим e-mail.'), true);
        const cur = team.members.find((m) => m.id === person.id);
        if (cur && cur.projectId === p.id) return toast(T('Ця людина вже в проєкті'), true);
        if (cur && !confirm(T('{0} зараз у проєкті «{1}». Перевести в «{2}»?', person.name || person.email, cur.projectName, p.name))) return;
        await cloud.addMember(person.id, p, person);
        toast(T('Працівника додано')); f.reset(); loadTeam(true);
      })().catch((e) => toast(e && e.code === 'permission-denied' ? T('Ця людина вже в проєкті іншого керівника. Перевести може адмін.') : cloud.errorText(e), true));
      return;
    }
    if (f.id !== 'authForm') return;
    ev.preventDefault();
    const v = (id) => (document.getElementById(id) || {}).value || '';
    const name = v('a-name'), email = v('a-email'), pass = v('a-pass');
    authRun(async () => {
      auth.remember = !!(document.getElementById('a-remember') || {}).checked;
      await cloud.remember(auth.remember);
      if (auth.mode !== 'register') return cloud.login(email, pass);
      await cloud.register(name, email, pass);
      // імʼя зʼявляється в акаунті вже після входу — оновлюємо профіль і картку для пошуку
      if (me && name.trim()) { me.name = name.trim(); cloud.savePerson(me); render(); }
    });
  });

  document.addEventListener('change', (ev) => {
    const t = ev.target;
    if (t.dataset.langSelect !== undefined) {
      const em = document.getElementById('a-email');
      if (em && em.value) sessionStorage.setItem('ngl-salary:email', em.value);
      I18N.set(t.value);
      return;
    }
    if (t.dataset.roleUid) {
      const id = t.dataset.roleUid, r = t.value;
      cloud.setRole(id, r).then(() => { team.roles[id] = r; toast(`${personName(id)}: ${ROLES[r]}`); }).catch((e) => { toast(cloud.errorText(e), true); render(); });
      return;
    }
    if (t.dataset.prof === 'name' && me) {
      me.name = t.value.trim();
      cloud.savePerson(me);
      cloud.rename(me.name).then(() => toast(T('Імʼя збережено'))).catch((e) => toast(cloud.errorText(e), true));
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
      if (!d || !Array.isArray(d.entries)) throw new Error(T('це не копія NGL-Salary'));
      const entries = d.entries.filter((e) => e && typeof e.date === 'string' && typeof e.start === 'string' && typeof e.end === 'string')
        .map((e) => ({ ...newEntry(e.date), ...e, id: String(e.id || uid()) }));
      if (!confirm(T('Замінити поточні дані копією? Записів у копії: {0}.', entries.length))) return;
      db = normalize({ settings: d.settings, entries });
      save(); render(); toast(T('Дані відновлено'));
    } catch (e) { toast(T('Не вдалося відкрити файл: ') + e.message, true); }
  });

  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { document.body.classList.remove('drawer'); if (ui.bell) { ui.bell = false; renderBell(); } if (ui.sheet) { ui.sheet = null; renderSheet(); } } });

  // ---------- Рендер ----------
  function render() {
    document.body.classList.toggle('signed-out', authState === 'out' || authState === 'wait');
    const main = document.getElementById('main');
    if (authState === 'wait') { document.getElementById('side').innerHTML = ''; main.innerHTML = `<div class="auth-wrap"><div class="spin" aria-label="${T('Завантаження')}"></div></div>`; return; }
    if (authState === 'out') { document.getElementById('side').innerHTML = ''; ui.sheet = null; renderSheet(); main.innerHTML = viewAuth(); return; }
    if (authState === 'in' && !isApproved()) {
      document.body.classList.add('signed-out');
      document.getElementById('side').innerHTML = ''; ui.sheet = null; ui.bell = false; renderSheet(); renderBell();
      main.innerHTML = role ? viewGate() : `<div class="auth-wrap"><div class="spin" aria-label="${T('Завантаження')}"></div></div>`;
      return;
    }
    renderNav();
    renderBell();
    if ((ui.view === 'team' || ui.view === 'worker') && !isStaff()) ui.view = 'home';
    if (ui.view === 'users' && role !== 'admin') ui.view = 'home';
    // дані команди скинуто (наприклад, змінилась роль) — довантажуємо, щоб не висіла крутилка
    if ((ui.view === 'team' || ui.view === 'users') && !team.loaded && !team.loading && !team.err) setTimeout(loadTeam);
    const V = { calendar: viewCalendar, settings: viewSettings, team: viewTeam, worker: viewWorker, users: viewUsers };
    // Те, що людина вже набрала у формах, не губиться при перемальовуванні
    const keyOf = (i) => { const f = i.closest('[data-form]'); return f ? f.dataset.form + '|' + (f.dataset.pid || '') + '|' + i.name : ''; };
    const typed = {}; let focusKey = '';
    main.querySelectorAll('[data-form] input').forEach((i) => { const k = keyOf(i); if (k && i.value) typed[k] = i.value; if (k && i === document.activeElement) focusKey = k; });
    const opened = [...main.querySelectorAll('details[data-keep][open]')].map((d) => d.dataset.keep);
    main.innerHTML = (V[ui.view] || viewHome)();
    opened.forEach((k) => { const d = main.querySelector(`details[data-keep="${k}"]`); if (d) d.open = true; });
    main.querySelectorAll('[data-form] input').forEach((i) => { const k = keyOf(i); if (typed[k] !== undefined) i.value = typed[k]; if (k && k === focusKey) i.focus(); });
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
        myPhoto = '';
        cloud.savePerson(me);
        cloud.readPerson(me.uid).then((p) => { if (p && p.photo && me && me.uid === u.uid) { myPhoto = p.photo; render(); } }).catch(() => {});
        cloud.watchRole(me.uid, (r) => {
          const ch = r !== role, was = role; role = r;
          if (isApproved() && !dataStarted) { dataStarted = true; startData(); }
          if (r === 'admin' && !reqUnsub) watchRequests();
          if (r !== 'admin' && reqUnsub) { reqUnsub(); reqUnsub = null; requests = []; }
          if (ch && (was === 'pending' || was === 'blocked') && isApproved() && !welcomed) { welcomed = true; toast(T('Доступ підтверджено. Ласкаво просимо!')); }
          if (ch) { team.loaded = false; team.loading = false; team.seq++; render(); } // старе завантаження (з іншою роллю) відкидаємо
        });
        db = load(keyFor());
        ui.view = 'home';
      }
      render();
    });
  }

  // Для адміна: стежимо за новими реєстраціями
  function watchRequests() {
    let known = null; const since = Date.now() - 5000;
    reqUnsub = cloud.watchRequests((people, roles) => {
      requests = people.filter((p) => !roles[p.id] || roles[p.id] === 'pending')
        .sort((x, y) => String(y.updatedAt && y.updatedAt.seconds || 0).localeCompare(String(x.updatedAt && x.updatedAt.seconds || 0), undefined, { numeric: true }));
      Object.assign(team.roles, roles);
      const ids = requests.map((p) => p.id);
      // спливне повідомлення лише про справді нові реєстрації (не про старі запити при вході)
      if (known) { const fresh = requests.filter((p) => !known.includes(p.id) && p.updatedAt && p.updatedAt.seconds * 1000 > since); if (fresh.length) toast(T('Новий запит на доступ: {0}', fresh[0].name || fresh[0].email)); }
      known = ids;
      // оновлюємо лише дзвіночок і панель — щоб не збити те, що адмін зараз вводить
      document.querySelectorAll('.bell-btn').forEach((b) => { b.outerHTML = bellBtn(); });
      renderBell();
      if (ui.view === 'users' && team.loaded && !document.activeElement.matches('input, select, textarea')) render();
    });
  }

  // Години людини з хмари — лише після підтвердження доступу
  function startData() {
        if (!me) return;
        cloud.watchMembership(me.uid, (m) => { membership = m; if (ui.view === 'settings') render(); });
        cloud.watch(me.uid, (remote, fromServer) => {
          // Порожня відповідь із кешу ще нічого не означає — чекаємо сервер, щоб не затерти дані в хмарі.
          if (!remote && !fromServer) return;
          if (!remote) {
            // Новий профіль: якщо на пристрої вже були записи без профілю — переносимо їх.
            const old = load(KEY);
            if (!db.entries.length && old.entries.length && !localStorage.getItem(KEY + ':moved')) {
              db = old; localStorage.setItem(KEY + ':moved', me.uid);
              toast(T('Записи з цього пристрою перенесено у профіль'));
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

  // ---------- Оновлення ----------
  function updBanner() {
    let el = document.getElementById('updBanner');
    if (upd.state !== 'loading' && upd.state !== 'ready') { if (el) el.remove(); if (ui.view === 'settings' && authState === 'in') render(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'updBanner'; el.className = 'upd'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    const pct = upd.total ? Math.round(upd.done / upd.total * 100) : 0;
    el.innerHTML = upd.state === 'ready'
      ? `<div class="upd-tx"><b>${T('Оновлення завантажено')}</b><small>${T('Версія')} ${esc(upd.version)}</small></div><button class="btn pri sm" data-act="update-reload">${T('Перезапустити')}</button>`
      : `<div class="upd-tx"><b>${T('Оновлення до версії {0}', esc(upd.version))}</b><small>${T('Завантажено {0} з {1} файлів', upd.done, upd.total)}</small><div class="upd-bar"><i style="width:${pct}%"></i></div></div><span class="upd-pct">${pct}%</span>`;
  }
  function checkUpdate() {
    if (!swReg) return toast(T('Оновлення працюють, коли застосунок відкрито з сайту.'), true);
    upd.state = 'checking'; upd.asked = true; render();
    swReg.update().then(() => {
      if (swReg.installing || swReg.waiting) return; // завантаження покаже смужку
      upd.state = 'latest'; render();
      toast(T('У тебе актуальна версія {0}', VERSION));
    }).catch(() => { upd.state = ''; render(); toast(T('Немає зʼєднання. Перевір інтернет.'), true); });
  }

  // Офлайн-робота (коли апка відкрита через http/https, а не як файл).
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; });
  window.addEventListener('appinstalled', () => { installEvt = null; toast(T('Застосунок встановлено')); if (ui.view === 'settings') render(); });
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    // нова версія застосунку — показуємо, скільки файлів завантажено, і один раз перезавантажуємо сторінку
    const hadSw = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if ((!hadSw && !upd.asked) || reloaded) return;
      if (ui.sheet) { upd.state = 'ready'; updBanner(); return; } // не губимо відкриту форму — перезапуск кнопкою
      reloaded = true; location.reload();
    });
    navigator.serviceWorker.addEventListener('message', (e) => {
      const d = e.data || {};
      if (d.type === 'update-progress' && (hadSw || upd.asked)) { upd.state = 'loading'; upd.done = d.done; upd.total = d.total; upd.version = d.version; updBanner(); }
      if (d.type === 'update-failed') { upd.state = ''; updBanner(); toast(T('Не вдалося завантажити оновлення. Спробуй пізніше.'), true); }
    });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((r) => { swReg = r; r.update(); }).catch(() => {});
  }
})();
