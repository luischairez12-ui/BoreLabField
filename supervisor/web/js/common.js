// Small pieces several screens share.

import * as store from './store.js';
import * as sync from './sync.js';
import { hitchInfo } from './shared/hitch.js';
import { esc, fmt, timeOf, today } from './shared/util.js';
import { ago } from './summary.js';

export const crews = () => store.get().crews;
export const label = (code) => store.crewByCode(code)?.label || 'Crew';
export const dot = (code) => '<i class="cdot" style="--c:' + esc(store.crewColor(code)) + '"></i>';

/** "Day 9 of 17 · home in 8 days" or "Home · back in 3 days", or '' with no rotation set. */
export function rotationText(crew, day = today()) {
  const r = store.rotationOf(crew);
  if (!r) return '';
  const h = hitchInfo(day, r);
  if (!h) return '';
  if (h.onHitch) return 'Day ' + h.dayNum + ' of ' + h.on + (h.daysLeft ? ' · ' + h.daysLeft + ' day' + (h.daysLeft === 1 ? '' : 's') + ' left' : ' · last day');
  return 'Days off · back in ' + h.daysToNext + ' day' + (h.daysToNext === 1 ? '' : 's');
}

/** Sync state as a small pill. */
export function syncPill(code) {
  const c = store.crewByCode(code), st = sync.status(code), d = sync.data(code);
  if (c?.sample) return '<span class="pill warn">Sample</span>';
  if (st.status === 'removed') return '<span class="pill bad">Removed</span>';
  if (st.status === 'error') return '<span class="pill bad">Not syncing</span>';
  const when = d.lastAt ? 'Updated ' + ago(d.lastAt) : 'No updates yet';
  return '<span class="pill ' + (st.status === 'synced' ? 'good' : 'warn') + '">' + esc(st.status === 'offline' ? 'Offline · ' + when : when) + '</span>';
}

export const ft = (n) => fmt(n) + ' ft';
export const hrs = (n) => fmt(n, 1) + ' h';
export const since = (iso) => 'since ' + timeOf(iso);

/** Rotation editor for one crew. */
export async function editRotation(code, form, toast) {
  const c = store.crewByCode(code);
  const v = await form('Rotation for ' + c.label, [
    { id: 'hitchStart', label: 'First day of a hitch', type: 'date', value: c.hitchStart || '', hint: 'Any past or coming first day on. The rest repeats from it.' },
    { id: 'hitchOn', label: 'Days on', type: 'number', value: c.hitchOn ?? 17 },
    { id: 'hitchOff', label: 'Days off', type: 'number', value: c.hitchOff ?? 7 },
  ]);
  if (!v) return false;
  store.update((s) => { Object.assign(s.crews.find((x) => x.code === code), { hitchStart: v.hitchStart, hitchOn: Math.max(1, Number(v.hitchOn) || 17), hitchOff: Math.max(0, Number(v.hitchOff) || 0) }); });
  toast('Rotation saved.');
  return true;
}
