// The path and depth profile of one bore, built from its entry, the locator readings
// taken along the way, and its exit. Pure functions, tested in Node.

import { validLatLon, feetBetween } from './util.js';

const gpsOf = (p) => (p && validLatLon(p.lat, p.lon) ? { lat: Number(p.lat), lon: Number(p.lon) } : null);

/** Readings in drilling order: by rod number when given, otherwise by the time they were taken. */
export function orderedReadings(shot) {
  const list = Array.isArray(shot?.readings) ? [...shot.readings] : [];
  return list.sort((a, b) => {
    const ra = Number(a.rod), rb = Number(b.rod);
    if (Number.isFinite(ra) && Number.isFinite(rb) && a.rod !== '' && b.rod !== '') return ra - rb;
    return String(a.at).localeCompare(String(b.at));
  });
}

/** Points saved along a trench (bends, boxes), in the order they were walked. */
export const trenchPoints = (shot) => (Array.isArray(shot?.points) ? [...shot.points] : []).sort((a, b) => String(a.at).localeCompare(String(b.at)));

/** GPS points from entry (trench point A), through readings and trench points, to exit (point B). */
export function pathPoints(shot) {
  const pts = [];
  const entry = gpsOf(shot), exit = gpsOf({ lat: shot?.endLat, lon: shot?.endLon });
  if (entry) pts.push({ ...entry, kind: 'entry' });
  for (const r of orderedReadings(shot)) { const g = gpsOf(r); if (g) pts.push({ ...g, kind: 'reading', reading: r }); }
  for (const p of trenchPoints(shot)) { const g = gpsOf(p); if (g) pts.push({ ...g, kind: 'point', point: p }); }
  if (exit) pts.push({ ...exit, kind: 'exit' });
  return pts;
}

/** Length of the walked path in feet (0 when fewer than two GPS points). */
export function pathFeet(shot) {
  const pts = pathPoints(shot);
  let ft = 0;
  for (let i = 1; i < pts.length; i++) ft += feetBetween(pts[i - 1], pts[i]);
  return ft;
}

/**
 * Depth profile points {x: feet from entry, depthIn}. Starts at the entry (depth 0) and ends at the
 * exit (depth 0) when the shot length is known. x comes from rod number times rod length when a
 * reading has a rod number, otherwise from the GPS distance walked from the entry.
 */
export function profile(shot, rodLengthFt = 10) {
  const out = [{ x: 0, depthIn: 0, label: 'Entry' }];
  const entry = gpsOf(shot);
  let prev = entry, walked = 0;
  for (const r of orderedReadings(shot)) {
    const g = gpsOf(r);
    if (g && prev) walked += feetBetween(prev, g);
    if (g) prev = g;
    if (r.depthIn == null || !Number.isFinite(Number(r.depthIn))) continue;
    const x = r.rod !== '' && Number.isFinite(Number(r.rod)) && Number(r.rod) > 0 ? Number(r.rod) * rodLengthFt : g && entry ? walked : null;
    if (x == null) continue;
    out.push({ x, depthIn: Number(r.depthIn), label: r.rod ? 'Rod ' + r.rod : '' });
  }
  const len = Number(shot?.feet) || 0;
  const last = out[out.length - 1].x;
  if (len > 0 && len >= last) out.push({ x: len, depthIn: 0, label: 'Exit' });
  return out.sort((a, b) => a.x - b.x);
}

export const deepest = (prof) => prof.reduce((m, p) => (p.depthIn > m ? p.depthIn : m), 0);
