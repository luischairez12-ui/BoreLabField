import test from 'node:test';
import assert from 'node:assert/strict';
import { hitchInfo, isOnDay, hitchTotals, hitchText } from '../web/js/hitch.js';

const rot = { start: '2026-11-21', on: 17, off: 7 };

test('day of hitch', () => {
  const a = hitchInfo('2026-11-29', rot);
  assert.equal(a.onHitch, true); assert.equal(a.dayNum, 9); assert.equal(a.daysLeft, 8);
  assert.equal(a.hitchEnd, '2026-12-07'); assert.equal(a.nextStart, '2026-12-15');
  const b = hitchInfo('2026-12-10', rot);
  assert.equal(b.onHitch, false); assert.equal(b.daysToNext, 5);
  assert.equal(hitchInfo('2026-12-15', rot).dayNum, 1);
  assert.equal(hitchInfo('2026-11-20', rot).onHitch, false); // day before start is in the off-days before it
  assert.equal(isOnDay('2026-12-07', rot), true); assert.equal(isOnDay('2026-12-08', rot), false);
  assert.equal(hitchInfo('2026-11-29', {}), null);
});

test('totals and pay', () => {
  const entries = [];
  // 6 days x 10 h in the week of Nov 23 (Mon) = 60 h, 20 OT
  for (let i = 0; i < 6; i++) { const d = 23 + i; entries.push({ name: 'Me', start: `2026-11-${d}T07:00:00`, end: `2026-11-${d}T17:30:00`, lunchMin: 30 }); }
  entries.push({ name: 'Jose', start: '2026-11-23T07:00:00', end: '2026-11-23T12:00:00', lunchMin: 0 }); // shorter, not counted
  const state = { settings: { payRate: 30, perDiem: 50, otAfter: 40, otMultiplier: 1.5 }, timeEntries: entries,
    shots: [{ status: 'done', completedAt: '2026-11-24T15:00:00', feet: 300 }, { status: 'done', completedAt: '2026-11-10T15:00:00', feet: 999 }] };
  const t = hitchTotals(state, '2026-11-21', '2026-12-07', { receipts: [{ amount: 40, receiptDate: '2026-11-25' }], today: '2026-11-29' });
  assert.equal(t.hours, 60); assert.equal(t.ot, 20); assert.equal(t.reg, 40);
  assert.equal(t.feet, 300); assert.equal(t.spent, 40);
  assert.equal(t.daysSoFar, 9);
  assert.equal(t.pay, 40 * 30 + 20 * 45 + 9 * 50);
  assert.match(hitchText(t), /60 \(40 regular, 20 overtime\) over 6 days/);
  assert.equal(hitchTotals({ ...state, settings: {} }, '2026-11-21', '2026-12-07').pay, null);
});

test('crew sync: pay counts only my own hours', async () => {
  const { hitchTotals } = await import('../web/js/hitch.js');
  const s = { settings: { crewSync: { myName: 'Mike' }, payRate: 20, otAfter: 40 }, shots: [], timeEntries: [
    { name: 'Luis', start: '2026-12-01T12:00:00', end: '2026-12-01T22:00:00', lunchMin: 0 },
    { name: 'Mike', start: '2026-12-01T12:00:00', end: '2026-12-01T18:00:00', lunchMin: 0 },
  ] };
  const t = hitchTotals(s, '2026-12-01', '2026-12-01', { now: new Date('2026-12-02T00:00:00') });
  assert.equal(t.hours, 6);
});

test('hitch card matches the Hours screen: "Me" days before a crew name was set still count, with overtime', async () => {
  const { hitchTotals } = await import('../web/js/hitch.js');
  const { myMinutesByDay } = await import('../web/js/hours.js');
  // Luis's week of Nov 30: Mon to Wed logged as "Me", then a crew name was set and Thu to Sat log as "Luis".
  const E = (name, d, s, e, l = 0) => ({ id: name + d, name, crewId: 'me', by: 'p1', start: `2026-${d}T${s}:00`, end: e ? `2026-${d}T${e}:00` : '', lunchMin: l });
  const entries = [E('Me', '11-30', '07:00', '21:00'), E('Me', '12-01', '07:00', '21:00'), E('Me', '12-02', '06:30', '17:30', 30),
    E('Luis', '12-03', '06:30', '11:30'), E('Luis', '12-04', '06:30', '17:30', 30), E('Luis', '12-05', '06:30', '13:30')];
  const st = { settings: { deviceId: 'p1', crewSync: { myName: 'Luis' }, payRate: 31, perDiem: 30 }, timeEntries: entries, shots: [] };
  const now = new Date('2026-12-05T14:00:00');
  const t = hitchTotals(st, '2026-11-30', '2026-12-16', { now, today: '2026-12-05' });
  const week = Object.values(myMinutesByDay(entries, { myName: 'Luis', deviceId: 'p1' }, now)).reduce((a, b) => a + b, 0) / 60;
  assert.equal(t.hours, 61); assert.equal(t.hours, week);
  assert.equal(t.ot, 21); assert.equal(t.reg, 40);
  assert.equal(t.otRate, 46.5);
  assert.equal(t.pay, 40 * 31 + 21 * 46.5 + 6 * 30);
});
