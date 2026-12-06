// What the Supervisor app keeps on this phone: your name, the crews you follow (by crew code) with
// the rotation you set for each, and app settings. Crew data itself comes from crew sync (sync.js)
// and redline sheets live in IndexedDB (redline/sheets.js).

import { nowIso } from './shared/util.js';

const KEY = 'borelabs-supervisor-v1';

export const CREW_COLORS = ['#e46207', '#1e63c4', '#2d8a4e', '#8e44ad', '#c43f35', '#00897b', '#6d4c41', '#3949ab'];
export const COLOR_NAMES = ['Orange', 'Blue', 'Green', 'Purple', 'Red', 'Teal', 'Brown', 'Indigo'];

export const EMPTY = () => ({
  version: 1,
  settings: {
    side: 'right', tabTop: 45,
    myName: '', rodLengthFt: 10, otAfter: 40, mapLayer: 'street', sheetBackground: 'street',
    backup: { auto: true, lastAt: '', lastError: '', lastFileAt: '' },
  },
  // { code, label, color, hitchStart, hitchOn, hitchOff, addedAt, sample }
  crews: [],
});

let state = load();
const listeners = new Set();

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) { const s = JSON.parse(raw); if (s && s.version === 1) return normalize(s); }
  } catch (_) { /* start fresh */ }
  const fresh = EMPTY();
  persist(fresh);
  return fresh;
}

export function normalize(s) {
  const base = EMPTY();
  return { ...base, ...s, settings: { ...base.settings, ...(s.settings || {}), backup: { ...base.settings.backup, ...(s.settings?.backup || {}) } }, crews: Array.isArray(s.crews) ? s.crews : [] };
}

function persist(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); return true; } catch (_) { return false; } }

export const get = () => state;
export function update(fn) {
  fn(state);
  state.updatedAt = nowIso();
  persist(state);
  for (const l of listeners) l(state);
}
export const subscribe = (fn) => (listeners.add(fn), () => listeners.delete(fn));
export function replaceAll(next) { state = normalize(next); persist(state); for (const l of listeners) l(state); }

export const crewByCode = (code) => state.crews.find((c) => c.code === code) || null;
export const crewColor = (code) => crewByCode(code)?.color || CREW_COLORS[0];
export const nextColor = () => CREW_COLORS.find((c) => !state.crews.some((x) => x.color === c)) || CREW_COLORS[state.crews.length % CREW_COLORS.length];
/** The rotation you set for a crew, in the shape hitch.js wants, or null. */
export const rotationOf = (crew) => (crew?.hitchStart ? { start: crew.hitchStart, on: Number(crew.hitchOn) || 17, off: Number(crew.hitchOff) || 0 } : null);
