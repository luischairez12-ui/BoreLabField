// Rotation (hitch) math: which day of the hitch it is, and hitch totals with a pay estimate.
// Pure functions, tested in Node. Days are 'YYYY-MM-DD' strings in local time.

import { dayOf } from './util.js';
import { myMinutesByDay } from './hours.js';
import { estimateTaxes } from './taxes.js';

const D = (s) => new Date(s + 'T12:00:00');
const addDays = (s, n) => { const d = D(s); d.setDate(d.getDate() + n); return dayOf(d); };
const diffDays = (a, b) => Math.round((D(b) - D(a)) / 864e5);

/**
 * Where `day` falls in the rotation that started on `start` (first day on), with `on` days on and `off` days off, repeating.
 * Returns { onHitch, dayNum, daysLeft, hitchStart, hitchEnd, nextStart, daysToNext }.
 */
export function hitchInfo(day, { start, on = 17, off = 0 } = {}) {
  if (!start || !/^\d{4}-\d{2}-\d{2}$/.test(start)) return null;
  on = Math.max(1, Math.round(Number(on) || 17)); off = Math.max(0, Math.round(Number(off) || 0));
  const cycle = on + off, n = diffDays(start, day);
  const k = Math.floor(n / cycle), pos = n - k * cycle;
  const hitchStart = addDays(start, k * cycle), hitchEnd = addDays(hitchStart, on - 1), nextStart = addDays(hitchStart, cycle);
  if (pos < on) return { onHitch: true, dayNum: pos + 1, on, daysLeft: on - pos - 1, hitchStart, hitchEnd, nextStart, daysToNext: diffDays(day, nextStart) };
  return { onHitch: false, dayNum: 0, on, daysLeft: 0, hitchStart, hitchEnd, nextStart, daysToNext: diffDays(day, nextStart) };
}

/** True when `day` is an on-day of the rotation. */
export const isOnDay = (day, rot) => !!hitchInfo(day, rot)?.onHitch;

/**
 * Totals for the days from..to (inclusive): your own hours (see ownEntries in hours.js), weekly overtime
 * (Monday to Sunday, over `otAfter` hours), feet drilled, receipts and a pay estimate.
 */
export function hitchTotals(state, from, to, { receipts = [], now = new Date(), today = dayOf(now), deviceId = '' } = {}) {
  const st = state.settings || {};
  // With crew sync every phone sees the whole crew's hours. Pay is figured on your own hours only.
  const byDay = myMinutesByDay(state.timeEntries || [], { myName: st.crewSync?.myName, deviceId: deviceId || st.deviceId }, now);
  const dayHours = Object.fromEntries(Object.entries(byDay).filter(([d]) => d >= from && d <= to).map(([d, m]) => [d, m / 60]));
  const weeks = {};
  for (const [d, h] of Object.entries(dayHours)) {
    const x = D(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
    weeks[dayOf(x)] = (weeks[dayOf(x)] || 0) + h;
  }
  const otAfter = Number(st.otAfter ?? 40);
  const hours = Object.values(dayHours).reduce((a, b) => a + b, 0);
  const ot = Object.values(weeks).reduce((a, w) => a + Math.max(0, w - otAfter), 0);
  const reg = hours - ot;
  const shots = (state.shots || []).filter((s) => s.status === 'done' && dayOf(s.completedAt) >= from && dayOf(s.completedAt) <= to);
  const feet = shots.reduce((a, s) => a + (Number(s.feet) || 0), 0);
  const spent = receipts.filter((r) => { const d = r.receiptDate || dayOf(r.addedAt); return d >= from && d <= to; }).reduce((a, r) => a + (Number(r.amount) || 0), 0);
  const daysSoFar = Math.max(0, Math.min(diffDays(from, today), diffDays(from, to)) + 1);
  const rate = Number(st.payRate) || 0, perDiem = Number(st.perDiem) || 0, mult = Number(st.otMultiplier ?? 1.5);
  const perDiemDays = st.perDiemWorkedOnly ? Object.keys(dayHours).length : daysSoFar;
  const pay = rate ? reg * rate + ot * rate * mult + perDiem * perDiemDays : null;
  // Take-home: taxes on the hourly pay only (per diem is normally not taxed). The year is figured
  // at this hitch's pace so far: pay per day so far x days on per hitch x hitches in a year.
  let taxes = null, takeHome = null;
  const wages = rate ? reg * rate + ot * rate * mult : 0;
  if (rate && st.taxFiling === 'single' && daysSoFar) {
    const on = Math.max(1, Number(st.hitchOn) || diffDays(from, to) + 1), cycle = on + Math.max(0, Number(st.hitchOff) || 0);
    const yearWages = wages / daysSoFar * on * (365 / cycle);
    taxes = estimateTaxes(wages, yearWages, { statePct: st.stateTaxPct });
    takeHome = Math.round((pay - taxes.total) * 100) / 100;
  }
  const r1 = (n) => Math.round(n * 10) / 10;
  return { from, to, hours: r1(hours), reg: r1(reg), ot: r1(ot), daysWorked: Object.keys(dayHours).length, daysSoFar, shots: shots.length, feet, spent: Math.round(spent * 100) / 100, perDiemDays, rate, otRate: Math.round(rate * mult * 100) / 100, perDiem, wages: Math.round(wages * 100) / 100, taxes, takeHome, pay: pay == null ? null : Math.round(pay * 100) / 100, shotList: shots };
}

/** Plain-text end-of-hitch summary for a text message. */
export function hitchText(t, { who = '', jobs = [] } = {}) {
  const fmtD = (s) => D(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const lines = ['Hitch ' + fmtD(t.from) + ' to ' + fmtD(t.to)];
  if (jobs.length) lines.push('Jobs: ' + jobs.join(', '));
  lines.push('Drilled: ' + t.shots + ' shot' + (t.shots === 1 ? '' : 's') + ', ' + t.feet + ' ft');
  lines.push('Hours: ' + t.hours + ' (' + t.reg + ' regular, ' + t.ot + ' overtime) over ' + t.daysWorked + ' days');
  if (t.spent) lines.push('Receipts: $' + t.spent.toFixed(2));
  if (who) lines.push('- ' + who);
  return lines.join('\n');
}
