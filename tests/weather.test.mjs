import test from 'node:test';
import assert from 'node:assert/strict';
import { hoursFor, rainDuring, rainWindows } from '../web/js/weather.js';

const day = '2026-11-30';
const fc = { hourly: {
  time: Array.from({ length: 24 }, (_, h) => day + 'T' + String(h).padStart(2, '0') + ':00').concat(['2026-12-01T00:00']),
  precipitation_probability: Array.from({ length: 25 }, (_, h) => (h >= 13 && h < 16 ? 70 : h === 9 ? 40 : 5)),
  precipitation: Array(25).fill(0),
} };

test('rain windows inside the work day', () => {
  const hrs = hoursFor(fc, day);
  assert.equal(hrs.length, 24);
  assert.deepEqual(rainWindows(hrs, 7 * 60, 15 * 60), [{ from: 13, to: 15, prob: 70 }]);
  assert.deepEqual(rainWindows(hrs, 7 * 60, 12 * 60), []);
  assert.equal(rainDuring(hrs, 9 * 60 + 30, 10 * 60).prob, 40);
  assert.equal(rainDuring(hrs, 14 * 60, 14 * 60 + 20).prob, 70);
});
