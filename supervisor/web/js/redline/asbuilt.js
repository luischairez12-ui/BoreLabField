// One-tap as-built sheet: draws a crew's bore(s) from the GPS points and rod depths they saved in the
// Field app, on a street or satellite map, with a depth profile and a filled-in title block.
// The sheet opens in the redline editor so it can be marked up like any plan.
//
// The math (layoutPlan, scaleBar) is pure and tested in Node. renderAsBuilt() draws on a canvas.

import { pathPoints, profile, deepest } from '../shared/borepath.js';
import { SOURCES, tileUrl } from '../shared/tiles.js';
import { depthText, dayOf, validLatLon, feetBetween } from '../shared/util.js';

export const SHEET = { w: 2200, h: 1700 };
const TILE = 256;
const worldX = (lon, z) => ((lon + 180) / 360) * TILE * 2 ** z;
const worldY = (lat, z) => { const r = (lat * Math.PI) / 180; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * TILE * 2 ** z; };

/**
 * Fits GPS points into a box {x, y, w, h} on the sheet (north up). Returns the zoom z, the scale f
 * (sheet pixels per map pixel), a function to place a point, feet per sheet pixel and the map tiles to draw.
 */
export function layoutPlan(points, box, { maxZoom = 19, minSpanFt = 120, maxScale = 4 } = {}) {
  const pts = points.filter((p) => validLatLon(p.lat, p.lon));
  if (!pts.length) return null;
  let s = Math.min(...pts.map((p) => p.lat)), n = Math.max(...pts.map((p) => p.lat));
  let w = Math.min(...pts.map((p) => p.lon)), e = Math.max(...pts.map((p) => p.lon));
  // make sure a short bore still shows its surroundings
  const midLat = (s + n) / 2, ftLat = 364000, ftLon = 364000 * Math.cos((midLat * Math.PI) / 180);
  const padLat = Math.max(0, (minSpanFt / ftLat - (n - s)) / 2), padLon = Math.max(0, (minSpanFt / ftLon - (e - w)) / 2);
  s -= padLat; n += padLat; w -= padLon; e += padLon;
  const inner = { w: box.w * 0.86, h: box.h * 0.86 };
  let z = maxZoom;
  while (z > 1 && (worldX(e, z) - worldX(w, z) > inner.w || worldY(s, z) - worldY(n, z) > inner.h)) z--;
  const extW = Math.max(1, worldX(e, z) - worldX(w, z)), extH = Math.max(1, worldY(s, z) - worldY(n, z));
  const f = Math.min(maxScale, inner.w / extW, inner.h / extH);
  const cx = (worldX(w, z) + worldX(e, z)) / 2, cy = (worldY(n, z) + worldY(s, z)) / 2;
  const ox = cx - box.w / 2 / f, oy = cy - box.h / 2 / f; // world pixel at the box's top-left
  const place = (lat, lon) => [box.x + (worldX(lon, z) - ox) * f, box.y + (worldY(lat, z) - oy) * f];
  const mPerPx = (156543.03392 * Math.cos((midLat * Math.PI) / 180)) / 2 ** z;
  const ftPerPx = (mPerPx * 3.28084) / f;
  const tiles = [];
  const tx0 = Math.floor(ox / TILE), ty0 = Math.floor(oy / TILE), tx1 = Math.floor((ox + box.w / f) / TILE), ty1 = Math.floor((oy + box.h / f) / TILE);
  for (let x = tx0; x <= tx1; x++) for (let y = ty0; y <= ty1; y++) tiles.push({ z, x, y, dx: box.x + (x * TILE - ox) * f, dy: box.y + (y * TILE - oy) * f, size: TILE * f });
  return { z, f, place, ftPerPx, tiles };
}

/** A round scale-bar length (10, 20, 25, 50, 100 ft...) about `targetPx` long. */
export function scaleBar(ftPerPx, targetPx = 300) {
  const want = ftPerPx * targetPx;
  const nice = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000];
  const ft = nice.reduce((best, x) => (Math.abs(x - want) < Math.abs(best - want) ? x : best), nice[0]);
  return { ft, px: ft / ftPerPx };
}

/** Labels for readings: every reading when there are few, otherwise every Nth plus the deepest. */
export function labelEvery(count, max = 18) { return Math.max(1, Math.ceil(count / max)); }

async function loadTile(src, t) {
  const n = 2 ** t.z, x = ((t.x % n) + n) % n;
  if (t.y < 0 || t.y >= n) return null;
  const url = tileUrl(src, t.z, x, t.y);
  const get = async () => {
    if ('caches' in window) {
      try {
        const cache = await caches.open(src.cache);
        const hit = await cache.match(url);
        if (hit) return hit.blob();
        const res = await fetch(url, { mode: 'cors' });
        if (!res.ok) return null;
        cache.put(url, res.clone()).catch(() => {});
        return res.blob();
      } catch (_) { /* fall through */ }
    }
    const res = await fetch(url, { mode: 'cors' });
    return res.ok ? res.blob() : null;
  };
  try {
    const blob = await Promise.race([get(), new Promise((r) => setTimeout(() => r(null), 7000))]);
    if (!blob) return null;
    return await createImageBitmap(blob);
  } catch (_) { return null; }
}

const DISPLAY = '"Roboto Condensed", "Arial Narrow", Arial, sans-serif';
const font = (ctx, px, weight = 700) => { ctx.font = weight + ' ' + px + 'px ' + DISPLAY; };
function label(ctx, text, x, y, { size = 24, color = '#111', halo = true, align = 'left' } = {}) {
  font(ctx, size); ctx.textAlign = align; ctx.textBaseline = 'middle';
  if (halo) { ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(255,255,255,.92)'; ctx.lineJoin = 'round'; ctx.strokeText(text, x, y); }
  ctx.fillStyle = color; ctx.fillText(text, x, y);
}

const KIND = { gas: ['G', '#e0b400'], power: ['E', '#d32f2f'], comm: ['F', '#ef6c00'], water: ['W', '#1e63c4'], sewer: ['S', '#2e7d32'], utility: ['U', '#6a1b9a'], coupling: ['C', '#17212b'], box: ['B', '#17212b'], handhole: ['H', '#17212b'], 'tie-in': ['T', '#17212b'], pedestal: ['P', '#17212b'] };

/**
 * Draws the as-built sheet and returns the canvas.
 * opts: { shots, markers, jobName, jobAddress, crewLabel, drawnBy, rodLengthFt, background: 'street'|'satellite'|'none' }
 */
export async function renderAsBuilt(opts) {
  const { shots, markers = [], jobName = '', jobAddress = '', crewLabel = '', drawnBy = '', rodLengthFt = 10, background = 'street' } = opts;
  const W = SHEET.w, H = SHEET.h, M = 40;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);

  // header
  font(ctx, 44, 800); ctx.fillStyle = '#d81b1b'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  ctx.fillText('AS-BUILT REDLINE', M, 70);
  const head = [jobName, shots.length === 1 ? shots[0].name : shots.length + ' bores'].filter(Boolean).join(' · ');
  font(ctx, 34, 700); ctx.fillStyle = '#111'; ctx.fillText(head, M + 420, 70);
  font(ctx, 24, 500); ctx.textAlign = 'right'; ctx.fillStyle = '#444'; ctx.fillText(new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }), W - M, 70);
  ctx.fillStyle = '#111'; ctx.fillRect(M, 112, W - M * 2, 3);

  // plan view
  const box = { x: M, y: 140, w: W - M * 2, h: 920 };
  ctx.strokeStyle = '#111'; ctx.lineWidth = 3; ctx.strokeRect(box.x, box.y, box.w, box.h);
  const paths = shots.map((s) => ({ shot: s, pts: pathPoints(s) }));
  const all = paths.flatMap((p) => p.pts);
  const near = (m) => all.some((p) => feetBetween(p, m) < 250);
  const marks = markers.filter((m) => validLatLon(m.lat, m.lon) && near(m));
  const lay = layoutPlan([...all, ...marks], box);
  ctx.save(); ctx.beginPath(); ctx.rect(box.x, box.y, box.w, box.h); ctx.clip();
  let mapNote = '';
  if (!lay) {
    ctx.fillStyle = '#f4f4f4'; ctx.fillRect(box.x, box.y, box.w, box.h);
    label(ctx, 'No GPS points were saved for ' + (shots.length === 1 ? 'this shot' : 'these shots') + '. Draw the path by hand with the pen.', box.x + box.w / 2, box.y + box.h / 2, { size: 30, color: '#555', align: 'center' });
  } else {
    if (background !== 'none') {
      const src = SOURCES[background] || SOURCES.street;
      const imgs = await Promise.all(lay.tiles.map((t) => loadTile(src, t)));
      let got = 0;
      imgs.forEach((img, i) => { if (img) { got++; const t = lay.tiles[i]; ctx.drawImage(img, t.dx, t.dy, t.size + 0.5, t.size + 0.5); } });
      if (got) { ctx.fillStyle = 'rgba(255,255,255,' + (background === 'satellite' ? '0.12' : '0.35') + ')'; ctx.fillRect(box.x, box.y, box.w, box.h); mapNote = src.attribution; }
      else mapNote = 'Map not available offline: path drawn from GPS only';
    }
    if (!mapNote || mapNote.startsWith('Map not')) { // light grid so it still reads as a plan
      ctx.strokeStyle = '#e3e3e3'; ctx.lineWidth = 1;
      for (let x = box.x; x < box.x + box.w; x += 80) { ctx.beginPath(); ctx.moveTo(x, box.y); ctx.lineTo(x, box.y + box.h); ctx.stroke(); }
      for (let y = box.y; y < box.y + box.h; y += 80) { ctx.beginPath(); ctx.moveTo(box.x, y); ctx.lineTo(box.x + box.w, y); ctx.stroke(); }
    }
    // utilities and boxes
    for (const m of marks) {
      const [x, y] = lay.place(m.lat, m.lon), [letter, color] = KIND[m.kind] || ['★', '#17212b'];
      ctx.fillStyle = color; ctx.strokeStyle = '#fff'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(x, y, 20, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      label(ctx, letter, x, y + 1, { size: 22, color: '#fff', halo: false, align: 'center' });
      if (m.name) label(ctx, m.name, x + 28, y, { size: 22, color: '#111' });
    }
    // bores
    for (const { shot, pts } of paths) {
      if (!pts.length) continue;
      const xy = pts.map((p) => lay.place(p.lat, p.lon));
      ctx.strokeStyle = '#d81b1b'; ctx.lineWidth = 8; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); xy.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
      const readings = pts.filter((p) => p.kind === 'reading');
      const deep = Math.max(0, ...readings.map((p) => Number(p.reading.depthIn) || 0));
      let lastLab = null, deepDone = false;
      readings.forEach((p) => {
        const [x, y] = lay.place(p.lat, p.lon);
        ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fill();
        const r = p.reading, isDeep = !deepDone && Number(r.depthIn) === deep && deep > 0;
        // label only readings far enough apart on the sheet to read, plus the deepest
        const room = !lastLab || Math.hypot(x - lastLab[0], y - lastLab[1]) > 120;
        if (isDeep) deepDone = true;
        if (room || isDeep) { lastLab = [x, y]; label(ctx, (r.rod ? 'R' + r.rod + ' ' : '') + (r.depthIn != null ? depthText(Number(r.depthIn)) : ''), x + 10, y - 22, { size: isDeep ? 24 : 20, color: isDeep ? '#d81b1b' : '#111' }); }
      });
      const ends = [[pts[0], 'ENTRY'], pts.length > 1 && pts[pts.length - 1].kind === 'exit' ? [pts[pts.length - 1], 'EXIT'] : null].filter(Boolean);
      for (const [p, name] of ends) {
        const [x, y] = lay.place(p.lat, p.lon);
        ctx.fillStyle = name === 'ENTRY' ? '#1f8a3d' : '#1e63c4'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.rect(x - 14, y - 14, 28, 28); ctx.fill(); ctx.stroke();
        label(ctx, name + (shots.length > 1 ? ' ' + shot.name : ''), x + 22, y + 24, { size: 24, color: '#111' });
      }
      if (shots.length > 1) { const [x, y] = xy[Math.floor(xy.length / 2)]; label(ctx, shot.name + ' · ' + (Number(shot.feet) || 0) + "'", x + 12, y + 30, { size: 24, color: '#d81b1b' }); }
    }
    // north arrow and scale
    const nx = box.x + box.w - 70, ny = box.y + 80;
    ctx.fillStyle = '#111'; ctx.beginPath(); ctx.moveTo(nx, ny - 40); ctx.lineTo(nx + 18, ny + 14); ctx.lineTo(nx, ny + 4); ctx.lineTo(nx - 18, ny + 14); ctx.closePath(); ctx.fill();
    label(ctx, 'N', nx, ny + 38, { size: 28, align: 'center' });
    const sb = scaleBar(lay.ftPerPx), sx = box.x + 30, sy = box.y + box.h - 40;
    ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fillRect(sx - 12, sy - 40, sb.px + 120, 60);
    ctx.fillStyle = '#111'; ctx.fillRect(sx, sy - 6, sb.px, 12); ctx.fillStyle = '#fff'; ctx.fillRect(sx + sb.px / 2, sy - 3, sb.px / 2 - 3, 6);
    label(ctx, '0', sx, sy - 24, { size: 20, align: 'center', halo: false }); label(ctx, sb.ft + ' ft', sx + sb.px, sy - 24, { size: 20, align: 'center', halo: false });
  }
  ctx.restore();
  if (mapNote) { font(ctx, 16, 400); ctx.fillStyle = '#666'; ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic'; ctx.fillText(mapNote + ' · GPS from phones, can be off 10 to 30 ft', box.x + box.w, box.y + box.h + 22); }

  // depth profile (one shot) or bore table (several)
  const low = { x: M, y: 1100, w: 1380, h: 560 };
  ctx.strokeStyle = '#111'; ctx.lineWidth = 3; ctx.strokeRect(low.x, low.y, low.w, low.h);
  if (shots.length === 1) drawProfile(ctx, shots[0], rodLengthFt, low);
  else drawTable(ctx, shots, low);

  // title block
  const tb = { x: M + 1380 + 30, y: 1100, w: W - M * 2 - 1380 - 30, h: 560 };
  ctx.strokeRect(tb.x, tb.y, tb.w, tb.h);
  const s0 = shots.length === 1 ? shots[0] : null;
  const totalFt = shots.reduce((a, s) => a + (Number(s.feet) || 0), 0);
  const deepAll = Math.max(0, ...shots.map((s) => deepest(profile(s, rodLengthFt))));
  const drilledOn = [...new Set(shots.map((s) => dayOf(s.completedAt || s.startedAt)).filter(Boolean))].sort();
  const rows = [
    ['Job', jobName], ['Address', jobAddress || (s0?.address || '')], ['Crew', crewLabel],
    [s0 ? 'Shot' : 'Bores', s0 ? s0.name : shots.length + ' (' + shots.filter((s) => s.status === 'done').length + ' done)'],
    ['Length', totalFt + ' ft' + (s0?.pipeSize ? ' · ' + s0.pipeSize : '')], ['Deepest', deepAll ? depthText(deepAll) : 'not logged'],
    ['Drilled', drilledOn.length ? (drilledOn.length > 1 ? drilledOn[0] + ' to ' + drilledOn[drilledOn.length - 1] : drilledOn[0]) : 'not finished'],
    ['Drawn by', drawnBy], ['Sheet', 'Made ' + dayOf(new Date())],
  ];
  const rh = (tb.h - 20) / rows.length;
  rows.forEach(([k, v], i) => {
    const y = tb.y + 10 + i * rh + rh / 2;
    font(ctx, 20, 700); ctx.fillStyle = '#666'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(k.toUpperCase(), tb.x + 18, y);
    font(ctx, 28, 700); ctx.fillStyle = '#111';
    let t = String(v || ''); while (t.length > 3 && ctx.measureText(t).width > tb.w - 190) t = t.slice(0, -2);
    ctx.fillText(t !== String(v || '') ? t + '…' : t, tb.x + 170, y);
    if (i) { ctx.strokeStyle = '#ddd'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(tb.x + 10, tb.y + 10 + i * rh); ctx.lineTo(tb.x + tb.w - 10, tb.y + 10 + i * rh); ctx.stroke(); }
  });
  return c;
}

function drawProfile(ctx, shot, rodLengthFt, b) {
  const prof = profile(shot, rodLengthFt);
  label(ctx, 'DEPTH PROFILE', b.x + 20, b.y + 30, { size: 24, color: '#444', halo: false });
  if (prof.length < 2) { label(ctx, 'No rod depths logged for this shot.', b.x + b.w / 2, b.y + b.h / 2, { size: 26, color: '#777', align: 'center', halo: false }); return; }
  const len = Math.max(Number(shot.feet) || 0, ...prof.map((p) => p.x)), deep = Math.max(24, deepest(prof));
  const g = { x: b.x + 110, y: b.y + 80, w: b.w - 150, h: b.h - 150 };
  const X = (ft) => g.x + (ft / len) * g.w, Y = (inch) => g.y + (inch / (deep * 1.1)) * g.h;
  ctx.strokeStyle = '#2d8a4e'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(g.x, g.y); ctx.lineTo(g.x + g.w, g.y); ctx.stroke();
  label(ctx, 'GROUND', g.x + g.w, g.y - 16, { size: 18, color: '#2d8a4e', align: 'right', halo: false });
  // depth grid every foot (or 2 ft when deep)
  const stepIn = deep > 96 ? 24 : 12;
  ctx.strokeStyle = '#e5e5e5'; ctx.lineWidth = 1;
  for (let d = stepIn; d <= deep * 1.1; d += stepIn) { ctx.beginPath(); ctx.moveTo(g.x, Y(d)); ctx.lineTo(g.x + g.w, Y(d)); ctx.stroke(); label(ctx, d / 12 + " ft", g.x - 14, Y(d), { size: 18, color: '#666', align: 'right', halo: false }); }
  ctx.strokeStyle = '#d81b1b'; ctx.lineWidth = 6; ctx.lineJoin = 'round';
  ctx.beginPath(); prof.forEach((p, i) => (i ? ctx.lineTo(X(p.x), Y(p.depthIn)) : ctx.moveTo(X(p.x), Y(p.depthIn)))); ctx.stroke();
  const every = labelEvery(prof.length, 14), dmax = deepest(prof);
  prof.forEach((p, i) => {
    ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(X(p.x), Y(p.depthIn), 5, 0, Math.PI * 2); ctx.fill();
    if (p.depthIn && (i % every === 0 || p.depthIn === dmax)) label(ctx, depthText(p.depthIn), X(p.x), Y(p.depthIn) + 26, { size: p.depthIn === dmax ? 22 : 18, color: p.depthIn === dmax ? '#d81b1b' : '#111', align: 'center' });
  });
  // feet along the bore
  const step = len > 600 ? 100 : len > 250 ? 50 : 25;
  for (let ft = 0; ft <= len; ft += step) label(ctx, ft + "'", X(ft), g.y + g.h + 30, { size: 18, color: '#666', align: 'center', halo: false });
  label(ctx, 'Feet from entry (rod ' + rodLengthFt + ' ft)', g.x + g.w / 2, g.y + g.h + 58, { size: 18, color: '#666', align: 'center', halo: false });
}

function drawTable(ctx, shots, b) {
  label(ctx, 'BORES', b.x + 20, b.y + 30, { size: 24, color: '#444', halo: false });
  const cols = [['Shot', 0], ['Feet', 300], ['Pipe', 450], ['Deepest', 620], ['Rods', 820], ['Status', 950], ['Done', 1130]];
  const rowH = 40, maxRows = Math.floor((b.h - 90) / rowH) - 1;
  cols.forEach(([h, x]) => label(ctx, h.toUpperCase(), b.x + 20 + x, b.y + 75, { size: 18, color: '#666', halo: false }));
  shots.slice(0, maxRows).forEach((s, i) => {
    const y = b.y + 75 + (i + 1) * rowH, rods = (s.readings || []).length, d = Math.max(0, ...(s.readings || []).map((r) => Number(r.depthIn) || 0));
    const vals = [s.name, (Number(s.feet) || 0) + "'", s.pipeSize || '', d ? depthText(d) : '', String(rods || ''), s.status === 'done' ? 'Done' : s.status === 'drilling' ? 'Drilling' : 'Not started', dayOf(s.completedAt)];
    vals.forEach((v, k) => label(ctx, String(v), b.x + 20 + cols[k][1], y, { size: 22, color: '#111', halo: false }));
  });
  if (shots.length > maxRows) label(ctx, '+ ' + (shots.length - maxRows) + ' more', b.x + 20, b.y + b.h - 20, { size: 20, color: '#666', halo: false });
}
