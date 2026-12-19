import test from 'node:test';
import assert from 'node:assert/strict';
import { kindOf, nextName, lengthText, needsLength, trenchOpen, gpsFeet, pinLabel, coordText, statusName } from '../web/js/worktypes.js';
import { pathPoints } from '../web/js/borepath.js';
import { dayText } from '../web/js/report.js';

const day = '2026-12-16';
const at = day + 'T15:00:00';
// About 100 ft east, then another 100 ft east (1 degree of longitude at 30N is about 315,000 ft).
const step = 100 / 315000;
const trench = { id: 't', jobId: 'j', kind: 'trench', name: 'Trench 1', feet: '', lat: 30, lon: -97, endLat: 30, endLon: -97 + 2 * step, status: 'done', createdAt: at, completedAt: at,
  points: [{ id: 'p', at: at, lat: 30, lon: -97 + step, label: 'Box' }] };

test('old records with no kind are bore shots', () => {
  assert.equal(kindOf({}), 'bore');
  assert.equal(kindOf({ kind: 'nope' }), 'bore');
  assert.equal(kindOf(trench), 'trench');
});

test('trenches are named per day, boxes per job', () => {
  const shots = [trench, { kind: 'trench', name: 'Trench 1', createdAt: '2026-12-15T15:00:00' }, { kind: 'box', name: 'Box 1', jobId: 'j' }, { name: 'Shot 01', jobId: 'j' }];
  assert.equal(nextName(shots, 'trench', { day }), 'Trench 2');
  assert.equal(nextName(shots, 'trench', { day: '2026-12-17' }), 'Trench 1');
  assert.equal(nextName(shots, 'box', { jobId: 'j' }), 'Box 2');
  assert.equal(nextName(shots, 'handhole', { jobId: 'j' }), 'Handhole 1');
  assert.equal(nextName(shots, 'bore', { jobId: 'j' }), 'Shot 02');
});

test('trench path goes A, saved points, B and gives a GPS length', () => {
  assert.deepEqual(pathPoints(trench).map((p) => p.kind), ['entry', 'point', 'exit']);
  const g = gpsFeet(trench);
  assert.ok(g > 190 && g < 210, 'about 200 ft, got ' + g);
  assert.match(lengthText(trench), /^about \d+ ft by GPS$/);
});

test('a finished trench with no typed length needs one; typing it clears that', () => {
  assert.equal(needsLength(trench), true);
  assert.equal(needsLength({ ...trench, feet: 212 }), false);
  assert.equal(lengthText({ ...trench, feet: 212 }), '212 ft');
});

test('a trench is open until point B is saved', () => {
  assert.equal(trenchOpen({ ...trench, status: 'drilling', endLat: '', endLon: '' }), true);
  assert.equal(trenchOpen({ ...trench, status: 'drilling' }), false);
});

test('labels and coordinates', () => {
  assert.equal(pinLabel(trench), 'T1');
  assert.equal(pinLabel({ kind: 'box', name: 'Box 12' }), 'B12');
  assert.equal(pinLabel({ name: 'Shot 03' }), '#03');
  assert.equal(coordText(30.1234567, -97.7654321), '30.123457, -97.765432');
  assert.equal(coordText('', ''), '');
  assert.equal(statusName(trench, 'drilling'), 'In progress');
  assert.equal(statusName({}, 'drilling'), 'Drilling');
});

test('end-of-day text lists a trench without a typed length sensibly', () => {
  const state = { activeJobId: 'j', jobs: [{ id: 'j', name: 'Job' }], shots: [trench, { id: 'b', jobId: 'j', kind: 'box', name: 'Box 1', status: 'done', completedAt: at }], timeEntries: [], breakdowns: [], notes: [], gear: [] };
  const t = dayText(state, day);
  assert.match(t, /Trench 1 about \d+ ft by GPS/);
  assert.match(t, /Box 1(,|\))/);
});

test('plowing works like a trench: walked A to B, named per day, its own pin and status word', async () => {
  const { isTrench, isPlow, nextName, pinLabel, statusName, kindName, needsLength } = await import('../web/js/worktypes.js');
  const plow = { kind: 'plow', name: 'Plow 1', status: 'drilling', createdAt: at };
  assert.ok(isTrench(plow));
  assert.ok(isPlow(plow));
  assert.equal(kindName(plow), 'Plow');
  assert.equal(pinLabel(plow), 'P1');
  assert.equal(statusName(plow), 'Plowing');
  assert.equal(nextName([plow, trench], 'plow', { day }), 'Plow 2');
  assert.equal(nextName([plow], 'plow', { day: '2026-12-17' }), 'Plow 1');
  assert.ok(needsLength({ ...plow, status: 'done', feet: '' }));
});
