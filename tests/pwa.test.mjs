import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { reportHtml } from '../web/js/printreport.js';
import { jobReport } from '../web/js/report.js';
import { EMPTY } from '../web/js/migrate.js';

const WEB = new URL('../web/', import.meta.url).pathname;
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });

test('offline list in sw.js has every app file, and nothing missing', () => {
  const sw = readFileSync(join(WEB, 'sw.js'), 'utf8');
  const listed = JSON.parse(sw.match(/const FILES = (\[[\s\S]*?\]);/)[1].replace(/'/g, '"').replace(/,\s*\]/, ']'));
  const onDisk = walk(WEB).map((p) => relative(WEB, p)).filter((f) => !/(^sw\.js$|LICENSE$|\.test\.)/.test(f)).sort();
  assert.deepEqual(listed.filter((f) => f !== './').sort(), onDisk);
});

test('sw.js version matches the app version', () => {
  const sw = readFileSync(join(WEB, 'sw.js'), 'utf8');
  const gradle = readFileSync(new URL('../app/build.gradle', import.meta.url), 'utf8');
  assert.equal(sw.match(/VERSION = '([^']+)'/)[1], gradle.match(/versionName '([^']+)'/)[1]);
  assert.equal(readFileSync(join(WEB, 'js/version.js'), 'utf8').match(/APP_VERSION = '([^']+)'/)[1], gradle.match(/versionName '([^']+)'/)[1]);
});

test('manifest icons exist', () => {
  const m = JSON.parse(readFileSync(join(WEB, 'manifest.webmanifest'), 'utf8'));
  assert.equal(m.display, 'standalone');
  for (const i of m.icons) assert.ok(statSync(join(WEB, i.src)).size > 0, i.src);
});

test('printable report has the shots and escapes text', () => {
  const s = EMPTY();
  s.jobs.push({ id: 'j', name: 'Oak <St>' }); s.activeJobId = 'j';
  s.shots.push({ id: 'a', jobId: 'j', name: 'Shot 01', feet: 220, status: 'done', lat: 26.7, lon: -81.4, endLat: '', endLon: '', notes: '<b>gas</b>',
    readings: [{ id: 'r1', rod: 1, depthIn: 36, lat: 26.7, lon: -81.4, at: '2026-11-30T13:10:00Z' }] });
  const html = reportHtml(jobReport(s, 'j'));
  assert.match(html, /Bore report: Oak &lt;St&gt;/);
  assert.match(html, /Shot 01/);
  assert.match(html, /&lt;b&gt;gas&lt;\/b&gt;/);
  assert.match(html, /26\.700000/);
});
