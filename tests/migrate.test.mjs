import test from 'node:test';
import assert from 'node:assert/strict';
import { fromLegacy, EMPTY } from '../web/js/migrate.js';

const legacy = {
  version: 1, activeJobId: 'j1', jobName: 'Maple St', shopAddress: '12 Yard Rd', shopLat: '30.1', shopLon: '-97.2', allowance: 15,
  shots: [
    { id: 's1', name: 'Shot 01', feet: 175, lat: '30.2', lon: '-97.3', status: 'complete', completedAt: '2026-11-23T20:10:00Z', conduits: [{ size: '2"', quantity: 1 }], asbuiltEnd: { lat: 30.201, lon: -97.301 } },
    { id: 's2', name: 'Shot 02', feet: 90, lat: '', lon: '', status: 'planned', notes: 'gas at 4 ft' },
  ],
  crew: [{ id: 't1', jobId: 'j1', memberId: 'p1', name: 'Marco', start: '2026-11-23T13:00:00Z', end: '2026-11-23T23:00:00Z', lunch: 30 }],
  fieldPins: [{ id: 'm1', kind: 'coupling', lat: 30.2005, lon: -97.3005, occurredAt: '2026-11-23T20:25:00Z', notes: 'at exit' }, { id: 'bad', kind: 'box', lat: '', lon: '' }],
  jobs: [
    { id: 'j1', jobName: 'Maple St (snapshot)', shots: [], crew: [], fieldPins: [] },
    { id: 'j2', jobName: 'Oak Ridge', archived: true, shots: [{ id: 's9', name: 'Shot A', feet: 60, status: 'progress' }] },
  ],
  roster: [{ id: 'p1', name: 'Marco' }],
  equipment: [{ id: 'e1', name: 'F-550', type: 'Truck' }, { id: 'e2', name: 'JT20', type: 'Drill' }],
  reels: [{ id: 'r1', name: 'Reel A', size: '2"', remaining: 800, location: 'truck' }],
  safetyContactsV33: [{ id: 'c1', name: 'Gas co', phone: '555-0100', category: 'Utility' }],
};

test('old data maps across and nothing is lost', () => {
  const s = fromLegacy(legacy);
  assert.equal(s.version, 2);
  assert.deepEqual(s.legacy.data, legacy, 'full old record kept');
  assert.equal(s.settings.shopAddress, '12 Yard Rd');
  assert.equal(s.settings.shopLat, 30.1);
  assert.equal(s.settings.allowance, 15);
  assert.equal(s.activeJobId, 'j1');
  assert.equal(s.jobs.length, 2);
  // the active job's live shots come from the top level, not the stale snapshot
  const j1 = s.shots.filter((x) => x.jobId === 'j1');
  assert.equal(j1.length, 2);
  const s1 = j1.find((x) => x.id === 's1');
  assert.equal(s1.status, 'done');
  assert.equal(s1.pipeSize, '2"');
  assert.equal(s1.endLat, 30.201);
  assert.equal(s.shots.find((x) => x.id === 's9').status, 'drilling');
  assert.equal(s.markers.length, 1, 'marker without GPS skipped');
  assert.equal(s.markers[0].kind, 'coupling');
  assert.equal(s.timeEntries[0].lunchMin, 30);
  assert.equal(s.crew[0].name, 'Marco');
  assert.equal(s.gear.find((g) => g.id === 'e1').type, 'truck');
  assert.equal(s.gear.find((g) => g.id === 'e2').type, 'equipment');
  assert.equal(s.gear.find((g) => g.id === 'r1').feet, 800);
  assert.equal(s.contacts[0].phone, '555-0100');
});

test('empty or junk input gives a clean start', () => {
  assert.deepEqual(fromLegacy(null).shots, []);
  assert.equal(fromLegacy('nope').version, 2);
  assert.ok(EMPTY().manuals.length >= 1);
});
