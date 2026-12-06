import test from 'node:test';
import assert from 'node:assert/strict';
import { lunchFor, shiftTimes, pipeFor } from '../web/js/hours.js';

test('auto lunch', () => {
  const st = { autoLunch: true, lunchMin: 45, lunchAfterHours: 4 };
  assert.equal(lunchFor('2026-11-30T12:00:00Z', '2026-11-30T21:00:00Z', st), 45);
  assert.equal(lunchFor('2026-11-30T12:00:00Z', '2026-11-30T15:00:00Z', st), 0);
  assert.equal(lunchFor('2026-11-30T12:00:00Z', '2026-11-30T21:00:00Z', { ...st, autoLunch: false }), 0);
  assert.equal(lunchFor('2026-11-30T12:00:00Z', '2026-11-30T21:00:00Z', {}), 30);
});

test('fixing times', () => {
  const t = shiftTimes('2026-11-30', '07:00', '15:30');
  assert.equal((new Date(t.end) - new Date(t.start)) / 3600e3, 8.5);
  const n = shiftTimes('2026-11-30', '20:00', '02:00');
  assert.equal((new Date(n.end) - new Date(n.start)) / 3600e3, 6);
  assert.equal(shiftTimes('2026-11-30', '07:00', '').end, '');
});

test('pipe adds the extra', () => {
  assert.equal(pipeFor({ feet: 250 }, 10), 260);
  assert.equal(pipeFor({ feet: 250 }), 260);
});

test('your hours ignore a crewmate who forgot to clock out', async () => {
  const { myMinutesByDay, ownEntries } = await import('../web/js/hours.js');
  const all = [
    { id: 'a', name: 'Luis', crewId: 'me', start: '2026-12-03T06:30:00', end: '2026-12-03T11:30:00', lunchMin: 0 },
    { id: 'b', name: 'Mike', crewId: 'c1', start: '2026-12-03T06:30:00', end: '2026-12-04T11:30:00', lunchMin: 0 },
  ];
  assert.equal(myMinutesByDay(all, { myName: 'luis' })['2026-12-03'], 300);
  assert.equal(ownEntries(all, { myName: 'Luis' }).entries.length, 1);
  // Old "Me" entries made on this phone before a crew name was set still count as yours.
  const old = [...all, { id: 'c', name: 'Me', crewId: 'me', by: 'phone1', start: '2026-12-01T07:00:00', end: '2026-12-01T15:00:00' }];
  assert.equal(myMinutesByDay(old, { myName: 'Luis', deviceId: 'phone1' })['2026-12-01'], 480);
  assert.equal(myMinutesByDay(old, { myName: 'Luis', deviceId: 'phone2' })['2026-12-01'], undefined);
  // Nobody under your name: falls back to the longest person per day, like before.
  assert.equal(myMinutesByDay(all, { myName: 'Sam' })['2026-12-03'], 29 * 60);
});
