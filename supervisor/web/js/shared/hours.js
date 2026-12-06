// Hours math. Pure, tested in Node.
import { dayOf } from './util.js';

/** Lunch minutes to take off a shift, from Settings: autoLunch, lunchMin, lunchAfterHours. */
export function lunchFor(startIso, endIso, st = {}) {
  if (st.autoLunch === false) return 0;
  const hrs = (new Date(endIso) - new Date(startIso)) / 3600e3;
  const after = Number(st.lunchAfterHours ?? 4);
  return hrs > after ? Math.max(0, Number(st.lunchMin ?? 30) || 0) : 0;
}

/** Start and end ISO times from a day plus HH:MM times. An end before the start is the next morning. */
export function shiftTimes(day, startHHMM, endHHMM) {
  const start = new Date(day + 'T' + startHHMM + ':00');
  if (Number.isNaN(start.getTime())) return null;
  if (!endHHMM) return { start: start.toISOString(), end: '' };
  const end = new Date(day + 'T' + endHHMM + ':00');
  if (Number.isNaN(end.getTime())) return null;
  if (end <= start) end.setDate(end.getDate() + 1);
  return { start: start.toISOString(), end: end.toISOString() };
}

/** Pipe to pull for a shot: its length plus the extra per shot from Settings. */
export const pipeFor = (shot, allowance = 10) => Math.round((Number(shot?.feet) || 0) + (Number(allowance) || 0));

/** Minutes worked in one time entry, minus lunch. An entry still on the clock counts up to `now`. */
export const entryMinutes = (t, now = new Date()) => Math.max(0, ((t.end ? new Date(t.end) : now) - new Date(t.start)) / 60000 - (Number(t.lunchMin) || 0));

/** A single entry this long almost always means someone forgot to clock out. */
export const LONG_SHIFT_MIN = 16 * 60;

/**
 * Your own time entries. With crew sync every phone holds the whole crew's hours, so personal totals
 * (Hours screen, overtime, pay) must only count yours: entries under your crew name, plus "Me" entries
 * this phone made before a crew name was set. If none of the entries are yours (for example a crew
 * boss who only clocks the crew in), it falls back to the longest person each day, like before.
 */
export function ownEntries(all = [], { myName = '', deviceId = '' } = {}) {
  const me = String(myName || '').trim().toLowerCase();
  const isMine = (t) => {
    const n = String(t.name || 'Me').trim().toLowerCase();
    if (me && n === me) return true;
    return n === 'me' && t.crewId === 'me' && (!t.by || !deviceId || t.by === deviceId);
  };
  const own = all.filter(isMine);
  return own.length ? { entries: own, own: true } : { entries: all, own: false };
}

/** Your minutes on each day (keyed YYYY-MM-DD by the day the shift started). */
export function myMinutesByDay(all, who = {}, now = new Date()) {
  const { entries, own } = ownEntries(all, who);
  const per = {};
  for (const t of entries) {
    const d = dayOf(t.start);
    if (!d) continue;
    const k = own ? 'me' : t.name || 'Me';
    per[d] = per[d] || {};
    per[d][k] = (per[d][k] || 0) + entryMinutes(t, now);
  }
  return Object.fromEntries(Object.entries(per).map(([d, p]) => [d, Math.max(0, ...Object.values(p))]));
}
