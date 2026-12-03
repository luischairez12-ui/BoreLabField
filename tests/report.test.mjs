import test from 'node:test';
import assert from 'node:assert/strict';
import { dayText, smsLink, jobReport } from '../web/js/report.js';
import { EMPTY } from '../web/js/migrate.js';

function sample() {
  const s = EMPTY();
  s.jobs.push({ id: 'j', name: 'Oak St fiber' }); s.activeJobId = 'j';
  s.shots.push({ id: 'a', jobId: 'j', name: 'Shot 01', feet: 220, status: 'done', lat: 26.7, lon: -81.4, endLat: '', endLon: '', startedAt: '2026-11-30T13:00:00Z', completedAt: '2026-11-30T15:00:00Z', pipeSize: '2"',
    readings: [{ id: 'r1', rod: 1, depthIn: 36, lat: 26.7, lon: -81.4, at: '2026-11-30T13:10:00Z' }, { id: 'r2', rod: 2, depthIn: 54, lat: '', lon: '', at: '2026-11-30T13:20:00Z' }] });
  s.shots.push({ id: 'b', jobId: 'j', name: 'Shot 02', feet: 140, status: 'todo', lat: '', lon: '' });
  s.timeEntries.push({ id: 't', jobId: 'j', name: 'Luis', start: '2026-11-30T12:00:00Z', end: '2026-11-30T21:00:00Z', lunchMin: 30 });
  return s;
}

test('day text', () => {
  const t = dayText(sample(), '2026-11-30', { receipts: [{ amount: 64.5, receiptDate: '2026-11-30' }] });
  assert.match(t, /Oak St fiber/);
  assert.match(t, /Done: 1 shot, 220 ft \(Shot 01 220'\)/);
  assert.match(t, /Deepest: 4' 6"/);
  assert.match(t, /Hours: 8\.5/);
  assert.match(t, /Receipts: \$64\.50/);
  assert.match(t, /Left on job: 1 shots, 140 ft/);
  assert.equal(smsLink('(863) 555-0100', 'a b'), 'sms:8635550100?body=a%20b');
});

test('job report has the fields the PDF maker reads', () => {
  const r = jobReport(sample(), 'j', { photos: [{ jobId: 'j', shotId: 'a', dataUrl: 'data:image/jpeg;base64,xx', addedAt: '2026-11-30T14:00:00Z', lat: 26.7, lon: -81.4 }] });
  assert.equal(r.job, 'Oak St fiber');
  assert.equal(r.shots.length, 2);
  assert.equal(r.shots[0].rodCount, 2);
  assert.equal(r.shots[0].entryDepth, "3' 0\"");
  assert.equal(r.shots[0].exitDepth, "4' 6\"");
  assert.deepEqual(r.asbuilt.map((x) => x.kind), ['Entry', 'Rod 1']);
  assert.equal(r.asbuilt[1].depth, 3);
  assert.equal(r.crew[0].hours, 8.5);
  assert.equal(r.photos[0].shot, 'Shot 01');
  assert.equal(r.summary.photos, 1);
});
