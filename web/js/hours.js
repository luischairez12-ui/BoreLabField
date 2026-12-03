// Hours math. Pure, tested in Node.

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
