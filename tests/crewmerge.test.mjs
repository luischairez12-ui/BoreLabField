import test from 'node:test';
import assert from 'node:assert/strict';
import { localRecords, diff, applyRemote, untouchedStarterJob, keyOf, DEL, newCrewCode, cleanCode, showCode } from '../web/js/crewmerge.js';
import { EMPTY } from '../web/js/migrate.js';

const state = () => {
  const s = EMPTY();
  s.jobs.push({ id: 'j1', name: 'Oak St' });
  s.shots.push({ id: 's1', jobId: 'j1', name: 'Shot 1', feet: 200 });
  s.tickets.j1 = 'A123';
  s.settings.payRate = 40;
  return s;
};

test('shares records, keeps settings private', () => {
  const m = localRecords(state());
  assert.ok(m.has(keyOf('jobs', 'j1')));
  assert.ok(m.has(keyOf('shots', 's1')));
  assert.equal(m.get(keyOf('tickets', 'j1')).json, '"A123"');
  assert.ok(![...m.values()].some((r) => r.json.includes('payRate')));
});

test('diff sends only what changed, and deletions', () => {
  const s = state();
  const known = new Map([...localRecords(s)].map(([k, r]) => [k, r.json]));
  assert.deepEqual(diff(localRecords(s), known), { puts: [], dels: [] });
  s.shots[0].feet = 250;
  s.jobs = [];
  const d = diff(localRecords(s), known);
  assert.deepEqual(d.puts.map((p) => p.id), ['s1']);
  assert.deepEqual(d.dels.map((x) => [x.col, x.id]), [['jobs', 'j1']]);
  known.set(keyOf('jobs', 'j1'), DEL);
  assert.equal(diff(localRecords(s), known).dels.length, 0);
});

test('odd ids survive the round trip', () => {
  const s = EMPTY(); s.notes.push({ id: 'a/b.c~d', text: 'x' });
  const known = new Map([[keyOf('notes', 'a/b.c~d'), '{}']]);
  s.notes = [];
  const d = diff(localRecords(s), known);
  assert.deepEqual([d.dels[0].col, d.dels[0].id], ['notes', 'a/b.c~d']);
  assert.ok(!keyOf('notes', 'a/b.c~d').includes('/'));
});

test('applyRemote adds, replaces and removes', () => {
  const s = state();
  applyRemote(s, [
    { col: 'shots', id: 's1', json: JSON.stringify({ id: 's1', jobId: 'j1', name: 'Shot 1', feet: 300 }) },
    { col: 'markers', id: 'm1', json: JSON.stringify({ id: 'm1', kind: 'box' }) },
    { col: 'tickets', id: 'j1', json: null },
    { col: 'jobs', id: 'j1', json: null },
    { col: 'settings', id: 'x', json: '{"payRate":1}' },
  ]);
  assert.equal(s.shots[0].feet, 300);
  assert.equal(s.markers.length, 1);
  assert.equal(s.tickets.j1, undefined);
  assert.equal(s.jobs.length, 0);
  assert.equal(s.settings.payRate, 40);
});

test('starter job is only dropped when unused', () => {
  const s = EMPTY(); s.jobs.push({ id: 'x', name: 'My first job', address: '', notes: '' });
  assert.equal(untouchedStarterJob(s)?.id, 'x');
  s.shots.push({ id: 's', jobId: 'x' });
  assert.equal(untouchedStarterJob(s), null);
});

test('crew codes', () => {
  const c = newCrewCode();
  assert.match(c, /^[A-HJKMNP-Z2-9]{12}$/);
  assert.equal(cleanCode(showCode(c).toLowerCase()), c);
  assert.equal(showCode('ABCDEFGHJKMN'), 'ABCD-EFGH-JKMN');
});
