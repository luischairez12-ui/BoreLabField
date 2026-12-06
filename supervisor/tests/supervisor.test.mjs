import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { crewBoard, peopleHours, jobProgress, crewDay, weekStart, gearStatus, workDays, onClock } from '../web/js/summary.js';
import { applyChanges, emptyCrewData } from '../web/js/sync.js';
import { sampleCrews } from '../web/js/sample.js';
import { dayOf } from '../web/js/shared/util.js';

const ROOT = new URL('../../', import.meta.url).pathname;
const SUP = join(ROOT, 'supervisor/web');
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });

test('shared files are exact copies of the Field app files (run tools/sync-shared.mjs after changing them)', () => {
  for (const f of readdirSync(join(SUP, 'js/shared'))) {
    assert.equal(readFileSync(join(SUP, 'js/shared', f), 'utf8'), readFileSync(join(ROOT, 'web/js', f), 'utf8'), f + ' differs from web/js/' + f);
  }
  for (const f of ['vendor/firebase/firebase.js', 'vendor/leaflet/leaflet.js', 'app.css']) assert.equal(readFileSync(join(SUP, f), 'utf8'), readFileSync(join(ROOT, 'web', f), 'utf8'), f);
});

test('offline list in sw.js has every Supervisor file', () => {
  const sw = readFileSync(join(SUP, 'sw.js'), 'utf8');
  const listed = JSON.parse(sw.match(/const FILES = (\[[\s\S]*?\]);/)[1].replace(/'/g, '"').replace(/,\s*\]/, ']'));
  const onDisk = walk(SUP).map((p) => relative(SUP, p)).filter((f) => !/(^sw\.js$|LICENSE$|\.test\.)/.test(f)).sort();
  assert.deepEqual(listed.filter((f) => f !== './').sort(), onDisk);
});

test('Supervisor version matches in sw.js, version.js and build.gradle', () => {
  const gradle = readFileSync(join(ROOT, 'supervisor/build.gradle'), 'utf8').match(/versionName '([^']+)'/)[1];
  assert.equal(readFileSync(join(SUP, 'sw.js'), 'utf8').match(/VERSION = '([^']+)'/)[1], gradle);
  assert.equal(readFileSync(join(SUP, 'js/version.js'), 'utf8').match(/APP_VERSION = '([^']+)'/)[1], gradle);
});

test('every module the Supervisor imports exists', () => {
  for (const p of walk(join(SUP, 'js'))) {
    const src = readFileSync(p, 'utf8');
    for (const m of src.matchAll(/(?:import|from)\s*\(?\s*'(\.{1,2}\/[^']+)'/g)) {
      assert.ok(statSync(new URL(m[1], 'file://' + p).pathname).isFile(), relative(SUP, p) + ' imports missing ' + m[1]);
    }
  }
});

const NOW = new Date('2026-12-09T15:00:00');
const T = dayOf(NOW);
function crew() {
  const d = emptyCrewData();
  d.jobs = [{ id: 'j1', name: 'Oak St' }, { id: 'j2', name: 'Old job', archived: true }];
  d.shots = [
    { id: 's1', jobId: 'j1', name: 'Shot 01', feet: 200, status: 'done', completedAt: '2026-12-09T14:00:00' },
    { id: 's2', jobId: 'j1', name: 'Shot 02', feet: 300, status: 'done', completedAt: '2026-12-07T14:00:00' },
    { id: 's3', jobId: 'j1', name: 'Shot 03', feet: 100, status: 'drilling', startedAt: '2026-12-09T09:00:00', readings: [{ rod: 4 }, { rod: 7 }] },
    { id: 's4', jobId: 'j1', name: 'Shot 04', feet: 150, status: 'todo' },
    { id: 's5', jobId: 'j1', name: 'Shot 00', feet: 90, status: 'done', completedAt: '2026-11-30T14:00:00' },
  ];
  d.timeEntries = [
    { id: 't1', name: 'Mike', start: '2026-12-08T07:00:00', end: '2026-12-08T17:30:00', lunchMin: 30 }, // 10 h Tue
    { id: 't2', name: 'Mike', start: '2026-12-09T07:00:00', end: '', lunchMin: 0 }, // 8 h so far Wed
    { id: 't3', name: 'jose', start: '2026-12-07T06:00:00', end: '2026-12-08T06:30:00', lunchMin: 0 }, // 24.5 h: forgot to clock out
    { id: 't4', name: 'Jose', start: '2026-12-01T06:00:00', end: '2026-12-01T16:00:00', lunchMin: 0 }, // last week
  ];
  d.gear = [
    { id: 'g1', type: 'truck', name: 'F-550', miles: 81240, nextOilMiles: 81500 },
    { id: 'g2', type: 'equipment', name: 'JT20', hours: 1901, nextServiceHours: 1900 },
    { id: 'g3', type: 'pipe', name: 'Reel A' },
    { id: 'g4', type: 'truck', name: 'Sold truck', archived: true },
  ];
  d.breakdowns = [{ id: 'b1', gearId: 'g2', text: 'leak', at: '2026-12-08T10:00:00' }];
  return d;
}

test('crew board: feet today, this week (Mon-Sun), this hitch, job progress, drilling, on the clock, rigs', () => {
  const b = crewBoard(crew(), { today: T, rotation: { start: '2026-12-01', on: 17, off: 7 }, now: NOW });
  assert.equal(weekStart(T), '2026-12-07');
  assert.equal(b.today.feet, 200);
  assert.equal(b.week.feet, 500);
  assert.equal(b.hitch.feet, 500); // hitch started Dec 1; Nov 30 shot is outside
  assert.equal(b.hitchInfo.dayNum, 9);
  assert.equal(b.job.name, 'Oak St');
  assert.deepEqual([b.jobProgress.done, b.jobProgress.shots, b.jobProgress.feetDone, b.jobProgress.feetTotal], [3, 5, 590, 840]);
  assert.equal(b.drilling[0].rods, 7);
  assert.deepEqual(b.onClock.map((x) => x.name), ['Mike']);
  assert.deepEqual(b.rigs.trucks.map((g) => g.name), ['F-550']);
  assert.equal(b.rigs.trucks[0].status.level, 'warn');
  assert.equal(b.rigs.machines[0].status.text, 'Service due now');
  assert.equal(b.rigs.machines[0].breakdowns.length, 1);
});

test('hours per person: names merge regardless of case, 16 h+ clock-ins flagged, overtime per week', () => {
  const ph = peopleHours(crew(), '2026-12-07', T, { now: NOW });
  const mike = ph.find((p) => p.name === 'Mike'), jose = ph.find((p) => p.name.toLowerCase() === 'jose');
  assert.equal(mike.hours, 18);
  assert.equal(mike.open, true);
  assert.equal(mike.days, 2);
  assert.equal(jose.hours, 24.5);
  assert.equal(jose.long.length, 1);
  const lots = emptyCrewData();
  for (let i = 7; i <= 11; i++) lots.timeEntries.push({ name: 'A', start: '2026-12-' + String(i).padStart(2, '0') + 'T06:00:00', end: '2026-12-' + String(i).padStart(2, '0') + 'T17:00:00', lunchMin: 0 });
  assert.equal(peopleHours(lots, '2026-12-07', '2026-12-13', { now: NOW })[0].ot, 15);
});

test('a crew day lists what was done, started, worked and broke', () => {
  const d = crewDay(crew(), '2026-12-09', { now: NOW });
  assert.equal(d.feet, 200);
  assert.deepEqual(d.started.map((s) => s.name), ['Shot 03']);
  assert.equal(d.people[0].name, 'Mike');
  assert.equal(crewDay(crew(), '2026-12-08').breakdowns[0].gearName, 'JT20');
  assert.ok(workDays(crew()).has('2026-12-01'));
  assert.equal(onClock(crew(), new Date('2026-12-10T12:00:00')).length, 0); // open over 20 h is not "on the clock"
});

test('job progress and gear status', () => {
  assert.equal(jobProgress(crew(), 'j1').pct, 70);
  assert.equal(gearStatus({ type: 'truck', miles: 100, nextOilMiles: 2000 }).level, 'good');
  assert.equal(gearStatus({ type: 'pipe' }).text, '');
});

test('sync changes land in the crew records and track the last update', () => {
  const d = emptyCrewData();
  const at = Date.parse('2026-12-09T15:00:00Z');
  applyChanges(d, [
    { col: 'jobs', id: 'j1', json: JSON.stringify({ id: 'j1', name: 'A' }), at },
    { col: 'shots', id: 's1', json: JSON.stringify({ id: 's1', jobId: 'j1', feet: 10 }), at: at - 1000 },
    { col: 'tickets', id: 'j1', json: JSON.stringify('811-123'), at },
    { col: 'settings', id: 'x', json: '{}', at: at + 99999 }, // never shared: ignored, but still a sign of life
  ]);
  assert.equal(d.jobs[0].name, 'A');
  assert.equal(d.tickets.j1, '811-123');
  applyChanges(d, [{ col: 'shots', id: 's1', json: null, at }]);
  assert.equal(d.shots.length, 0);
  assert.ok(d.lastAt >= '2026-12-09T15:00:00.000Z');
});

test('sample crews have work this week, people on the clock and a drilling shot', () => {
  const [a, b] = sampleCrews(NOW);
  const ba = crewBoard(a.data, { today: T, rotation: { start: a.crew.hitchStart, on: 17, off: 7 }, now: NOW });
  assert.ok(ba.week.feet > 0);
  assert.equal(ba.onClock.length, 3);
  assert.equal(ba.drilling.length, 1);
  assert.ok(b.data.shots.every((s) => s.lat && s.lon));
  assert.ok(a.data.shots.find((s) => s.status === 'done').readings.length > 10);
});
