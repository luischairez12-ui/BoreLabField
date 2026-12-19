// End-of-day text and end-of-job report contents. Pure functions over the saved data, tested in Node.

import { dayOf, timeOf, depthText } from './util.js';
import { isBore, isTrench, isLinear, kindName, lengthText } from './worktypes.js';
import { trenchPoints } from './borepath.js';

const hoursOf = (t, now = new Date()) => Math.max(0, ((t.end ? new Date(t.end) : now) - new Date(t.start)) / 60000 - (Number(t.lunchMin) || 0)) / 60;
const r1 = (n) => Math.round(n * 10) / 10;

/** Short plain-text summary of one day for a text message. */
export function dayText(state, day, { receipts = [], who = '' } = {}) {
  const job = state.jobs.find((j) => j.id === state.activeJobId);
  const shots = state.shots.filter((s) => s.jobId === state.activeJobId);
  const done = shots.filter((s) => dayOf(s.completedAt) === day);
  const drilling = shots.filter((s) => s.status === 'drilling' && dayOf(s.completedAt) !== day);
  const feet = done.reduce((a, s) => a + (Number(s.feet) || 0), 0);
  const entries = state.timeEntries.filter((t) => dayOf(t.start) === day);
  const people = new Map();
  for (const t of entries) people.set(t.name || 'Crew', (people.get(t.name || 'Crew') || 0) + hoursOf(t));
  const left = shots.filter((s) => s.status !== 'done');
  const leftFt = left.reduce((a, s) => a + (Number(s.feet) || 0), 0);
  const lines = [];
  lines.push((job?.name || 'Job') + ' · ' + new Date(day + 'T12:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }));
  lines.push(done.length ? 'Done: ' + done.length + ' shot' + (done.length > 1 ? 's' : '') + ', ' + feet + ' ft (' + done.map((s) => s.name + (isLinear(s) ? ' ' + (Number(s.feet) > 0 ? s.feet + "'" : lengthText(s)) : '')).join(', ') + ')' : 'No shots finished today.');
  if (drilling.length) lines.push('In progress: ' + drilling.map((s) => s.name).join(', '));
  const deep = done.flatMap((s) => (s.readings || []).map((r) => r.depthIn)).filter((d) => d != null);
  if (deep.length) lines.push('Deepest: ' + depthText(Math.max(...deep)).trim());
  if (people.size) {
    const total = [...people.values()].reduce((a, b) => a + b, 0);
    lines.push('Hours: ' + r1(total) + (people.size > 1 ? ' total (' + [...people].map(([n, h]) => n + ' ' + r1(h)).join(', ') + ')' : ''));
  }
  const spent = receipts.filter((x) => (x.receiptDate || dayOf(x.addedAt)) === day).reduce((a, x) => a + (Number(x.amount) || 0), 0);
  if (spent) lines.push('Receipts: $' + spent.toFixed(2));
  const breaks = state.breakdowns.filter((b) => dayOf(b.at) === day);
  if (breaks.length) lines.push('Breakdown: ' + breaks.map((b) => (state.gear.find((g) => g.id === b.gearId)?.name || 'machine') + ' - ' + b.text).join('; '));
  const notes = state.notes.filter((n) => n.day === day && n.jobId === state.activeJobId);
  if (notes.length) lines.push('Notes: ' + notes.map((n) => n.text).join('; '));
  lines.push(left.length ? 'Left on job: ' + left.length + ' shots, ' + leftFt + ' ft' : 'Job is finished.');
  if (who) lines.push('- ' + who);
  return lines.join('\n');
}

/** sms: link that opens the texting app with the message filled in. */
export const smsLink = (phone, body) => 'sms:' + String(phone || '').replace(/[^\d+]/g, '') + '?body=' + encodeURIComponent(body);

/** The report object the phone's PDF maker (FieldPdfExporter) expects, for one job. */
export function jobReport(state, jobId, { photos = [], shopAddress = '' } = {}) {
  const job = state.jobs.find((j) => j.id === jobId) || {};
  return buildReport(state, {
    title: 'Bore report', label: job.name || 'Job', shopAddress,
    shots: state.shots.filter((s) => s.jobId === jobId),
    entries: state.timeEntries.filter((t) => t.jobId === jobId && t.start),
    markers: state.markers.filter((m) => m.jobId === jobId),
    photos: photos.filter((p) => p.jobId === jobId),
  });
}

/** Everything from one hitch (all jobs), from..to inclusive. */
export function hitchReport(state, from, to, { photos = [], shopAddress = '' } = {}) {
  const inRange = (v) => { const d = dayOf(v); return !!d && d >= from && d <= to; };
  const shots = state.shots.filter((s) => inRange(s.completedAt) || inRange(s.startedAt));
  const jobs = [...new Set(shots.map((s) => s.jobId))].map((id) => state.jobs.find((j) => j.id === id)?.name).filter(Boolean);
  return buildReport(state, {
    title: 'Hitch report', label: jobs.join(', ') || 'All jobs', shopAddress, period: from + ' to ' + to,
    shots, entries: state.timeEntries.filter((t) => inRange(t.start)),
    markers: state.markers.filter((m) => inRange(m.at)), photos: photos.filter((p) => inRange(p.addedAt)),
  });
}

function buildReport(state, { title, label, shopAddress, shots, entries, markers, photos, period = '' }) {
  const days = [...shots.flatMap((s) => [s.startedAt, s.completedAt]), ...entries.map((t) => t.start)].map(dayOf).filter(Boolean).sort();
  const name = (k) => ({ coupling: 'Coupling', box: 'Box', handhole: 'Handhole', 'tie-in': 'Tie-in', pedestal: 'Pedestal', utility: 'Utility crossing', gas: 'Gas line', power: 'Power line', comm: 'Fiber / phone / cable', water: 'Water line', sewer: 'Sewer / storm' }[k] || 'Marker');
  const shotName = (id) => shots.find((s) => s.id === id)?.name || '';
  const asbuilt = [];
  for (const s of shots) {
    if (s.lat !== '' && s.lat != null) asbuilt.push({ kind: isTrench(s) ? kindName(s) + ' point A' : isLinear(s) ? 'Entry' : kindName(s), name: s.name, lat: Number(s.lat), lon: Number(s.lon), depth: '', size: s.pipeSize || '', details: '', date: dayOf(s.startedAt || s.createdAt), accuracy: '' });
    for (const r of [...(s.readings || [])].sort((a, b) => (Number(a.rod) || 0) - (Number(b.rod) || 0))) {
      if (r.lat === '' || r.lat == null) continue;
      asbuilt.push({ kind: 'Rod ' + (r.rod ?? ''), name: s.name, lat: Number(r.lat), lon: Number(r.lon), depth: r.depthIn != null ? r1(r.depthIn / 12) : '', size: s.pipeSize || '', details: [depthText(r.depthIn).trim(), r.pitch !== '' && r.pitch != null ? 'pitch ' + r.pitch + '%' : '', r.note, r.accuracy ? 'GPS ±' + r.accuracy + ' ft' : ''].filter(Boolean).join(' · '), date: dayOf(r.at), accuracy: '' });
    }
    for (const p of isTrench(s) ? trenchPoints(s) : []) {
      if (p.lat === '' || p.lat == null) continue;
      asbuilt.push({ kind: kindName(s) + ' ' + String(p.label || 'point').toLowerCase(), name: s.name, lat: Number(p.lat), lon: Number(p.lon), depth: '', size: s.pipeSize || '', details: p.accuracy ? 'GPS ±' + p.accuracy + ' ft' : '', date: dayOf(p.at), accuracy: '' });
    }
    if (s.endLat !== '' && s.endLat != null) asbuilt.push({ kind: isTrench(s) ? kindName(s) + ' point B' : 'Exit', name: s.name, lat: Number(s.endLat), lon: Number(s.endLon), depth: '', size: s.pipeSize || '', details: '', date: dayOf(s.completedAt), accuracy: '' });
  }
  for (const m of markers) asbuilt.push({ kind: name(m.kind), name: m.name || shotName(m.shotId), lat: Number(m.lat), lon: Number(m.lon), depth: '', size: '', details: [m.notes, m.accuracy ? 'GPS ±' + m.accuracy + ' ft' : ''].filter(Boolean).join(' · '), date: dayOf(m.at), accuracy: '' });
  const doneFeet = shots.filter((s) => s.status === 'done').reduce((a, s) => a + (Number(s.feet) || 0), 0);
  const crewHours = entries.reduce((a, t) => a + hoursOf(t), 0);
  const allowance = Number(state.settings?.allowance) || 0;
  const jobPhotos = photos.filter((p) => p.dataUrl).slice(0, 60);
  return {
    title, job: label,
    period: period || (days.length ? (days[0] === days[days.length - 1] ? days[0] : days[0] + ' to ' + days[days.length - 1]) : ''),
    homeBase: shopAddress, generatedAt: new Date().toLocaleString(),
    summary: { shots: shots.length, completedFeet: doneFeet + ' ft of ' + shots.reduce((a, s) => a + (Number(s.feet) || 0), 0) + ' ft', plannedPipe: shots.reduce((a, s) => a + (Number(s.feet) || 0) + allowance, 0) + ' ft', actualPipe: doneFeet + ' ft', crewHours: r1(crewHours), photos: jobPhotos.length },
    shots: shots.map((s) => {
      const rs = (s.readings || []).filter((r) => r.depthIn != null).sort((a, b) => (Number(a.rod) || 0) - (Number(b.rod) || 0));
      return {
        name: s.name + (isBore(s) || String(s.name).toLowerCase().startsWith(kindName(s).toLowerCase()) ? '' : ' (' + kindName(s).toLowerCase() + ')'), status: { todo: 'To do', drilling: isTrench(s) ? 'In progress' : 'Drilling', done: 'Done' }[s.status] || s.status, feet: Number(s.feet) || 0,
        plannedPipe: (Number(s.feet) || 0) + allowance, actualPipe: s.status === 'done' ? (Number(s.feet) || 0) : '', notes: s.notes || '',
        pipeDiameter: s.pipeSize || '', rodCount: rs.length ? Math.max(...rs.map((r) => Number(r.rod) || 0)) : '',
        entryDepth: rs.length ? depthText(rs[0].depthIn).trim() : '', exitDepth: rs.length ? depthText(rs[rs.length - 1].depthIn).trim() : '',
        startedAt: s.startedAt ? dayOf(s.startedAt) + ' ' + timeOf(s.startedAt) : '', completedAt: s.completedAt ? dayOf(s.completedAt) + ' ' + timeOf(s.completedAt) : '',
        address: s.address || '',
      };
    }),
    asbuilt,
    crew: entries.sort((a, b) => String(a.start).localeCompare(String(b.start))).map((t) => ({ name: t.name || 'Crew', start: dayOf(t.start) + ' ' + timeOf(t.start), end: t.end ? timeOf(t.end) : 'on clock', lunch: Number(t.lunchMin) || 0, hours: r1(hoursOf(t)) })),
    photos: jobPhotos.map((p) => ({ dataUrl: p.dataUrl, shot: shotName(p.shotId) || (p.fieldPinId ? name(markers.find((m) => m.id === p.fieldPinId)?.kind) : ''), date: dayOf(p.addedAt) + ' ' + timeOf(p.addedAt), location: p.lat != null && p.lat !== '' ? Number(p.lat).toFixed(6) + ', ' + Number(p.lon).toFixed(6) : '' })),
  };
}
