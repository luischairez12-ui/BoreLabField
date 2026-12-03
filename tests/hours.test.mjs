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
