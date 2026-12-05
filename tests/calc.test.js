// Запуск: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../calc.js');

const S = { ...C.DEFAULT_SETTINGS };

test('звичайна денна зміна з перервою', () => {
  const e = { date: '2026-12-01', start: '09:00', end: '18:00', brk: 60 };
  assert.equal(C.workMinutes(e), 480);
  assert.equal(C.nightMinutes(e, S), 0);
});

test('зміна через північ рахує нічні години 22:00–06:00', () => {
  const e = { date: '2026-12-01', start: '20:00', end: '04:00', brk: 0 };
  assert.equal(C.workMinutes(e), 480);
  assert.equal(C.nightMinutes(e, S), 360); // 22:00–04:00
});

test('рання зміна ловить ранкові нічні години', () => {
  const e = { date: '2026-12-01', start: '04:30', end: '13:00', brk: 30 };
  assert.equal(C.nightMinutes(e, S), 90); // 04:30–06:00
});

test('нічних не більше, ніж відпрацьованих', () => {
  const e = { date: '2026-12-01', start: '23:00', end: '01:00', brk: 120 };
  assert.equal(C.workMinutes(e), 0);
  assert.equal(C.nightMinutes(e, S), 0);
});

test('переробка лише понад норму за місяць', () => {
  const entries = [];
  for (let d = 1; d <= 23; d++) entries.push({ date: `2026-12-${String(d).padStart(2, '0')}`, start: '08:00', end: '16:00', brk: 0 });
  const sum = C.monthSummary(entries, S, '2026-12'); // 184 год
  assert.equal(sum.workMin, 184 * 60);
  assert.equal(sum.overMin, 8 * 60);
  assert.equal(sum.pay.base, C.round2(184 * 3.85));
  assert.equal(sum.pay.over, C.round2(8 * 3.85 * 0.5));
});

test('строчки, тонаж і вихідні', () => {
  const st = { ...S, tonRate: 2, lineRate: '0,05' };
  const entries = [
    { date: '2026-12-05', start: '08:00', end: '12:00', brk: 0, lines: 900, tons: 1.9, bonus: 35 },
    { date: '2026-11-30', start: '08:00', end: '12:00', brk: 0, lines: 100 }
  ];
  const sum = C.monthSummary(entries, st, '2026-12');
  assert.equal(sum.entries.length, 1);
  assert.equal(sum.pay.lines, 45);
  assert.equal(sum.pay.tons, 3.8);
  assert.equal(sum.pay.weekend, 35);
  assert.equal(sum.weekendDays, 1);
  assert.equal(sum.pay.total, C.round2(4 * 3.85 + 45 + 3.8 + 35));
});

test('формати', () => {
  assert.equal(C.fmtHM(142.5 * 60), '142:30');
  assert.equal(C.fmtMoney(1234.5, 'UAH'), '1 234,50 ₴');
  assert.equal(C.num('3,85'), 3.85);
  assert.ok(C.isWeekend('2026-12-05'));
  assert.ok(!C.isWeekend('2026-12-04'));
});
