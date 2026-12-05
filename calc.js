// NGL-Salary — розрахунки (без інтерфейсу). Працює і в браузері (window.NGLCalc), і в Node (тести).
(function (root) {
  'use strict';

  const DEFAULT_SETTINGS = {
    currency: 'EUR',      // UAH | EUR | USD
    norm: 176,            // норма годин на місяць
    rate: 3.85,           // ставка за годину
    nightPct: 25,         // доплата за нічні години, %
    nightFrom: '22:00',
    nightTo: '06:00',
    overPct: 50,          // доплата за переробку, %
    overFrom: 176,        // переробка рахується понад стільки годин на місяць
    lineRate: 0.05,       // оплата за 1 строчку
    tonRate: 0,           // оплата за 1 тонну
    weekendTiers: [35, 50, 75, 100] // суми доплати за вихідний
  };

  const CURRENCIES = {
    UAH: { sym: '₴', name: 'Гривня' },
    EUR: { sym: '€', name: 'Євро' },
    USD: { sym: '$', name: 'Долар' }
  };

  const num = (v) => {
    const n = parseFloat(String(v ?? '').replace(',', '.').replace(/\s/g, ''));
    return Number.isFinite(n) ? n : 0;
  };

  const toMin = (hhmm) => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
    if (!m) return NaN;
    const h = +m[1], mi = +m[2];
    if (h > 24 || mi > 59) return NaN;
    return h * 60 + mi;
  };

  const fmtHM = (minutes) => {
    const m = Math.max(0, Math.round(minutes));
    return Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0');
  };

  const round2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;

  // Початок і кінець зміни у хвилинах від півночі дня зміни (кінець може бути наступного дня).
  function span(entry) {
    const s = toMin(entry.start);
    let e = toMin(entry.end);
    if (!Number.isFinite(s) || !Number.isFinite(e)) return null;
    if (e <= s) e += 1440;
    return { s, e };
  }

  // Відпрацьовані хвилини: тривалість мінус перерва.
  function workMinutes(entry) {
    const sp = span(entry);
    if (!sp) return 0;
    return Math.max(0, sp.e - sp.s - Math.max(0, num(entry.brk)));
  }

  // Нічні хвилини: перетин зміни з нічним вікном (вікно може переходити через північ).
  // Перерву вважаємо денною: нічних не може бути більше, ніж відпрацьованих.
  function nightMinutes(entry, settings) {
    const sp = span(entry);
    if (!sp) return 0;
    const nf = toMin(settings.nightFrom), nt = toMin(settings.nightTo);
    if (!Number.isFinite(nf) || !Number.isFinite(nt) || nf === nt) return 0;
    let total = 0;
    for (let d = -1; d <= 1; d++) {
      const ws = nf + 1440 * d;
      const we = (nt <= nf ? nt + 1440 : nt) + 1440 * d;
      total += Math.max(0, Math.min(sp.e, we) - Math.max(sp.s, ws));
    }
    return Math.min(total, workMinutes(entry));
  }

  const isWeekend = (dateStr) => {
    const d = new Date(dateStr + 'T12:00:00');
    const w = d.getDay();
    return w === 0 || w === 6;
  };

  // Підсумок за місяць. ym = 'YYYY-MM'.
  function monthSummary(entries, settingsIn, ym) {
    const st = { ...DEFAULT_SETTINGS, ...(settingsIn || {}) };
    const list = (entries || []).filter((e) => String(e.date || '').startsWith(ym));
    let work = 0, night = 0, lines = 0, tons = 0, weekendPay = 0, weekendDays = 0;
    const days = {};
    for (const e of list) {
      const w = workMinutes(e);
      work += w;
      night += nightMinutes(e, st);
      lines += Math.max(0, num(e.lines));
      tons += Math.max(0, num(e.tons));
      if (num(e.bonus) > 0) { weekendPay += num(e.bonus); weekendDays++; }
      days[e.date] = (days[e.date] || 0) + w;
    }
    const rate = num(st.rate);
    const hours = work / 60;
    const overHours = Math.max(0, hours - num(st.overFrom));
    const pay = {
      base: round2(hours * rate),
      night: round2((night / 60) * rate * num(st.nightPct) / 100),
      over: round2(overHours * rate * num(st.overPct) / 100),
      lines: round2(lines * num(st.lineRate)),
      tons: round2(tons * num(st.tonRate)),
      weekend: round2(weekendPay)
    };
    pay.total = round2(pay.base + pay.night + pay.over + pay.lines + pay.tons + pay.weekend);
    const workedDays = Object.keys(days).filter((k) => days[k] > 0).length;
    return {
      ym, entries: list, days, workedDays,
      workMin: work, nightMin: night, overMin: Math.round(overHours * 60),
      normMin: num(st.norm) * 60,
      lines, tons, weekendDays,
      avgMin: workedDays ? work / workedDays : 0,
      pay
    };
  }

  function fmtMoney(v, currency) {
    const c = CURRENCIES[currency] || CURRENCIES.EUR;
    const s = round2(v).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    return s + ' ' + c.sym;
  }

  const api = { DEFAULT_SETTINGS, CURRENCIES, num, toMin, fmtHM, round2, workMinutes, nightMinutes, isWeekend, monthSummary, fmtMoney };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NGLCalc = api;
})(typeof window !== 'undefined' ? window : globalThis);
