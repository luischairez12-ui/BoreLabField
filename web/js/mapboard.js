// The "live board" look of the map: status counts, search, and grouping pins that sit on top of
// each other into one numbered bubble. Pure (no Leaflet, no screen code), tested in Node.

import { kindName, statusName, lengthText } from './worktypes.js';


export const STATUSES = ['todo', 'drilling', 'done'];

// The board tiles, in order. Box and handhole tiles count both box/handhole jobs and the box/handhole
// markers dropped along a bore or trench, since on the ground they are the same thing.
export const GROUPS = [
  { key: 'bore', name: 'Bores', one: 'Bore' },
  { key: 'trench', name: 'Trench', one: 'Trench' },
  { key: 'plow', name: 'Plow', one: 'Plow' },
  { key: 'box', name: 'Boxes', one: 'Box' },
  { key: 'handhole', name: 'HH', one: 'HH' },
  { key: 'coupling', name: 'Couplings', one: 'Coupling' },
  { key: 'utility', name: 'Utilities', one: 'Utility' },
  { key: 'other', name: 'Other', one: 'Other' },
];
const UTILITY = new Set(['utility', 'gas', 'power', 'comm', 'water', 'sewer']);

/** Which tile a job item (shot/trench/box/handhole) or a map marker belongs to. */
export function groupOf(item, isMarker = false) {
  if (!isMarker) return ['trench', 'plow', 'box', 'handhole'].includes(item?.kind) ? item.kind : 'bore';
  const k = item?.kind;
  if (k === 'coupling' || k === 'box' || k === 'handhole') return k;
  return UTILITY.has(k) ? 'utility' : 'other';
}

/** Counts per tile, plus how many job items are done. Only tiles with something in them are returned. */
export function boardCounts(shots, markers) {
  const n = Object.fromEntries(GROUPS.map((g) => [g.key, 0]));
  for (const s of shots || []) n[groupOf(s)]++;
  for (const m of markers || []) n[groupOf(m, true)]++;
  const work = (shots || []).length, done = (shots || []).filter((s) => s.status === 'done').length;
  return { tiles: GROUPS.filter((g) => n[g.key] > 0).map((g) => ({ ...g, count: n[g.key] })), all: work + (markers || []).length, work, done };
}

/** Search box: every word typed must appear in the name, kind, address, notes, pipe or job name. */
export function matches(item, query, jobName = '') {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = [item.name, item.kind ? kindName(item) : 'bore shot', item.address, item.notes, item.pipeSize, jobName].filter(Boolean).join(' ').toLowerCase();
  return words.every((w) => hay.includes(w));
}

/** Second line of a board row: "Trench · In progress · 120 ft". */
export const rowLine = (s) => [kindName(s), statusName(s), lengthText(s)].filter(Boolean).join(' · ');

/**
 * Groups pins that would overlap on screen. `pts` are { x, y, ...anything } in screen pixels.
 * Each pin joins the first group whose centre is within `radius` px, so the result is stable
 * for the same input. Returns [{ x, y, items }] with x, y the average of its members.
 */
export function clusterPoints(pts, radius = 40) {
  const groups = [];
  for (const p of pts || []) {
    const g = groups.find((q) => Math.hypot(q.x - p.x, q.y - p.y) <= radius);
    if (g) { g.items.push(p); g.x = g.items.reduce((a, b) => a + b.x, 0) / g.items.length; g.y = g.items.reduce((a, b) => a + b.y, 0) / g.items.length; }
    else groups.push({ x: p.x, y: p.y, items: [p] });
  }
  return groups;
}

/** Status shown on a numbered bubble: done only when everything in it is done, in progress if anything is. */
export function groupStatus(items) {
  const st = (items || []).map((i) => i.status).filter(Boolean);
  if (st.length && st.every((s) => s === 'done')) return 'done';
  if (st.includes('drilling')) return 'drilling';
  return st.length ? 'todo' : 'none';
}

/** "0.3 mi" or "420 ft" for the dotted line from you to the picked item. */
export const distanceText = (feet) => (feet == null || !Number.isFinite(feet) ? '' : feet < 1000 ? Math.round(feet) + ' ft' : (feet / 5280).toFixed(feet < 52800 ? 1 : 0) + ' mi');
