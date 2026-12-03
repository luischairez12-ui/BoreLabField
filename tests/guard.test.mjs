import test from 'node:test';
import assert from 'node:assert/strict';
import { nearUtilities, newWarnings } from '../web/js/guard.js';

const KINDS = { gas: { utility: true }, coupling: {} };
const base = { lat: 26.7, lon: -81.4 };
const north = (ft) => ({ lat: base.lat + ft / 364000, lon: base.lon }); // about 364,000 ft per degree of latitude
const markers = [
  { id: 'g', kind: 'gas', ...north(10) },
  { id: 'c', kind: 'coupling', ...north(2) },
];

test('only utilities, within range', () => {
  const n = nearUtilities(base, markers, KINDS, 15);
  assert.equal(n.length, 1); assert.equal(n[0].m.id, 'g');
  assert.ok(Math.abs(n[0].ft - 10) < 1);
  assert.equal(nearUtilities(base, markers, KINDS, 5).length, 0);
});

test('warns once until you walk away', () => {
  const w = new Set();
  assert.equal(newWarnings(base, markers, KINDS, 15, w).length, 1);
  assert.equal(newWarnings(base, markers, KINDS, 15, w).length, 0);
  assert.equal(newWarnings(north(-12), markers, KINDS, 15, w).length, 0); // 22 ft: outside 15 but inside 22.5, still quiet
  newWarnings(north(-30), markers, KINDS, 15, w); // 40 ft away: resets
  assert.equal(newWarnings(base, markers, KINDS, 15, w).length, 1);
});
