// Where the app keeps its data on the phone, and the helpers screens use to read and change it.
// Records live in localStorage under KEY. Photos and receipts live in IndexedDB (see photos.js).
// On the very first start, data from the old app is copied in automatically. The old record is
// left untouched, so nothing is lost if anything goes wrong.

import { EMPTY, fromLegacy, defaultManuals } from './migrate.js';
import { uid, nowIso, dayOf, validLatLon } from './util.js';
import { KINDS, kindOf, lengthText, isTrench } from './worktypes.js';

const KEY = 'borelab-v2';
const LEGACY_KEY = 'borelab-field-v0.1';

let state = load();
// This phone's own id, so crew sync can tell whose clock-ins are whose. Never shared as a setting.
if (!state.settings.deviceId) { state.settings.deviceId = uid(); persist(state); }
export const deviceId = () => state.settings.deviceId;
const listeners = new Set();

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw);
      if (s && s.version === 2) return normalize(s);
    }
  } catch (_) { /* fall through to migration */ }
  let fresh;
  try {
    const old = JSON.parse(localStorage.getItem(LEGACY_KEY) || 'null');
    fresh = old && typeof old === 'object' ? importLegacy(old) : EMPTY();
  } catch (_) { fresh = EMPTY(); }
  if (!fresh.jobs.length) {
    const id = uid();
    fresh.jobs.push({ id, name: 'My first job', address: '', notes: '', archived: false, createdAt: nowIso() });
    fresh.activeJobId = id;
  }
  persist(fresh);
  return fresh;
}

/** Old app data in. If the old app was still showing its sample job, its sample shots are left out. */
function importLegacy(old) {
  const next = fromLegacy(old);
  if (old.demo === true) {
    const sample = new Set((Array.isArray(old.shots) ? old.shots : []).map((x) => x.id));
    next.shots = next.shots.filter((x) => !sample.has(x.id));
  }
  return next;
}

/** Copies the old app's data in again, for a phone where it was not picked up the first time. */
export function reimportLegacy() {
  let old = null;
  try { old = JSON.parse(localStorage.getItem(LEGACY_KEY) || 'null'); } catch (_) { /* none */ }
  if (!old || typeof old !== 'object') return null;
  const next = importLegacy(old);
  if (!next.jobs.length) return null;
  // keep anything already added in the new app
  const cur = state;
  const ids = (list) => new Set(list.map((x) => x.id));
  for (const k of ['jobs', 'shots', 'markers', 'timeEntries', 'crew', 'gear', 'contacts', 'notes', 'breakdowns']) {
    const have = ids(next[k]);
    next[k] = [...next[k], ...cur[k].filter((x) => !have.has(x.id) && !(k === 'jobs' && x.name === 'My first job' && !cur.shots.some((s) => s.jobId === x.id)))];
  }
  next.settings = { ...next.settings, side: cur.settings.side, tabTop: cur.settings.tabTop, backup: cur.settings.backup };
  if (cur.settings.shopAddress) next.settings.shopAddress = cur.settings.shopAddress;
  replaceAll(next);
  return { jobs: next.jobs.length, shots: next.shots.length };
}
export const hasLegacy = () => { try { return !!localStorage.getItem(LEGACY_KEY); } catch (_) { return false; } };

function normalize(s) {
  const base = EMPTY();
  const out = { ...base, ...s, settings: { ...base.settings, ...(s.settings || {}), backup: { ...base.settings.backup, ...(s.settings?.backup || {}) } } };
  if (!Array.isArray(out.manuals) || !out.manuals.length) out.manuals = defaultManuals();
  return out;
}

function persist(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); return true; } catch (_) { return false; }
}

export const get = () => state;
export function update(fn) {
  fn(state);
  state.updatedAt = nowIso();
  if (!persist(state)) console.warn('Could not save to phone storage');
  for (const l of listeners) l(state);
}
export const subscribe = (fn) => (listeners.add(fn), () => listeners.delete(fn));
export function replaceAll(next) { state = normalize(next); persist(state); for (const l of listeners) l(state); }

// ---------- convenience readers ----------
export const activeJob = () => state.jobs.find((j) => j.id === state.activeJobId) || state.jobs[0];
export const jobShots = (jobId = state.activeJobId) => state.shots.filter((s) => s.jobId === jobId);
export const shop = () => (validLatLon(state.settings.shopLat, state.settings.shopLon) ? { lat: Number(state.settings.shopLat), lon: Number(state.settings.shopLon) } : null);
export const crewName = (id) => state.crew.find((c) => c.id === id)?.name || '';

export function pipeOnTruck() {
  const by = {};
  for (const g of state.gear) if (g.type === 'pipe' && !g.archived && g.location === 'truck') by[g.size || 'No size set'] = (by[g.size || 'No size set'] || 0) + (Number(g.feet) || 0);
  return by;
}

/** Everything that happened on a calendar day, newest first. Photos/receipts are added by the caller. */
export function dayRecords(day) {
  const items = [];
  const jobName = (id) => state.jobs.find((j) => j.id === id)?.name || '';
  for (const s of state.shots) {
    const icon = KINDS[kindOf(s)].letter, len = lengthText(s) ? ' · ' + lengthText(s) : '';
    if (dayOf(s.completedAt) === day) items.push({ at: s.completedAt, icon, title: s.name + ' done' + len, sub: jobName(s.jobId) + (s.pipeSize ? ' · ' + s.pipeSize : ''), ref: { shot: s.id } });
    else if (dayOf(s.startedAt) === day) items.push({ at: s.startedAt, icon, title: s.name + ' started', sub: jobName(s.jobId) + (isTrench(s) && validLatLon(s.lat, s.lon) ? ' · point A ' + Number(s.lat).toFixed(6) + ', ' + Number(s.lon).toFixed(6) : ''), ref: { shot: s.id } });
    else if (dayOf(s.createdAt) === day) items.push({ at: s.createdAt, icon, title: s.name + ' added' + len, sub: jobName(s.jobId), ref: { shot: s.id } });
  }
  for (const m of state.markers) if (dayOf(m.at) === day) items.push({ at: m.at, icon: markerLetter(m.kind), title: markerName(m.kind) + (m.name ? ' · ' + m.name : ''), sub: jobName(m.jobId) + ' · saved by GPS', ref: { marker: m.id } });
  for (const n of state.notes) if (n.day === day) items.push({ at: n.at, icon: 'N', title: n.text, sub: jobName(n.jobId) });
  for (const b of state.breakdowns) if (dayOf(b.at) === day) items.push({ at: b.at, icon: '!', title: 'Breakdown · ' + (state.gear.find((g) => g.id === b.gearId)?.name || 'machine'), sub: b.text });
  const minutes = hoursOnDay(day);
  return { items: items.sort((a, b) => String(b.at).localeCompare(String(a.at))), hours: minutes / 60 };
}

export function hoursOnDay(day) {
  let total = 0;
  for (const t of state.timeEntries) {
    if (dayOf(t.start) !== day) continue;
    const end = t.end ? new Date(t.end) : new Date();
    total += Math.max(0, (end - new Date(t.start)) / 60000 - (Number(t.lunchMin) || 0));
  }
  return total;
}

export function activeDays() {
  const set = new Set();
  const add = (v) => { const d = dayOf(v); if (d) set.add(d); };
  state.shots.forEach((s) => { add(s.completedAt); add(s.startedAt); add(s.createdAt); });
  state.markers.forEach((m) => add(m.at));
  state.timeEntries.forEach((t) => add(t.start));
  state.notes.forEach((n) => set.add(n.day));
  state.breakdowns.forEach((b) => add(b.at));
  return set;
}

export const MARKERS = {
  coupling: { name: 'Coupling', letter: 'C' },
  box: { name: 'Box', letter: 'B' },
  handhole: { name: 'Handhole', letter: 'H' },
  'tie-in': { name: 'Tie-in', letter: 'T' },
  pedestal: { name: 'Pedestal', letter: 'P' },
  utility: { name: 'Utility crossing', letter: 'U', utility: true },
  gas: { name: 'Gas line', letter: 'G', utility: true, color: '#e0b400' },
  power: { name: 'Power line', letter: 'E', utility: true, color: '#d32f2f' },
  comm: { name: 'Fiber / phone / cable', letter: 'F', utility: true, color: '#ef6c00' },
  water: { name: 'Water line', letter: 'W', utility: true, color: '#1e63c4' },
  sewer: { name: 'Sewer / storm', letter: 'S', utility: true, color: '#2e7d32' },
  custom: { name: 'Marker', letter: '★' },
};
export const markerName = (k) => MARKERS[k]?.name || 'Marker';
export const markerLetter = (k) => MARKERS[k]?.letter || '★';
