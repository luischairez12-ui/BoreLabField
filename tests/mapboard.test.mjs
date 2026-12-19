import test from 'node:test';
import assert from 'node:assert/strict';
import { groupOf, boardCounts, matches, clusterPoints, groupStatus, distanceText, rowLine } from '../web/js/mapboard.js';

const shots = [
  { name: 'Shot 01', status: 'done' },
  { name: 'Shot 02', status: 'drilling', pipeSize: '2"' },
  { name: 'Trench 1', kind: 'trench', status: 'todo', address: '25-104 Riverside' },
  { name: 'Box 1', kind: 'box', status: 'done', size: '24x36' },
  { name: 'Handhole 1', kind: 'handhole' },
];
const markers = [{ kind: 'coupling' }, { kind: 'coupling' }, { kind: 'box' }, { kind: 'gas' }, { kind: 'tie-in' }];

test('items and markers land on the right board tile', () => {
  assert.equal(groupOf(shots[0]), 'bore');
  assert.equal(groupOf({ kind: 'weird' }), 'bore');
  assert.equal(groupOf(shots[2]), 'trench');
  assert.equal(groupOf({ kind: 'box' }, true), 'box');
  assert.equal(groupOf({ kind: 'power' }, true), 'utility');
  assert.equal(groupOf({ kind: 'pedestal' }, true), 'other');
});

test('board counts only show tiles that have something, box jobs and box markers together', () => {
  const c = boardCounts(shots, markers);
  assert.deepEqual(c.tiles.map((t) => [t.key, t.count]), [['bore', 2], ['trench', 1], ['box', 2], ['handhole', 1], ['coupling', 2], ['utility', 1], ['other', 1]]);
  assert.equal(c.all, 10);
  assert.equal(c.work, 5);
  assert.equal(c.done, 2);
  assert.deepEqual(boardCounts([], []).tiles, []);
});

test('search needs every word, and looks at kind, address and job name', () => {
  assert.ok(matches(shots[2], 'riverside'));
  assert.ok(matches(shots[2], 'trench river'));
  assert.ok(!matches(shots[2], 'trench oak'));
  assert.ok(matches(shots[0], 'bore'));
  assert.ok(matches(shots[1], 'shot', ''));
  assert.ok(matches(shots[0], 'maple', 'Maple St job'));
  assert.ok(matches(shots[0], '   '));
});

test('pins close together become one bubble, far ones stay apart', () => {
  const g = clusterPoints([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 200, y: 0 }, { x: 20, y: 5 }], 38);
  assert.equal(g.length, 2);
  assert.equal(g[0].items.length, 3);
  assert.equal(g[0].x, 10);
  assert.equal(g[1].items.length, 1);
});

test('a bubble is done only when all of it is done', () => {
  assert.equal(groupStatus([{ status: 'done' }, { status: 'done' }]), 'done');
  assert.equal(groupStatus([{ status: 'done' }, { status: 'drilling' }]), 'drilling');
  assert.equal(groupStatus([{ status: 'done' }, { status: 'todo' }]), 'todo');
  assert.equal(groupStatus([{}, {}]), 'none');
});

test('distance and row text read plainly', () => {
  assert.equal(distanceText(420.4), '420 ft');
  assert.equal(distanceText(1584), '0.3 mi');
  assert.equal(distanceText(NaN), '');
  assert.equal(rowLine(shots[3]), 'Box · Done · 24x36');
  assert.equal(rowLine(shots[2]), 'Trench · To do · length not entered');
});

test('plows get their own board tile', () => {
  assert.equal(groupOf({ kind: 'plow' }), 'plow');
  const c = boardCounts([{ kind: 'plow' }, { kind: 'trench' }], []);
  assert.deepEqual(c.tiles.map((t) => t.key), ['trench', 'plow']);
});
