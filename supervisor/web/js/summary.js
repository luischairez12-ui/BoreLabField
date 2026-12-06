// Supervisor numbers for one crew, figured from that crew's synced data. Pure functions, tested in Node.
// A crew's data has the same shape as the Field app's shared records:
//   { jobs, shots, markers, timeEntries, crew, gear, notes, breakdowns, tickets, lastAt }

import { dayOf, fmt } from './shared/util.js';
import { entryMinutes, LONG_SHIFT_MIN } from './shared/hours.js';
import { hitchInfo } from './shared/hitch.js';

const D = (s) => new Date(s + 'T12:00:00');
export const addDays = (s, n) => { const d = D(s); d.setDate(d.getDate() + n); return dayOf(d); };
/** Monday of the week that holds `day`. */
export const weekStart = (day) => { const d = D(day); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return dayOf(d); };
const inRange = (d, from, to) => !!d && d >= from && d <= to;
const arr = (v) => (Array.isArray(v) ? v : []);

/** Feet and shots finished between two days (inclusive). */
export function drilled(data, from, to) {
  const shots = arr(data.shots).filter((s) => s.status === 'done' && inRange(dayOf(s.completedAt), from, to));
  return { shots: shots.length, feet: shots.reduce((a, s) => a + (Number(s.feet) || 0), 0), list: shots };
}

/** Progress on one job: shots and feet done out of the total planned. */
export function jobProgress(data, jobId) {
  const shots = arr(data.shots).filter((s) => s.jobId === jobId);
  const done = shots.filter((s) => s.status === 'done');
  const feetTotal = shots.reduce((a, s) => a + (Number(s.feet) || 0), 0);
  const feetDone = done.reduce((a, s) => a + (Number(s.feet) || 0), 0);
  return {
    shots: shots.length, done: done.length, drilling: shots.filter((s) => s.status === 'drilling').length,
    feetDone, feetTotal, pct: feetTotal ? Math.round((feetDone / feetTotal) * 100) : 0,
    lastDone: done.map((s) => s.completedAt).filter(Boolean).sort().pop() || '',
  };
}

/** When anything last happened on a job (shots, markers, hours, notes). */
function jobActivity(data, jobId) {
  const at = [];
  for (const s of arr(data.shots)) if (s.jobId === jobId) at.push(s.completedAt, s.startedAt, s.createdAt, ...arr(s.readings).map((r) => r.at));
  for (const m of arr(data.markers)) if (m.jobId === jobId) at.push(m.at);
  for (const t of arr(data.timeEntries)) if (t.jobId === jobId) at.push(t.end || t.start);
  for (const n of arr(data.notes)) if (n.jobId === jobId) at.push(n.at);
  return at.filter(Boolean).sort().pop() || '';
}

/** Jobs that are not archived, most recently worked first. */
export function activeJobs(data) {
  return arr(data.jobs).filter((j) => !j.archived).map((j) => ({ ...j, lastAt: jobActivity(data, j.id) })).sort((a, b) => String(b.lastAt).localeCompare(String(a.lastAt)));
}

/** Truck and machine status, the same rules as the Field app's Gear screen. */
export function gearStatus(g) {
  if (g.type === 'truck' && Number(g.nextOilMiles) && Number(g.miles)) {
    const left = Number(g.nextOilMiles) - Number(g.miles);
    return left <= 0 ? { text: 'Oil change due now', level: 'bad' } : { text: 'Oil change in ' + fmt(left) + ' mi', level: left <= 500 ? 'warn' : 'good' };
  }
  if (g.type === 'equipment' && Number(g.nextServiceHours) && Number(g.hours)) {
    const left = Number(g.nextServiceHours) - Number(g.hours);
    return left <= 0 ? { text: 'Service due now', level: 'bad' } : { text: 'Service in ' + fmt(left) + ' hrs', level: left <= 25 ? 'warn' : 'good' };
  }
  return { text: '', level: 'good' };
}

/** The crew's trucks and machines (drills, vacs, excavators...), with breakdowns in the last 14 days. */
export function rigs(data, today) {
  const since = addDays(today, -13);
  const recent = (id) => arr(data.breakdowns).filter((b) => b.gearId === id && dayOf(b.at) >= since);
  const pick = (type) => arr(data.gear).filter((g) => g.type === type && !g.archived).map((g) => ({ ...g, status: gearStatus(g), breakdowns: recent(g.id) }));
  return { trucks: pick('truck'), machines: pick('equipment') };
}

/**
 * Hours per person between two days, from everyone's clock-ins. Weekly overtime is over `otAfter`
 * hours Monday to Sunday. Flags: on the clock now, and any single clock-in over 16 hours
 * (almost always a forgotten clock-out).
 */
export function peopleHours(data, from, to, { now = new Date(), otAfter = 40 } = {}) {
  const per = new Map();
  for (const t of arr(data.timeEntries)) {
    const d = dayOf(t.start);
    if (!inRange(d, from, to)) continue;
    const name = String(t.name || 'Crew').trim() || 'Crew';
    const k = name.toLowerCase();
    if (!per.has(k)) per.set(k, { name, minutes: 0, days: new Set(), weeks: {}, open: false, long: [] });
    const p = per.get(k), m = entryMinutes(t, now);
    p.minutes += m; p.days.add(d);
    const w = weekStart(d); p.weeks[w] = (p.weeks[w] || 0) + m;
    if (!t.end) p.open = true;
    if (m > LONG_SHIFT_MIN) p.long.push({ day: d, hours: Math.round(m / 6) / 10, open: !t.end });
  }
  const r1 = (n) => Math.round(n * 10) / 10;
  return [...per.values()].map((p) => {
    const ot = Object.values(p.weeks).reduce((a, w) => a + Math.max(0, w / 60 - otAfter), 0);
    return { name: p.name, hours: r1(p.minutes / 60), days: p.days.size, ot: r1(ot), open: p.open, long: p.long };
  }).sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name));
}

/** Who is clocked in right now (entries with no clock-out, started in the last 20 hours). */
export function onClock(data, now = new Date()) {
  const cut = now.getTime() - 20 * 3600e3;
  return arr(data.timeEntries).filter((t) => !t.end && Date.parse(t.start) >= cut).map((t) => ({ name: t.name || 'Crew', since: t.start })).sort((a, b) => a.since.localeCompare(b.since));
}

/** A shot being drilled right now, with how many rods have been logged. */
export function drillingNow(data) {
  return arr(data.shots).filter((s) => s.status === 'drilling').map((s) => ({ ...s, rods: arr(s.readings).reduce((m, r) => Math.max(m, Number(r.rod) || 0), 0) }));
}

/** Everything a crew did on one day. */
export function crewDay(data, day, { now = new Date() } = {}) {
  const jobName = (id) => arr(data.jobs).find((j) => j.id === id)?.name || '';
  const done = arr(data.shots).filter((s) => s.status === 'done' && dayOf(s.completedAt) === day);
  const started = arr(data.shots).filter((s) => dayOf(s.startedAt) === day && !done.includes(s));
  return {
    day,
    feet: done.reduce((a, s) => a + (Number(s.feet) || 0), 0),
    done: done.map((s) => ({ ...s, jobName: jobName(s.jobId) })),
    started: started.map((s) => ({ ...s, jobName: jobName(s.jobId) })),
    people: peopleHours(data, day, day, { now }),
    notes: arr(data.notes).filter((n) => n.day === day).map((n) => ({ ...n, jobName: jobName(n.jobId) })),
    breakdowns: arr(data.breakdowns).filter((b) => dayOf(b.at) === day).map((b) => ({ ...b, gearName: arr(data.gear).find((g) => g.id === b.gearId)?.name || 'Machine' })),
    markers: arr(data.markers).filter((m) => dayOf(m.at) === day).length,
  };
}

/** Days with any work saved (shots, hours, markers, notes, breakdowns). */
export function workDays(data) {
  const set = new Set();
  const add = (v) => { const d = dayOf(v); if (d) set.add(d); };
  arr(data.shots).forEach((s) => { add(s.completedAt); add(s.startedAt); });
  arr(data.timeEntries).forEach((t) => add(t.start));
  arr(data.markers).forEach((m) => add(m.at));
  arr(data.notes).forEach((n) => n.day && set.add(n.day));
  arr(data.breakdowns).forEach((b) => add(b.at));
  return set;
}

/**
 * The crew board card: footage today / this week / this hitch, the job they are on, who is on the clock,
 * rigs, rotation and when the crew's phones last synced.
 */
export function crewBoard(data, { today, rotation = null, now = new Date(), otAfter = 40 } = {}) {
  const wk = weekStart(today);
  const hitch = rotation ? hitchInfo(today, rotation) : null;
  const hitchFrom = hitch ? hitch.hitchStart : null; // off hitch: the hitch that just ended
  const hitchTo = hitch ? (hitch.onHitch ? today : hitch.hitchEnd) : null;
  const jobs = activeJobs(data);
  const job = jobs[0] || null;
  return {
    today: drilled(data, today, today),
    week: drilled(data, wk, today),
    hitch: hitch ? drilled(data, hitchFrom, hitchTo) : null,
    hitchInfo: hitch,
    job, jobProgress: job ? jobProgress(data, job.id) : null, jobs,
    onClock: onClock(data, now),
    drilling: drillingNow(data),
    rigs: rigs(data, today),
    weekHours: peopleHours(data, wk, today, { now, otAfter }),
    lastAt: data.lastAt || '',
  };
}

/** "5 min ago", "3 h ago", "Tue 4:12 PM". */
export function ago(iso, now = new Date()) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return 'never';
  const m = Math.round((now.getTime() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return m + ' min ago';
  if (m < 24 * 60) return Math.round(m / 60) + ' h ago';
  const d = new Date(t);
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}
