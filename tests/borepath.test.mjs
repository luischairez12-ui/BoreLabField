import test from 'node:test';
import assert from 'node:assert/strict';
import { pathPoints, profile, pathFeet, orderedReadings, deepest } from '../web/js/borepath.js';

const shot = {
  feet: 100, lat: 30, lon: -97, endLat: 30, endLon: -97 + 100 / 300000,
  readings: [
    { id: 'b', rod: 5, depthIn: 72, lat: 30, lon: -97 + 50 / 300000, at: '2026-11-29T15:00:00Z' },
    { id: 'a', rod: 2, depthIn: 48, lat: '', lon: '', at: '2026-11-29T16:00:00Z' },
  ],
};

test('readings are ordered by rod number', () => {
  assert.deepEqual(orderedReadings(shot).map((r) => r.id), ['a', 'b']);
});

test('path goes entry, readings with GPS, exit', () => {
  const p = pathPoints(shot);
  assert.deepEqual(p.map((x) => x.kind), ['entry', 'reading', 'exit']);
  assert.ok(pathFeet(shot) > 0);
});

test('profile uses rod length and closes at the exit', () => {
  const pr = profile(shot, 10);
  assert.deepEqual(pr.map((p) => [p.x, p.depthIn]), [[0, 0], [20, 48], [50, 72], [100, 0]]);
  assert.equal(deepest(pr), 72);
});

test('a shot with no readings still has a flat profile', () => {
  assert.equal(profile({ feet: 0 }).length, 1);
  assert.deepEqual(pathPoints({}), []);
});
