import test from 'node:test';
import assert from 'node:assert/strict';
import { hit, moved, simplify, snapAngle, cloudArcs, fitView, toSheet, pinchView, history, bounds, distanceTo } from '../web/js/redline/model.js';
import { imagesToPdf } from '../web/js/redline/pdf.js';
import { layoutPlan, scaleBar, labelEvery } from '../web/js/redline/asbuilt.js';

test('tapping near a mark finds the top-most one', () => {
  const marks = [
    { t: 'line', c: 'r', w: 4, a: [0, 0], b: [100, 0] },
    { t: 'pen', c: 'r', w: 4, pts: [[0, 50], [50, 50], [100, 60]] },
    { t: 'stamp', c: 'r', size: 20, at: [200, 200], s: 'HH' },
  ];
  assert.equal(hit(marks, [50, 3], 5), 0);
  assert.equal(hit(marks, [75, 55], 5), 1);
  assert.equal(hit(marks, [205, 195], 5), 2);
  assert.equal(hit(marks, [500, 500], 5), -1);
  assert.ok(distanceTo(marks[0], [50, 10]) === 10);
});

test('moving a mark moves every point', () => {
  assert.deepEqual(moved({ t: 'arrow', a: [1, 1], b: [2, 2] }, 10, 5), { t: 'arrow', a: [11, 6], b: [12, 7] });
  assert.deepEqual(moved({ t: 'text', at: [0, 0], s: 'x' }, 3, 4).at, [3, 4]);
  assert.deepEqual(bounds({ t: 'pen', pts: [[1, 2], [5, 9]] }), { x: 1, y: 2, w: 4, h: 7 });
});

test('pen strokes are thinned, lines snap level and square', () => {
  const pts = Array.from({ length: 100 }, (_, i) => [i * 0.2, 0]);
  const s = simplify(pts, 1.5);
  assert.ok(s.length < 20 && s.length >= 2);
  assert.deepEqual(s[s.length - 1], [19.8, 0]);
  const b = snapAngle([0, 0], [100, 3]);
  assert.ok(Math.abs(b[1]) < 1e-9 && Math.abs(b[0] - Math.hypot(100, 3)) < 1e-9);
  assert.deepEqual(snapAngle([0, 0], [100, 40]), [100, 40]); // 21.8 degrees is not near a 15-degree step: left alone
});

test('revision cloud bumps go all the way around', () => {
  const arcs = cloudArcs([0, 0], [100, 50], 10);
  assert.ok(arcs.length >= 14);
  assert.ok(arcs.some((a) => a.cy === 0) && arcs.some((a) => a.cy === 50) && arcs.some((a) => a.cx === 0) && arcs.some((a) => a.cx === 100));
});

test('fit, screen-to-sheet, and pinch zoom keep the point under the fingers', () => {
  const v = fitView(2000, 1000, 400, 800, 0);
  assert.equal(v.k, 0.2);
  assert.deepEqual(toSheet(v, 200, 400), [1000, 500]);
  const z = pinchView(v, [200, 400], 100, [200, 400], 200);
  assert.equal(z.k, 0.4);
  assert.deepEqual(toSheet(z, 200, 400), [1000, 500]);
});

test('undo and redo', () => {
  const h = history([]);
  h.set([1]); h.set([1, 2]);
  assert.deepEqual(h.undo(), [1]);
  assert.deepEqual(h.redo(), [1, 2]);
  h.undo(); h.set([1, 3]);
  assert.equal(h.canRedo(), false);
  assert.deepEqual(h.get(), [1, 3]);
});

test('PDF from a picture is a valid PDF with the right page size and offsets', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
  const pdf = imagesToPdf([{ jpeg, w: 1500, h: 900 }], { title: 'Oak (St) redline' });
  const text = Buffer.from(pdf).toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4'));
  assert.ok(text.trimEnd().endsWith('%%EOF'));
  assert.match(text, /\/MediaBox \[0 0 720 432\]/); // 150 dpi
  assert.match(text, /\/Title \(Oak \\\(St\\\) redline\)/);
  const xref = Number(text.match(/startxref\n(\d+)/)[1]);
  assert.equal(text.slice(xref, xref + 4), 'xref');
  const offs = [...text.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  offs.forEach((o, i) => assert.equal(text.slice(o, o + String(i + 1).length + 6), (i + 1) + ' 0 obj', 'object ' + (i + 1)));
  assert.ok(text.includes(Buffer.from(jpeg).toString('latin1')));
});

test('as-built layout: bore fits the box north-up with a sensible scale', () => {
  const pts = [{ lat: 26.7, lon: -81.4 }, { lat: 26.7, lon: -81.399 }]; // ~ 327 ft east-west
  const box = { x: 40, y: 140, w: 2120, h: 920 };
  const L = layoutPlan(pts, box);
  const [x0, y0] = L.place(26.7, -81.4), [x1, y1] = L.place(26.7, -81.399);
  for (const [x, y] of [[x0, y0], [x1, y1]]) { assert.ok(x > box.x && x < box.x + box.w); assert.ok(y > box.y && y < box.y + box.h); }
  assert.ok(x1 > x0 && Math.abs(y1 - y0) < 1);
  const ft = (x1 - x0) * L.ftPerPx;
  assert.ok(Math.abs(ft - 326) < 8, 'about 326 ft, got ' + ft);
  assert.ok(L.tiles.length > 0 && L.tiles.every((t) => t.z === L.z));
  const north = L.place(26.701, -81.4);
  assert.ok(north[1] < y0); // north is up
  assert.equal(layoutPlan([{ lat: '', lon: '' }], box), null);
  const one = layoutPlan([{ lat: 26.7, lon: -81.4 }], box); // a single point still gets a map around it
  assert.ok(one.ftPerPx > 0 && one.ftPerPx < 1);
});

test('scale bar picks round numbers and labels thin out on long bores', () => {
  assert.equal(scaleBar(0.25, 300).ft, 50) ;
  assert.equal(scaleBar(1, 300).ft, 250);
  assert.equal(labelEvery(10), 1);
  assert.equal(labelEvery(60, 18), 4);
});
