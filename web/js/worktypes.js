// The kinds of work a job can have: bore shots, trenches, plowing, boxes and handholes.
// They all live in state.shots so the map, calendar, crew sync and backups keep working;
// `kind` tells them apart (old records with no kind are bore shots). Pure, tested in Node.

import { dayOf, fmt, validLatLon } from './util.js';
import { pathFeet } from './borepath.js';

export const KINDS = {
  bore: { name: 'Bore shot', short: 'Shot', letter: 'S', linear: true },
  trench: { name: 'Trench', short: 'Trench', letter: 'T', linear: true, walked: true },
  // Plowing works like a trench: point A where the plow goes in, points along the way, point B at the end.
  plow: { name: 'Plow', short: 'Plow', letter: 'P', linear: true, walked: true },
  box: { name: 'Box', short: 'Box', letter: 'B', linear: false },
  handhole: { name: 'Handhole', short: 'Handhole', letter: 'H', linear: false },
};

export const kindOf = (s) => (s && KINDS[s.kind] ? s.kind : 'bore');
export const isBore = (s) => kindOf(s) === 'bore';
/** Trench or plow: walked from point A to point B, length typed when measured. */
export const isTrench = (s) => !!KINDS[kindOf(s)].walked;
export const isPlow = (s) => kindOf(s) === 'plow';
export const isLinear = (s) => KINDS[kindOf(s)].linear;
export const kindName = (s) => KINDS[kindOf(s)].name;

/** Words for the status buttons: bores are "Drilling", plows "Plowing", everything else "In progress". */
export const statusName = (s, status = s?.status) => ({ todo: 'To do', drilling: isBore(s) ? 'Drilling' : isPlow(s) ? 'Plowing' : 'In progress', done: 'Done' }[status] || status);

/** A typed-in length in feet, or 0 when none has been entered. */
export const feetOf = (s) => { const n = Number(s?.feet); return Number.isFinite(n) && n > 0 ? n : 0; };

/** Trench length measured from the GPS points (A, points along the way, B), rounded to the foot. */
export const gpsFeet = (s) => Math.round(pathFeet(s));

/** A trench that is finished but still waiting for its real measured length. */
export const needsLength = (s) => isTrench(s) && s.status === 'done' && !feetOf(s);

/** A trench that has been started but has no end point (point B) yet. */
export const trenchOpen = (s) => isTrench(s) && s.status !== 'done' && !validLatLon(s.endLat, s.endLon);

/** Length for lists and cards: "120 ft", "about 115 ft by GPS", or a box size. */
export function lengthText(s) {
  if (!isLinear(s)) return s?.size ? String(s.size) : '';
  const ft = feetOf(s);
  if (ft) return fmt(ft) + ' ft';
  if (isTrench(s)) { const g = gpsFeet(s); return g ? 'about ' + fmt(g) + ' ft by GPS' : 'length not entered'; }
  return fmt(0) + ' ft';
}

/** "Trench 1", "Plow 1"… counted per day (every job). Boxes and handholes are counted per job. */
export function nextName(shots, kind, { day = '', jobId = '' } = {}) {
  const k = KINDS[kind] ? kind : 'bore';
  const same = (shots || []).filter((s) => kindOf(s) === k);
  const pool = KINDS[k].walked ? same.filter((s) => dayOf(s.createdAt) === day) : same.filter((s) => !jobId || s.jobId === jobId);
  const label = k === 'bore' ? 'Shot' : KINDS[k].short;
  const taken = new Set(pool.map((s) => String(s.name).toLowerCase()));
  let n = pool.length + 1;
  const make = (i) => (k === 'bore' ? label + ' ' + String(i).padStart(2, '0') : label + ' ' + i);
  while (taken.has(make(n).toLowerCase())) n++;
  return make(n);
}

/** GPS coordinates the way you would read them over the phone or paste into Google Maps. */
export const coordText = (lat, lon) => (validLatLon(lat, lon) ? Number(lat).toFixed(6) + ', ' + Number(lon).toFixed(6) : '');

/** Map pin label: "#03" for shots, "T1" for Trench 1, "B2" for Box 2. */
export function pinLabel(s) {
  const k = kindOf(s);
  const name = String(s?.name || '');
  if (k === 'bore') return name.replace(/^shot\s*/i, '#').slice(0, 4);
  const num = name.match(/(\d+)\s*$/);
  return (KINDS[k].letter + (num ? num[1] : '')).slice(0, 4);
}
