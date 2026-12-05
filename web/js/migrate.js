// Turns data saved by the old BoreLab Field app (v0.x, key "borelab-field-v0.1")
// into the new layout. Nothing is thrown away: the full old record is kept under
// `legacy`, so anything not mapped yet can still be recovered later.
// Pure function, tested in Node.

import { uid, validLatLon } from './util.js';

export const EMPTY = () => ({
  version: 2,
  settings: {
    side: 'right', tabTop: 45,
    shopAddress: '', shopLat: '', shopLon: '',
    setupMin: 25, drillFtPerHr: 140, mph: 25, roadFactor: 1.3, allowance: 10,
    planStart: '07:00', planFinish: '15:00', planGoal: 'far', rodLengthFt: 10, mapLayer: 'street',
    utilityWarn: true, utilityWarnFt: 15, voiceHeadsetMic: false, rainCheck: true,
    bossName: '', bossPhone: '', dayTextOnClockOut: true,
    autoLunch: true, lunchMin: 30, lunchAfterHours: 4,
    hitchStart: '', hitchOn: 17, hitchOff: 7, payRate: '', perDiem: '', otAfter: 40, otMultiplier: 1.5, perDiemWorkedOnly: false, taxFiling: 'single', stateTaxPct: '',
    backup: { auto: true, lastAt: '', lastError: '' },
  },
  crew: [], jobs: [], activeJobId: '', shots: [], markers: [], timeEntries: [], clock: null,
  gear: [], contacts: [], tickets: {}, notes: [], breakdowns: [], manuals: defaultManuals(),
  legacy: null,
});

// Only links that the old app already shipped with. No invented sources.
export function defaultManuals() {
  return [
    { id: 'jt20-operator', machine: 'Ditch Witch JT20', title: "JT20 operator's manual (PDF, dealer copy)", url: 'https://www.ditchwitchmidwest.com/fckimages/pdfs/manuals/Directional%20Drills/JT20%20operator_s%20manual%20%28ID0318836_09_SVC%29.pdf' },
    { id: 'jt24-operator', machine: 'Ditch Witch JT24', title: "JT24 operator's manual (PDF, dealer copy)", url: 'https://www.ditchwitchmidwest.com/fckimages/pdfs/manuals/Directional%20Drills/JT24%20operator_s%20manual%20%28ID0578896_04_SVC%29.pdf' },
    { id: 'dw-support', machine: 'Ditch Witch', title: 'Ditch Witch support and dealers', url: 'https://www.ditchwitch.com/' },
  ];
}

const str = (v, max = 500) => String(v ?? '').trim().slice(0, max);
const arr = (v) => (Array.isArray(v) ? v : []);
const ll = (lat, lon) => (validLatLon(lat, lon) ? { lat: Number(lat), lon: Number(lon) } : { lat: '', lon: '' });

const statusOf = (s) => (s === 'complete' ? 'done' : s === 'progress' ? 'drilling' : 'todo');

function pipeSizeOf(shot) {
  if (shot.pipeSize) return str(shot.pipeSize, 40);
  const c = arr(shot.conduits)[0];
  return c && c.size ? str(c.size, 40) : '';
}

const GEAR_TYPE = (t) => {
  const x = String(t || '').toLowerCase();
  if (x.includes('truck') || x.includes('trailer') || x.includes('vehicle')) return 'truck';
  if (x.includes('tool')) return 'tool';
  return 'equipment';
};

export function fromLegacy(old) {
  const out = EMPTY();
  if (!old || typeof old !== 'object') return out;
  out.legacy = { importedAt: new Date().toISOString(), data: old };

  out.settings.shopAddress = str(old.shopAddress, 250);
  if (validLatLon(old.shopLat, old.shopLon)) { out.settings.shopLat = Number(old.shopLat); out.settings.shopLon = Number(old.shopLon); }
  if (Number.isFinite(Number(old.allowance))) out.settings.allowance = Number(old.allowance);
  if (Number.isFinite(Number(old.setupMinutes)) && Number(old.setupMinutes) > 0) out.settings.setupMin = Number(old.setupMinutes);

  // Crew roster. Old app had names only, so titles start blank.
  out.crew = arr(old.roster).filter((p) => p && p.name).map((p) => ({ id: str(p.id, 80) || uid(), name: str(p.name, 70), title: str(p.title || p.role, 40), phone: str(p.phone, 32) }));

  // Jobs. The active job's live data sits at the top level of the old record.
  let jobs = arr(old.jobs).filter((j) => j && j.id);
  if (!jobs.length) jobs = [{ id: str(old.activeJobId, 80) || uid(), jobName: old.jobName, jobAddress: old.jobAddress, jobNotes: old.jobNotes, shots: old.shots, crew: old.crew, fieldPins: old.fieldPins }];
  for (const j of jobs) {
    const live = j.id === old.activeJobId;
    const pick = (k) => (live && Array.isArray(old[k]) ? old[k] : arr(j[k]));
    out.jobs.push({ id: j.id, name: str(j.jobName || 'Job', 90), address: str(j.jobAddress, 250), notes: str(j.jobNotes, 2000), archived: !!j.archived, createdAt: j.createdAt || '' });
    for (const s of pick('shots')) {
      if (!s) continue;
      const a = s.asbuiltStart || {}, b = s.asbuiltEnd || {};
      const start = validLatLon(a.lat, a.lon) ? ll(a.lat, a.lon) : ll(s.lat, s.lon);
      const end = ll(b.lat, b.lon);
      out.shots.push({
        id: str(s.id, 80) || uid(), jobId: j.id, name: str(s.name || 'Shot', 70), feet: Number(s.feet) || 0,
        lat: start.lat, lon: start.lon, endLat: end.lat, endLon: end.lon,
        address: str(s.address, 250), pipeSize: pipeSizeOf(s), depth: str(s.depth, 30),
        status: statusOf(s.status), notes: str(s.notes, 3000),
        createdAt: s.createdAt || s.addedAt || '', startedAt: s.startedAt || '', completedAt: s.completedAt || '', scheduledDay: s.scheduledDay || '',
      });
    }
    for (const p of pick('fieldPins')) {
      if (!p || !validLatLon(p.lat, p.lon)) continue;
      out.markers.push({ id: str(p.id, 80) || uid(), jobId: j.id, kind: str(p.kind || 'custom', 20), name: str(p.name, 90), lat: Number(p.lat), lon: Number(p.lon), notes: str(p.notes, 3000), shotId: str(p.boreId, 80), at: p.occurredAt || p.createdAt || '' });
    }
    for (const c of pick('crew')) {
      if (!c || !c.start) continue;
      out.timeEntries.push({ id: str(c.id, 80) || uid(), jobId: c.jobId || j.id, crewId: str(c.memberId, 80), name: str(c.name, 70), start: c.start, end: c.end || '', lunchMin: Number(c.lunch) || 0 });
    }
  }
  const active = out.jobs.find((j) => j.id === old.activeJobId && !j.archived) || out.jobs.find((j) => !j.archived) || out.jobs[0];
  out.activeJobId = active ? active.id : '';

  for (const e of arr(old.equipment)) {
    if (!e || !e.name) continue;
    out.gear.push({ id: str(e.id, 80) || uid(), type: GEAR_TYPE(e.type), name: str(e.name, 80), notes: str(e.notes, 1000), serial: str(e.serial, 80), archived: !!e.archived, legacyType: str(e.type, 40) });
  }
  for (const r of arr(old.reels)) {
    if (!r || !r.name) continue;
    out.gear.push({ id: str(r.id, 80) || uid(), type: 'pipe', name: str(r.name, 80), size: str(r.size, 40), feet: Number(r.remaining) || 0, location: r.location === 'truck' ? 'truck' : str(r.location || 'shop', 20), notes: str(r.notes, 1000), archived: !!r.archived });
  }
  for (const c of arr(old.safetyContactsV33)) {
    if (!c || !c.name || !c.phone) continue;
    out.contacts.push({ id: str(c.id, 80) || uid(), name: str(c.name, 80), phone: str(c.phone, 32), role: str(c.category, 40), notes: str(c.notes, 500) });
  }
  return out;
}
