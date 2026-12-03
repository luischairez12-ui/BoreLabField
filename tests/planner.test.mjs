import test from 'node:test';
import assert from 'node:assert/strict';
import { planDay, pipeCheck, driveMinutes, shotMinutes, DEFAULTS } from '../web/js/planner.js';

// Shop plus shots at known offsets. 0.01 deg latitude is about 0.69 miles.
const shop = { lat: 30.0, lon: -97.0 };
const shot = (id, feet, dLat, extra = {}) => ({ id, name: id, feet, lat: 30.0 + dLat, lon: -97.0, status: 'todo', ...extra });

test('everything fits on an easy day and the far shot goes first', () => {
  const shots = [shot('near', 100, 0.005), shot('far', 100, 0.05), shot('mid', 100, 0.02)];
  const p = planDay({ shots, shop, startMin: 7 * 60, finishMin: 17 * 60, goal: 'far' });
  assert.equal(p.ok, true);
  assert.deepEqual(p.order.map((s) => s.id), ['far', 'mid', 'near']);
  assert.equal(p.leftover.length, 0);
  assert.ok(p.end <= 17 * 60);
  assert.equal(p.steps.at(-1).kind, 'home');
});

test('finish-by time drops the shots that do not fit, keeping the most shots', () => {
  // Each 280 ft shot is 25 + 120 = 145 min. 7:00 to 12:00 is 300 min, so two fit at most.
  const shots = [shot('a', 280, 0.001), shot('b', 280, 0.002), shot('c', 280, 0.003), shot('d', 50, 0.004)];
  const p = planDay({ shots, shop, startMin: 7 * 60, finishMin: 12 * 60, goal: 'far' });
  assert.equal(p.ok, true);
  assert.ok(p.end <= 12 * 60, 'ends by finish time');
  assert.equal(p.order.length, 2, 'two shots fit');
  assert.equal(p.order.length + p.leftover.length, 4);
  // With one more hour, a third shot fits and it is the short one.
  const q = planDay({ shots, shop, startMin: 7 * 60, finishMin: 13 * 60, goal: 'far' });
  assert.equal(q.order.length, 3);
  assert.ok(q.order.some((s) => s.id === 'd'), 'short shot is added to get more shots done');
});

test('nothing fits gives ok=false', () => {
  const p = planDay({ shots: [shot('a', 2000, 0.01)], shop, startMin: 7 * 60, finishMin: 8 * 60 });
  assert.equal(p.ok, false);
  assert.equal(p.leftover.length, 1);
});

test('done shots are ignored', () => {
  const p = planDay({ shots: [shot('a', 100, 0.01, { status: 'done' }), shot('b', 100, 0.01)], shop, startMin: 420, finishMin: 900 });
  assert.deepEqual(p.order.map((s) => s.id), ['b']);
});

test('works with no shop and shots without GPS', () => {
  const shots = [{ id: 'x', name: 'x', feet: 100, lat: '', lon: '', status: 'todo' }, shot('y', 100, 0.01)];
  const p = planDay({ shots, shop: null, startMin: 420, finishMin: 900, goal: 'drive' });
  assert.equal(p.ok, true);
  assert.equal(p.usedShop, false);
  assert.equal(p.missingGps.length, 1);
});

test('least driving visits nearest first', () => {
  const shots = [shot('far', 50, 0.05), shot('near', 50, 0.001), shot('mid', 50, 0.02)];
  const p = planDay({ shots, shop, startMin: 420, finishMin: 1000, goal: 'drive' });
  assert.deepEqual(p.order.map((s) => s.id), ['near', 'mid', 'far']);
});

test('drive and drill time math', () => {
  const m = driveMinutes(shop, { lat: 30.0 + 1 / 69.05, lon: -97 }); // about 1 mile
  assert.ok(Math.abs(m - (1 * 1.3 / 25) * 60) < 0.3, 'about 3.1 minutes for one mile');
  assert.equal(shotMinutes({ feet: 140 }), DEFAULTS.setupMin + 60);
});

test('pipe check adds allowance per shot and flags shortages', () => {
  const r = pipeCheck([{ feet: 300, pipeSize: '2"' }, { feet: 100, pipeSize: '2"' }, { feet: 90, pipeSize: '1.25"' }], { '2"': 400, '1.25"': 300 }, 10);
  const two = r.find((x) => x.size === '2"');
  assert.equal(two.need, 420);
  assert.equal(two.short, 20);
  assert.equal(r.find((x) => x.size === '1.25"').short, 0);
});

test('large job (over 12 shots) still plans within time', () => {
  const shots = Array.from({ length: 20 }, (_, i) => shot('s' + i, 100, 0.001 * (i + 1)));
  const p = planDay({ shots, shop, startMin: 420, finishMin: 900 });
  assert.equal(p.ok, true);
  assert.ok(p.end <= 900);
  assert.ok(p.order.length > 3);
});

import { parseDepth, depthText } from '../web/js/util.js';
test('depth is read the way crews say it', () => {
  assert.equal(parseDepth('6'), 72);
  assert.equal(parseDepth('6.5'), 78);
  assert.equal(parseDepth("6'4"), 76);
  assert.equal(parseDepth('6\' 4"'), 76);
  assert.equal(parseDepth('6 4'), 76);
  assert.equal(parseDepth('6ft 4in'), 76);
  assert.equal(parseDepth('40"'), 40);
  assert.equal(parseDepth('abc'), null);
  assert.equal(parseDepth('6 14'), null);
  assert.equal(depthText(76), "6' 4\"");
});

import { loadList } from '../web/js/planner.js';
test('load list says which shop reels cover a pipe shortage', () => {
  const gear = [
    { type: 'pipe', size: '2"', feet: 300, location: 'truck' },
    { type: 'pipe', name: 'Reel B', size: '2"', feet: 500, location: 'shop' },
    { type: 'pipe', name: 'Reel C', size: '2"', feet: 200, location: 'shop' },
    { type: 'tool', name: 'Locator', location: 'shop' },
    { type: 'tool', name: 'Reamer', location: 'truck' },
  ];
  const r = loadList([{ feet: 400, pipeSize: '2"' }, { feet: 90, pipeSize: '2"' }], gear, 10);
  const two = r.pipe[0];
  assert.equal(two.need, 510);
  assert.equal(two.short, 210);
  assert.deepEqual(two.load.map((x) => x.name), ['Reel B']);
  assert.equal(two.stillShort, 0);
  assert.deepEqual(r.tools.map((t) => t.name), ['Locator']);
});
