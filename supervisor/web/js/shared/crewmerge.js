// Crew sync bookkeeping with no internet code in it (tested in Node).
// Shared with the crew: jobs, shots, markers, hours, crew list, gear, contacts, notes,
// breakdowns, manuals and 811 tickets. Kept on this phone only: settings (pay, per diem,
// boss phone, tab side...), the job you have open, receipts and the old-app copy.

export const SHARED = ['jobs', 'shots', 'markers', 'timeEntries', 'crew', 'gear', 'contacts', 'notes', 'breakdowns', 'manuals'];
export const DEL = '\u0000deleted';

// Firestore document ids cannot hold "/" and must not be "." or "..", so ids are encoded.
export const keyOf = (col, id) => col + '~' + encodeURIComponent(String(id)).replace(/\./g, '%2E');

/** Every shared record on this phone, as key -> { col, id, json }. */
export function localRecords(state) {
  const out = new Map();
  for (const col of SHARED) {
    for (const r of Array.isArray(state[col]) ? state[col] : []) {
      if (r && r.id != null && r.id !== '') out.set(keyOf(col, r.id), { col, id: String(r.id), json: JSON.stringify(r) });
    }
  }
  for (const [jobId, v] of Object.entries(state.tickets || {})) {
    if (v != null && v !== '') out.set(keyOf('tickets', jobId), { col: 'tickets', id: jobId, json: JSON.stringify(v) });
  }
  return out;
}

/**
 * What to send up: records that are new or changed since the crew copy (`known`, key -> json or DEL),
 * and records the crew copy has that this phone no longer does (deleted here).
 */
export function diff(local, known) {
  const puts = [], dels = [];
  for (const [key, r] of local) if (known.get(key) !== r.json) puts.push({ key, ...r });
  for (const [key, json] of known) {
    if (json !== DEL && !local.has(key)) { const [col, ...rest] = key.split('~'); dels.push({ key, col, id: decodeURIComponent(rest.join('~')) }); }
  }
  return { puts, dels };
}

/** Applies changes from the crew ({ col, id, json } with json null for deleted) to the app's data. */
export function applyRemote(state, changes) {
  let n = 0;
  for (const c of changes) {
    if (c.col === 'tickets') {
      state.tickets = state.tickets || {};
      if (c.json == null) { if (c.id in state.tickets) { delete state.tickets[c.id]; n++; } } else { state.tickets[c.id] = JSON.parse(c.json); n++; }
      continue;
    }
    if (!SHARED.includes(c.col)) continue;
    const list = Array.isArray(state[c.col]) ? state[c.col] : (state[c.col] = []);
    const i = list.findIndex((r) => String(r?.id) === c.id);
    if (c.json == null) { if (i >= 0) { list.splice(i, 1); n++; } continue; }
    const rec = JSON.parse(c.json);
    if (i >= 0) list[i] = rec; else list.push(rec);
    n++;
  }
  return n;
}

/** A brand-new phone's empty starter job, which should not be shared with the crew. */
export function untouchedStarterJob(state) {
  const j = state.jobs.find((x) => x.name === 'My first job' && !x.address && !x.notes);
  if (!j) return null;
  const used = state.shots.some((s) => s.jobId === j.id) || state.markers.some((m) => m.jobId === j.id) || state.timeEntries.some((t) => t.jobId === j.id) || (state.notes || []).some((x) => x.jobId === j.id);
  return used ? null : j;
}

/** Crew codes: 12 letters and numbers with no look-alikes (no 0/O, 1/I/L), shown as XXXX-XXXX-XXXX. */
const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function newCrewCode(rand = (n) => crypto.getRandomValues(new Uint32Array(n))) {
  return [...rand(12)].map((x) => ABC[x % ABC.length]).join('');
}
export const cleanCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export const showCode = (c) => String(c || '').match(/.{1,4}/g)?.join('-') || '';
