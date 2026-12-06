// Two made-up crews so the Supervisor can be tried before a real crew code is added.
// Everything here is sample data and is marked that way on screen. Settings > Remove sample crews.

import { dayOf } from './shared/util.js';
import { emptyCrewData } from './sync.js';

const at = (day, hh, mm = 0) => { const d = new Date(day + 'T00:00:00'); d.setHours(hh, mm, 0, 0); return d.toISOString(); };
const shift = (day, n) => { const d = new Date(day + 'T12:00:00'); d.setDate(d.getDate() + n); return dayOf(d); };

/** A bore from (lat, lon) heading `deg` degrees from north, `feet` long, with rod readings every rod. */
function bore(id, jobId, name, lat, lon, deg, feet, pipe, status, day, { rods = null, rodFt = 10 } = {}) {
  const r = (deg * Math.PI) / 180, perFtLat = 1 / 364000, perFtLon = 1 / (364000 * Math.cos((lat * Math.PI) / 180));
  const pt = (ft) => ({ lat: lat + Math.cos(r) * ft * perFtLat, lon: lon + Math.sin(r) * ft * perFtLon });
  const end = pt(feet);
  const n = status === 'todo' ? 0 : rods ?? Math.floor(feet / rodFt);
  const readings = [];
  for (let i = 1; i <= n; i++) {
    const x = i * rodFt, wob = Math.sin(i * 1.7) * 2.5;
    const p = pt(x);
    const depth = Math.round(Math.min(72, 24 + Math.sin((Math.PI * x) / feet) * 44 + wob));
    readings.push({ id: id + '-r' + i, rod: i, depthIn: depth, pitch: '', lat: p.lat + Math.sin(i) * perFtLat * 1.5, lon: p.lon, at: at(day, 8 + Math.floor(i / 6), (i * 9) % 60), note: '' });
  }
  return {
    id, jobId, name, feet, pipeSize: pipe, depth: '', address: '', notes: '', lat, lon,
    endLat: status === 'done' ? end.lat : '', endLon: status === 'done' ? end.lon : '', status,
    createdAt: at(shift(day, -3), 7), startedAt: status === 'todo' ? '' : at(day, 7, 30), completedAt: status === 'done' ? at(day, 14, 20) : '',
    scheduledDay: '', readings,
  };
}

function crewData({ prefix, jobs, people, truck, rig, lat, lon, today, worked, now }) {
  const d = emptyCrewData();
  d.name = prefix;
  d.jobs = jobs.map((j, i) => ({ id: prefix + '-j' + i, name: j, address: '', notes: '', archived: false, createdAt: at(shift(today, -20), 7) }));
  d.crew = people.map((p, i) => ({ id: prefix + '-p' + i, name: p[0], title: p[1], phone: '' }));
  d.gear = [
    { id: prefix + '-t1', type: 'truck', name: truck[0], miles: truck[1], nextOilMiles: truck[2], archived: false },
    { id: prefix + '-e1', type: 'equipment', name: rig[0], hours: rig[1], nextServiceHours: rig[2], serial: '', archived: false },
    { id: prefix + '-e2', type: 'equipment', name: 'Vac trailer 800 gal', hours: 412, nextServiceHours: 500, archived: false },
  ];
  let k = 0;
  const jobId = d.jobs[0].id;
  for (const [i, day] of worked.entries()) {
    const ft = 180 + ((i * 53) % 220);
    d.shots.push(bore(prefix + '-s' + (++k), jobId, 'Shot ' + String(k).padStart(2, '0'), lat + i * 0.0009, lon + (i % 2) * 0.0007, 80 + i * 7, ft, i % 3 ? '2"' : '1.25"', 'done', day));
    for (const [n, p] of people.entries()) {
      const start = at(day, 6, 30 + n * 5), end = at(day, 17 + (i % 3), 10 * n);
      d.timeEntries.push({ id: prefix + '-h' + i + '-' + n, jobId, crewId: d.crew[n].id, name: p[0], start, end, lunchMin: 30 });
    }
  }
  // today: one shot drilling, crew on the clock
  d.shots.push(bore(prefix + '-s' + (++k), jobId, 'Shot ' + String(k).padStart(2, '0'), lat + worked.length * 0.0009, lon, 95, 260, '2"', 'drilling', today, { rods: 11 }));
  d.shots.push(bore(prefix + '-s' + (++k), jobId, 'Shot ' + String(k).padStart(2, '0'), lat + (worked.length + 1) * 0.0009, lon + 0.0004, 100, 210, '2"', 'todo', today));
  d.shots.push(bore(prefix + '-s' + (++k), d.jobs[1]?.id || jobId, 'Shot ' + String(k).padStart(2, '0'), lat - 0.004, lon + 0.003, 10, 340, '4"', 'todo', today));
  for (const [n, p] of people.entries()) d.timeEntries.push({ id: prefix + '-now-' + n, jobId, crewId: d.crew[n].id, name: p[0], start: at(today, 6, 45 + n * 3), end: '', lunchMin: 0 });
  const s0 = d.shots[0];
  d.markers.push({ id: prefix + '-m1', jobId, kind: 'gas', name: 'Gas main', lat: s0.lat + 0.00012, lon: s0.lon + 0.0002, notes: '', shotId: s0.id, at: s0.startedAt });
  d.markers.push({ id: prefix + '-m2', jobId, kind: 'handhole', name: 'HH 3', lat: s0.endLat || s0.lat, lon: s0.endLon || s0.lon, notes: '', shotId: s0.id, at: s0.completedAt });
  d.notes.push({ id: prefix + '-n1', jobId, day: worked[worked.length - 1], text: 'Hit rock at rod 14, switched to rock bit.', at: at(worked[worked.length - 1], 11) });
  d.breakdowns.push({ id: prefix + '-b1', gearId: prefix + '-e1', text: 'Rod loader hydraulic leak, fixed with spare hose.', at: at(worked[Math.max(0, worked.length - 2)], 10) });
  d.lastAt = new Date(now.getTime() - 7 * 60000).toISOString();
  return d;
}

export function sampleCrews(now = new Date()) {
  const today = dayOf(now);
  const past = (n) => Array.from({ length: n }, (_, i) => shift(today, -(n - i)));
  return [
    {
      code: 'SAMPLEAAAAAA',
      crew: { code: 'SAMPLEAAAAAA', label: 'Sample crew 1', color: '#e46207', hitchStart: shift(today, -9), hitchOn: 17, hitchOff: 7, addedAt: now.toISOString(), sample: true },
      data: crewData({ prefix: 'A', today, now, jobs: ['Oak St fiber', 'Hwy 82 crossing'], people: [['Mike R', 'Operator'], ['Jose L', 'Locator'], ['Dee W', 'Laborer']], truck: ['F-550 drill truck', 81240, 81500], rig: ['Ditch Witch JT20', 1890, 1900], lat: 26.7012, lon: -81.4021, worked: past(8) }),
    },
    {
      code: 'SAMPLEBBBBBB',
      crew: { code: 'SAMPLEBBBBBB', label: 'Sample crew 2', color: '#1e63c4', hitchStart: shift(today, -15), hitchOn: 17, hitchOff: 7, addedAt: now.toISOString(), sample: true },
      data: crewData({ prefix: 'B', today, now, jobs: ['Palm Ave drops'], people: [['Tony G', 'Operator'], ['Sam P', 'Locator']], truck: ['F-450 crew truck', 120400, 123000], rig: ['Vermeer D10x15', 2210, 2400], lat: 26.7188, lon: -81.3815, worked: past(13).filter((_, i) => i % 5 !== 3) }),
    },
  ];
}
