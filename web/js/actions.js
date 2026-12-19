// The things the smart + button can do. Screens pick which of these to offer.

import { printReport } from './printreport.js';
import * as store from './store.js';
import { form, toast, gps, actionSheet, confirmSheet } from './ui.js';
import { pickImage, savePhoto, newPhoto, saveReceipt, allReceipts, allPhotos } from './media.js';
import { dayText, smsLink, jobReport, hitchReport } from './report.js';
import { hitchInfo, hitchTotals, hitchText } from './hitch.js';
import { uid, nowIso, today, validLatLon, parseDepth, dayOf } from './util.js';
import { parseReceipt, guessCategory } from './receipt.js';
import { unlock } from './paylock.js';
import { lunchFor, shiftTimes, pipeFor, LONG_SHIFT_MIN } from './hours.js';
import { KINDS, kindOf, isBore, isTrench, nextName, coordText, gpsFeet, feetOf } from './worktypes.js';

const PIPE_SIZES = ['', '1"', '1.25"', '1.5"', '2"', '3"', '4"', '6"'];

export async function addShot(ctx, existing = null) {
  if (existing && !isBore(existing)) return editWork(ctx, existing);
  // Start the GPS fix now but show the form right away; the fix is usually ready by the time you tap Save.
  const fix = existing ? Promise.resolve(null) : gps();
  const v = await form(existing ? 'Edit bore shot' : 'Add bore shot', [
    { id: 'name', label: 'Name', value: existing?.name || nextName(store.jobShots(), 'bore'), required: true },
    { id: 'feet', label: 'Length (ft)', type: 'number', value: existing?.feet || '', required: true },
    { id: 'pipeSize', label: 'Pipe size', type: 'select', value: existing?.pipeSize || '', options: PIPE_SIZES.map((x) => [x, x || 'Not set']) },
    { id: 'depth', label: 'Depth', value: existing?.depth || '', placeholder: 'e.g. 4 ft' },
    { id: 'address', label: 'Address or cross street', value: existing?.address || '' },
    { id: 'notes', label: 'Notes', type: 'textarea', value: existing?.notes || '', placeholder: 'Utilities, crossings, access…' },
  ], { intro: existing ? '' : 'The entry pit is saved where you are standing now.' });
  if (!v) return null;
  const pos = await fix;
  const feet = Number(v.feet);
  if (!Number.isFinite(feet) || feet <= 0) { toast('Length must be a number of feet.'); return null; }
  let id = existing?.id;
  store.update((s) => {
    if (existing) Object.assign(s.shots.find((x) => x.id === id), { ...v, feet });
    else {
      id = uid();
      s.shots.push({ id, jobId: s.activeJobId, kind: 'bore', ...v, feet, lat: pos?.lat ?? '', lon: pos?.lon ?? '', endLat: '', endLon: '', status: 'todo', createdAt: nowIso(), startedAt: '', completedAt: '', scheduledDay: '' });
    }
  });
  toast((existing ? 'Shot saved. ' : v.name + ' added' + (pos ? ' at your GPS spot. ' : '. ')) + pipeLine(store.get().shots.find((x) => x.id === id)), 5000);
  ctx?.render?.();
  return id;
}

export async function setShotStatus(ctx, shotId, status) {
  store.update((s) => {
    const x = s.shots.find((y) => y.id === shotId);
    if (!x) return;
    x.status = status;
    if (status === 'drilling' && !x.startedAt) x.startedAt = nowIso();
    if (status === 'done') x.completedAt = nowIso();
    if (status === 'todo') x.completedAt = '';
  });
  ctx?.render?.();
}

export async function setShotPoint(ctx, shotId, which) {
  const pos = await gps();
  if (!pos) { toast('Could not get a GPS fix. Step outside or wait a moment and try again.'); return; }
  store.update((s) => {
    const x = s.shots.find((y) => y.id === shotId);
    if (which === 'end') { x.endLat = pos.lat; x.endLon = pos.lon; } else { x.lat = pos.lat; x.lon = pos.lon; }
  });
  toast((which === 'end' ? 'Exit' : 'Entry') + ' saved at your GPS spot (±' + pos.accuracy + ' ft).');
  ctx?.render?.();
}

export async function dropMarker(ctx, kind) {
  const pos = await gps();
  if (!pos) { toast('Could not get a GPS fix, so nothing was saved. Try again in a moment.'); return null; }
  const id = uid();
  store.update((s) => { s.markers.push({ id, jobId: s.activeJobId, kind, name: '', lat: pos.lat, lon: pos.lon, accuracy: pos.accuracy, notes: '', shotId: '', at: nowIso() }); });
  toast(store.markerName(kind) + ' saved at your GPS spot (±' + pos.accuracy + ' ft).');
  ctx?.render?.({ focusMarker: id });
  return id;
}

export async function addPhoto(ctx, { shotId = '', markerId = '' } = {}) {
  const img = await pickImage({ camera: true });
  if (!img) return;
  const pos = await gps({ timeout: 8000 });
  await savePhoto(newPhoto({ dataUrl: img.dataUrl, jobId: store.get().activeJobId, shotId, markerId, pos }));
  store.update((s) => { s.photoCount = (s.photoCount || 0) + 1; });
  toast('Photo saved' + (pos ? ' with GPS.' : '.'));
  ctx?.render?.();
}

export async function addNote(ctx, day = today()) {
  const v = await form('Add a note', [{ id: 'text', label: 'Note', type: 'textarea', required: true, placeholder: 'What happened, what to remember…' }]);
  if (!v) return;
  store.update((s) => { s.notes.push({ id: uid(), jobId: s.activeJobId, day, text: v.text.slice(0, 2000), at: nowIso() }); });
  toast('Note saved to ' + (day === today() ? 'today.' : day + '.'));
  ctx?.render?.();
}

/** Reads the text on a receipt photo with the phone's built-in reader. Resolves with text or ''. */
function readPhotoText(dataUrl) {
  const n = window.BoreLabNative;
  if (!n?.scanProductLabel || !dataUrl || !dataUrl.startsWith('data:image')) return Promise.resolve('');
  return new Promise((resolve) => {
    const done = (text) => { clearTimeout(timer); window.borelabOnLabelScan = prev; resolve(text || ''); };
    const prev = window.borelabOnLabelScan;
    const timer = setTimeout(() => done(''), 20000);
    window.borelabOnLabelScan = (text, err) => done(err ? '' : text);
    try { n.scanProductLabel(dataUrl); } catch { done(''); }
  });
}

export async function addReceipt(ctx) {
  const img = await pickImage({ camera: true, accept: 'image/*,application/pdf' });
  let guess = { vendor: '', amount: null, date: '' }, category = 'Other', read = false;
  if (img?.dataUrl) {
    toast('Reading the receipt…', 20000);
    const text = await readPhotoText(img.dataUrl);
    if (text) { guess = parseReceipt(text); category = guessCategory(text); read = true; }
    toast(read ? 'Check what it read, then save.' : 'Could not read it. Type the total in.');
  }
  const v = await form('Receipt', [
    { id: 'vendor', label: 'Store', value: guess.vendor, placeholder: 'Fuel station, parts house…' },
    { id: 'amount', label: 'Total ($)', type: 'number', value: guess.amount ?? '', required: true },
    { id: 'category', label: 'Type', type: 'select', value: category, options: ['Fuel', 'Parts', 'Mud', 'Pipe', 'Tools', 'Food', 'Other'] },
    { id: 'receiptDate', label: 'Date', type: 'date', value: guess.date || today() },
    { id: 'notes', label: 'Notes', type: 'textarea' },
  ], { intro: !img ? 'No photo attached.' : read ? 'Read from the photo. Check the total before saving.' : 'Photo attached.' });
  if (!v) return;
  const amount = Number(v.amount);
  if (!Number.isFinite(amount) || amount < 0) { toast('Total must be a number.'); return; }
  await saveReceipt({ id: uid(), jobId: store.get().activeJobId, vendor: v.vendor, amount, category: v.category, receiptDate: v.receiptDate || today(), notes: v.notes, dataUrl: img?.dataUrl || '', mime: img?.mime || '', addedAt: nowIso() });
  store.update((s) => { s.receiptCount = (s.receiptCount || 0) + 1; });
  toast('Receipt saved.');
  ctx?.render?.();
}

export function pickUtility(ctx) {
  actionSheet('Which utility is marked here?', ['gas', 'power', 'comm', 'water', 'sewer', 'utility'].map((k) => ({ label: store.markerName(k), icon: store.markerLetter(k), run: () => dropMarker(ctx, k) })));
}

/** Opens the texting app with a summary of the day, addressed to the boss. Nothing is sent until you press send. */
export async function textDay(day = today()) {
  const st = store.get().settings;
  const body = dayText(store.get(), day, { receipts: await allReceipts().catch(() => []), who: store.get().crew[0]?.name || '' });
  const v = await form('Text the day' + (st.bossName ? ' to ' + st.bossName : ''), [
    { id: 'phone', label: 'To (phone)', type: 'tel', value: st.bossPhone || '', required: true },
    { id: 'body', label: 'Message', type: 'textarea', value: body },
  ], { submit: 'Open in Messages', intro: 'Your texting app opens with this filled in. Change anything, then press send there.' });
  if (!v) return;
  if (!st.bossPhone) store.update((s) => { s.settings.bossPhone = v.phone.trim(); });
  const a = document.createElement('a');
  a.href = smsLink(v.phone, v.body); a.rel = 'noopener'; a.style.display = 'none';
  document.body.appendChild(a); a.click(); a.remove();
}

/** End-of-job PDF: shots, rod-by-rod depths, as-built GPS points, hours and photos. */
export async function jobPdf(jobId = store.get().activeJobId) {
  const s = store.get();
  const job = s.jobs.find((j) => j.id === jobId);
  toast('Making the PDF…', 8000);
  const rep = jobReport(s, jobId, { photos: await allPhotos().catch(() => []), shopAddress: s.settings.shopAddress });
  const safe = String(job?.name || 'Job').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_') || 'Job';
  if (!window.BoreLabNative?.exportPdf) { printReport(rep, 'BoreLab_' + safe + '_' + today()); return; }
  let json = JSON.stringify(rep);
  while (json.length > 38000000 && rep.photos.length) { rep.photos.pop(); json = JSON.stringify(rep); }
  window.BoreLabNative.exportPdf('BoreLab_' + safe + '_' + today() + '.pdf', json);
}

// Only clock-ins made on this phone: with crew sync, other phones' open shifts show up here too.
export function clockedIn() { const me = store.deviceId(); return store.get().timeEntries.filter((t) => !t.end && (!t.by || t.by === me)); }
const myName = () => store.get().settings.crewSync?.myName || 'Me';

export async function clockInOut(ctx) {
  const open = clockedIn();
  if (open.length) {
    const st0 = store.get().settings, now = nowIso();
    if (!(await confirmSheet('Clock out?', open.length + ' on the clock.' + (st0.autoLunch !== false ? ' Lunch (' + (st0.lunchMin ?? 30) + ' min) comes off shifts over ' + (st0.lunchAfterHours ?? 4) + ' hours. You can fix times in Money > Hours.' : ''), 'Clock out'))) return;
    const mine = new Set(open.map((t) => t.id));
    store.update((s) => { for (const t of s.timeEntries) if (mine.has(t.id)) { t.end = now; t.lunchMin = lunchFor(t.start, now, s.settings); } });
    const long = open.filter((t) => (new Date(now) - new Date(t.start)) / 60000 > LONG_SHIFT_MIN);
    toast(long.length ? (long.map((t) => t.name || 'Me').join(', ') + ' had been on the clock since ' + dayOf(long[0].start) + '. Fix the end time in Money > Hours.') : 'Clocked out. Hours saved to today.');
    const st = store.get().settings;
    if (st.bossPhone && st.dayTextOnClockOut !== false) setTimeout(() => textDay(today()), 400);
  } else {
    const crew = store.get().crew;
    const opts = [['me', 'Just me'], ...(crew.length ? [['all', 'Everyone in crew (' + crew.length + ')']] : [])];
    const v = await form('Clock in', [{ id: 'who', label: 'Who', type: 'select', options: opts, value: crew.length ? 'all' : 'me' }], { submit: 'Clock in' });
    if (!v) return;
    const now = nowIso();
    store.update((s) => {
      const people = v.who === 'all' ? s.crew : [{ id: 'me', name: myName() }];
      for (const p of people) s.timeEntries.push({ id: uid(), jobId: s.activeJobId, crewId: p.id, name: p.name, start: now, end: '', lunchMin: 0, by: store.deviceId() });
    });
    toast('Clocked in.');
  }
  ctx?.render?.();
}

export const hasGps = (x) => validLatLon(x?.lat, x?.lon);

/** Locator reading at one rod: depth, pitch and the GPS spot where the locator is standing. */
export async function addReading(ctx, shotId, readingId = null) {
  const shot = store.get().shots.find((x) => x.id === shotId);
  if (!shot) return;
  const list = shot.readings || [];
  const old = readingId ? list.find((r) => r.id === readingId) : null;
  const fix = old ? Promise.resolve(null) : gps();
  const nextRod = list.reduce((m, r) => Math.max(m, Number(r.rod) || 0), 0) + 1;
  const fields = [
    { id: 'rod', label: 'Rod number', type: 'number', value: old ? old.rod : nextRod },
    { id: 'depth', label: 'Depth', value: old ? old.depthText || '' : '', placeholder: "e.g. 6'4 or 6 4 or 76in", required: true },
    { id: 'pitch', label: 'Pitch % (optional)', type: 'number', value: old ? old.pitch : '' },
    { id: 'note', label: 'Note', value: old ? old.note : '', placeholder: 'e.g. crossing gas, rock' },
  ];
  if (old) fields.push({ id: 'remove', label: 'Keep or remove', type: 'select', value: 'keep', options: [['keep', 'Keep this reading'], ['remove', 'Remove this reading']] });
  const v = await form(old ? 'Edit reading' : 'Locator reading', fields, { intro: old ? '' : 'Stand over the locator\'s mark. The spot is saved where you are standing.' });
  if (!v) return;
  const pos = await fix;
  if (v.remove === 'remove') {
    store.update((s) => { const x = s.shots.find((y) => y.id === shotId); x.readings = x.readings.filter((r) => r.id !== readingId); });
    toast('Reading removed.'); ctx?.render?.(); return;
  }
  const depthIn = parseDepth(v.depth);
  if (depthIn == null) { toast('Could not read that depth. Try 6\'4 or 76in.'); return; }
  const rec = { rod: v.rod === '' ? '' : Number(v.rod), depthIn, depthText: v.depth, pitch: v.pitch === '' ? '' : Number(v.pitch), note: v.note };
  store.update((s) => {
    const x = s.shots.find((y) => y.id === shotId);
    x.readings = x.readings || [];
    if (old) Object.assign(x.readings.find((r) => r.id === readingId), rec);
    else x.readings.push({ id: uid(), at: nowIso(), lat: pos?.lat ?? '', lon: pos?.lon ?? '', accuracy: pos?.accuracy ?? null, ...rec });
    if (x.status === 'todo') { x.status = 'drilling'; x.startedAt = x.startedAt || nowIso(); }
  });
  toast(old ? 'Reading saved.' : 'Rod ' + (rec.rod || '') + ' saved.');
  ctx?.render?.();
}

// ---------- fixing hours ----------
/** Add hours you forgot to clock, or fix an entry. */
export async function editHours(ctx, entry = null, day = '') {
  const s0 = store.get();
  const who = [['me', 'Me'], ...s0.crew.map((c) => [c.id, c.name]), ...(s0.crew.length ? [['all', 'Everyone in crew'], ['meall', 'Me and everyone in crew']] : [])];
  const fields = [
    { id: 'day', label: 'Day', type: 'date', value: entry ? dayOf(entry.start) : day || today(), required: true },
    { id: 'start', label: 'Start', type: 'time', value: entry ? toHHMM(entry.start) : s0.settings.planStart || '07:00', required: true },
    { id: 'end', label: 'End (leave empty if still on the clock)', type: 'time', value: entry ? (entry.end ? toHHMM(entry.end) : '') : s0.settings.planFinish || '15:00' },
    { id: 'lunch', label: 'Lunch (minutes)', type: 'number', value: entry ? entry.lunchMin || 0 : s0.settings.autoLunch !== false ? s0.settings.lunchMin ?? 30 : 0 },
  ];
  if (!entry) fields.unshift({ id: 'who', label: 'Who', type: 'select', options: who, value: 'me' });
  if (entry) fields.push({ id: 'remove', label: 'Keep or delete', type: 'select', value: 'keep', options: [['keep', 'Keep these hours'], ['remove', 'Delete these hours']] });
  const v = await form(entry ? 'Fix hours · ' + (entry.name || 'Me') : 'Add missed hours', fields, { intro: entry ? '' : 'For a day you forgot to clock in or out.' });
  if (!v) return;
  if (v.remove === 'remove') {
    if (!(await confirmSheet('Delete these hours?', (entry.name || 'Me') + ', ' + dayOf(entry.start) + '. This cannot be undone.', 'Delete', true))) return;
    store.update((s) => { s.timeEntries = s.timeEntries.filter((t) => t.id !== entry.id); });
    toast('Hours deleted.'); ctx?.render?.(); return;
  }
  const t = shiftTimes(v.day, v.start, v.end);
  if (!t) { toast('Check the day and times.'); return; }
  if (!t.end && new Date(t.start) > new Date()) { toast('That start time is in the future.'); return; }
  const lunchMin = Math.max(0, Math.round(Number(v.lunch) || 0));
  store.update((s) => {
    if (entry) { Object.assign(s.timeEntries.find((x) => x.id === entry.id), { ...t, lunchMin }); return; }
    const people = v.who === 'meall' ? [{ id: 'me', name: myName() }, ...s.crew.filter((c) => c.name !== myName())] : v.who === 'all' ? s.crew : v.who === 'me' ? [{ id: 'me', name: myName() }] : s.crew.filter((c) => c.id === v.who);
    for (const p of people) s.timeEntries.push({ id: uid(), jobId: s.activeJobId, crewId: p.id, name: p.name, ...t, lunchMin, fixed: true, by: store.deviceId() });
  });
  toast(entry ? 'Hours fixed.' : 'Hours added.'); ctx?.render?.();
}
const toHHMM = (iso) => { const d = new Date(iso); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };

// ---------- shots: start, adjust, finish, delete ----------
const pipeLine = (shot) => {
  if (!isBore(shot) && !(isTrench(shot) && feetOf(shot))) return '';
  const st = store.get().settings, need = pipeFor(shot, st.allowance);
  const have = store.pipeOnTruck()[shot.pipeSize || 'No size set'] || 0;
  const tracked = store.get().gear.some((g) => g.type === 'pipe' && !g.archived);
  return 'Pipe: ' + need + ' ft (' + (Number(shot.feet) || 0) + ' ft + ' + (Number(st.allowance) || 0) + ' ft extra)' + (shot.pipeSize && tracked ? '. Truck has ' + Math.round(have) + ' ft of ' + shot.pipeSize + (have < need ? ', ' + Math.round(need - have) + ' ft short.' : '.') : '.');
};
export { pipeLine };

/** Make a shot longer or shorter. Pipe is figured again with the extra feet added. */
export async function adjustShot(ctx, shotId) {
  const x = store.get().shots.find((y) => y.id === shotId);
  if (!x) return;
  const v = await form('Adjust ' + x.name, [
    { id: 'feet', label: 'New length (ft)', type: 'number', value: x.feet, required: true },
    { id: 'why', label: 'Why (optional)', placeholder: 'e.g. hit rock, cut short at the box' },
  ], { submit: 'Save new length', intro: 'Now ' + x.feet + ' ft. ' + pipeLine(x) });
  if (!v) return;
  const feet = Number(v.feet), was = Number(x.feet);
  if (!Number.isFinite(feet) || feet <= 0) { toast('Length must be a number of feet.'); return; }
  store.update((s) => {
    const y = s.shots.find((q) => q.id === shotId);
    if (y.plannedFeet == null) y.plannedFeet = y.feet;
    (y.adjustments = y.adjustments || []).push({ at: nowIso(), from: y.feet, to: feet, why: v.why });
    y.feet = feet;
  });
  const y = store.get().shots.find((q) => q.id === shotId);
  toast((feet > was ? 'Longer by ' + (feet - was) + ' ft: ' : feet < was ? 'Shorter by ' + (was - feet) + ' ft: ' : '') + feet + ' ft. ' + pipeLine(y), 6000);
  ctx?.render?.();
}

/** Start drilling a shot. Saves the entry pit where you stand if the shot has none yet, or if you ask. */
export async function startShot(ctx, shotId, { moveEntry = false } = {}) {
  const x = store.get().shots.find((y) => y.id === shotId);
  if (!x) return;
  let pos = null;
  if (moveEntry || !validLatLon(x.lat, x.lon)) pos = await gps();
  store.update((s) => {
    const y = s.shots.find((q) => q.id === shotId);
    y.status = 'drilling'; y.startedAt = y.startedAt || nowIso();
    if (pos) { y.lat = pos.lat; y.lon = pos.lon; }
  });
  toast(x.name + ' started' + (pos ? '. Entry pit saved here (±' + pos.accuracy + ' ft).' : '.'));
  ctx?.render?.();
}

/** At the exit pit: save it, confirm the final length, mark the shot done. */
export async function finishShot(ctx, shotId) {
  const x = store.get().shots.find((y) => y.id === shotId);
  if (!x) return;
  const fix = gps();
  const v = await form('Exit pit · ' + x.name, [
    { id: 'feet', label: 'Final length (ft)', type: 'number', value: x.feet, required: true, hint: 'Change it if the shot ended up shorter or longer.' },
  ], { submit: 'Shot done', intro: 'The exit pit is saved where you are standing now.' });
  if (!v) return;
  const pos = await fix;
  const feet = Number(v.feet);
  if (!Number.isFinite(feet) || feet <= 0) { toast('Length must be a number of feet.'); return; }
  store.update((s) => {
    const y = s.shots.find((q) => q.id === shotId);
    if (feet !== Number(y.feet)) { if (y.plannedFeet == null) y.plannedFeet = y.feet; (y.adjustments = y.adjustments || []).push({ at: nowIso(), from: y.feet, to: feet, why: 'final length' }); y.feet = feet; }
    if (pos) { y.endLat = pos.lat; y.endLon = pos.lon; }
    y.status = 'done'; y.completedAt = nowIso(); y.startedAt = y.startedAt || y.completedAt;
    y.pipeUsed = pipeFor(y, s.settings.allowance);
  });
  toast(x.name + ' done: ' + feet + ' ft, ' + pipeFor({ feet }, store.get().settings.allowance) + ' ft of pipe.', 5000);
  ctx?.render?.();
}

export async function deleteShot(ctx, shotId) {
  const x = store.get().shots.find((y) => y.id === shotId);
  if (!x) return false;
  if (!(await confirmSheet('Delete ' + x.name + '?', 'The shot and its rod readings are removed. Photos and map markers stay. This cannot be undone.', 'Delete shot', true))) return false;
  store.update((s) => { s.shots = s.shots.filter((y) => y.id !== shotId); });
  toast(x.name + ' deleted.');
  ctx?.render?.();
  return true;
}

// ---------- rotation (hitch) ----------
export async function setupRotation(ctx) {
  if (!(await unlock())) return;
  const st = store.get().settings;
  const v = await form('My rotation', [
    { id: 'hitchStart', label: 'First day of this hitch (or the last one)', type: 'date', value: st.hitchStart || today(), required: true },
    { id: 'hitchOn', label: 'Days on', type: 'number', value: st.hitchOn ?? 17, required: true },
    { id: 'hitchOff', label: 'Days home between hitches', type: 'number', value: st.hitchOff ?? 7, required: true },
    { id: 'payRate', label: 'Hourly rate $ (optional, for the pay estimate)', type: 'number', value: st.payRate ?? '' },
    { id: 'perDiem', label: 'Per diem $ a day (optional)', type: 'number', value: st.perDiem ?? '' },
    { id: 'taxFiling', label: 'Take estimated taxes off the pay estimate', type: 'select', value: st.taxFiling ?? 'single', options: [['single', 'Yes, filing single'], ['', 'No, show pay before taxes']] },
    { id: 'stateTaxPct', label: 'State income tax % (0 if your state has none, e.g. Texas)', type: 'number', value: st.stateTaxPct ?? '' },
  ], { intro: 'The app counts the days of each hitch from this and keeps repeating it. Pay stays on this phone.' });
  if (!v) return;
  const on = Number(v.hitchOn), off = Number(v.hitchOff);
  if (!(on >= 1 && on <= 120) || !(off >= 0 && off <= 120)) { toast('Days on and days home must be numbers.'); return; }
  store.update((s) => Object.assign(s.settings, { hitchStart: v.hitchStart, hitchOn: on, hitchOff: off, payRate: v.payRate === '' ? '' : Number(v.payRate), perDiem: v.perDiem === '' ? '' : Number(v.perDiem), taxFiling: v.taxFiling, stateTaxPct: v.stateTaxPct === '' ? '' : Math.max(0, Math.min(20, Number(v.stateTaxPct) || 0)) }));
  toast('Rotation saved.');
  ctx?.render?.();
}

/** The hitch you are on, or while home, the one you just finished (offNow true). Null until the rotation is set. */
function currentHitch(day = today()) {
  const st = store.get().settings, rot = { start: st.hitchStart, on: st.hitchOn, off: st.hitchOff };
  const info = hitchInfo(day, rot);
  if (!info || info.onHitch) return info;
  return { ...hitchInfo(info.hitchStart, rot), offNow: true, daysToNext: info.daysToNext, nextStart: info.nextStart };
}
export { currentHitch };

/** End-of-hitch report: a text to the boss, or a PDF with the whole hitch. */
export async function hitchReportFlow(ctx) {
  const h = currentHitch();
  if (!h) { setupRotation(ctx); return; }
  const s = store.get();
  const t = hitchTotals(s, h.hitchStart, h.hitchEnd, { receipts: await allReceipts().catch(() => []) });
  const jobs = [...new Set(t.shotList.map((x) => s.jobs.find((j) => j.id === x.jobId)?.name).filter(Boolean))];
  actionSheet('End-of-hitch report', [
    { label: 'Text it to the boss', icon: '✉', hot: true, run: async () => {
      const v = await form('Text the hitch' + (s.settings.bossName ? ' to ' + s.settings.bossName : ''), [
        { id: 'phone', label: 'To (phone)', type: 'tel', value: s.settings.bossPhone || '', required: true },
        { id: 'body', label: 'Message', type: 'textarea', value: hitchText(t, { who: s.crew[0]?.name || '', jobs }) },
      ], { submit: 'Open in Messages', intro: 'Your texting app opens with this filled in. Nothing sends until you press send there.' });
      if (!v) return;
      if (!s.settings.bossPhone) store.update((x) => { x.settings.bossPhone = v.phone.trim(); });
      const a = document.createElement('a'); a.href = smsLink(v.phone, v.body); a.style.display = 'none';
      document.body.appendChild(a); a.click(); a.remove();
    } },
    { label: 'PDF report', icon: '▤', hot: true, run: async () => {
      toast('Making the PDF…', 8000);
      const rep = hitchReport(store.get(), h.hitchStart, h.hitchEnd, { photos: await allPhotos().catch(() => []), shopAddress: s.settings.shopAddress });
      rep.summary.crewHours = t.hours + ' (' + t.reg + ' regular, ' + t.ot + ' overtime)';
      if (!window.BoreLabNative?.exportPdf) { printReport(rep, 'BoreLab_Hitch_' + h.hitchStart); return; }
      let json = JSON.stringify(rep);
      while (json.length > 38000000 && rep.photos.length) { rep.photos.pop(); json = JSON.stringify(rep); }
      window.BoreLabNative.exportPdf('BoreLab_Hitch_' + h.hitchStart + '.pdf', json);
    } },
  ]);
}

// ---------- trenches, boxes and handholes ----------
const here = (pos) => coordText(pos.lat, pos.lon) + ' (±' + pos.accuracy + ' ft)';

/** Pick what kind of work to add: bore shot, trench, box or handhole. */
export function addWork(ctx) {
  actionSheet('What are you adding?', [
    { label: 'Bore shot', icon: KINDS.bore.letter, hot: true, run: () => addShot(ctx) },
    { label: 'Trench · start here (point A)', icon: KINDS.trench.letter, hot: true, run: () => startTrench(ctx) },
    { label: 'Plow · start here (point A)', icon: KINDS.plow.letter, hot: true, run: () => startTrench(ctx, 'plow') },
    { label: 'Box job here', icon: KINDS.box.letter, run: () => addSpotJob(ctx, 'box') },
    { label: 'Handhole job here', icon: KINDS.handhole.letter, run: () => addSpotJob(ctx, 'handhole') },
  ]);
}

/** Start a trench (or plowing) where you stand: point A is saved with its GPS coordinates. No length needed yet. */
export async function startTrench(ctx, kind = 'trench') {
  if (!KINDS[kind]?.walked) kind = 'trench';
  const word = kind === 'plow' ? 'plow' : 'trench';
  const fix = gps();
  const v = await form(kind === 'plow' ? 'Start plowing' : 'Start a trench', [
    { id: 'name', label: 'Name', value: nextName(store.get().shots, kind, { day: today() }), required: true },
    { id: 'pipeSize', label: 'Pipe / conduit size', type: 'select', value: '', options: PIPE_SIZES.map((x) => [x, x || 'Not set']) },
    { id: 'depth', label: 'Depth', value: '', placeholder: 'e.g. 24 in' },
    { id: 'notes', label: 'Notes', type: 'textarea', value: '', placeholder: 'Address, what it feeds, crossings…' },
  ], { submit: 'Start ' + word + ' here', intro: 'Point A is saved where you are standing now. You do not need the length yet: walk to the end and tap "End here", then type the real length when you have it.' });
  if (!v) return null;
  const pos = await fix;
  const id = uid(), now = nowIso();
  store.update((s) => {
    s.shots.push({ id, jobId: s.activeJobId, kind, ...v, feet: '', address: '', lat: pos?.lat ?? '', lon: pos?.lon ?? '', accuracy: pos?.accuracy ?? null, endLat: '', endLon: '', points: [], status: 'drilling', createdAt: now, startedAt: now, completedAt: '', scheduledDay: '' });
  });
  toast(pos ? v.name + ' started. Point A: ' + here(pos) : v.name + ' started, but there was no GPS fix. Tap "Point A here" when you have signal.', 8000);
  ctx?.render?.({ select: { type: 'shot', id } });
  return id;
}

/** Save a spot along a trench: a bend, or a box / handhole in the middle (also dropped as a map marker). */
export async function trenchPoint(ctx, shotId, what = 'point') {
  const x = store.get().shots.find((y) => y.id === shotId);
  if (!x) return;
  const pos = await gps();
  if (!pos) { toast('Could not get a GPS fix, so nothing was saved. Try again in a moment.'); return; }
  const label = what === 'point' ? 'Point' : store.markerName(what);
  store.update((s) => {
    const y = s.shots.find((q) => q.id === shotId);
    (y.points = y.points || []).push({ id: uid(), at: nowIso(), lat: pos.lat, lon: pos.lon, accuracy: pos.accuracy, label });
    if (what !== 'point') s.markers.push({ id: uid(), jobId: y.jobId, kind: what, name: y.name + ' ' + label.toLowerCase(), lat: pos.lat, lon: pos.lon, accuracy: pos.accuracy, notes: '', shotId, at: nowIso() });
    if (y.status === 'todo') { y.status = 'drilling'; y.startedAt = y.startedAt || nowIso(); }
  });
  const g = gpsFeet(store.get().shots.find((y) => y.id === shotId));
  toast(label + ' saved at ' + here(pos) + (g ? '. About ' + g + ' ft from point A so far.' : '.'), 6000);
  ctx?.render?.();
}

/** End of the trench: point B saved here, GPS length shown, real length typed now or later. */
export async function endTrench(ctx, shotId) {
  const x = store.get().shots.find((y) => y.id === shotId);
  if (!x) return;
  toast('Getting your GPS spot…', 15000);
  const pos = await gps();
  if (!pos) { toast('Could not get a GPS fix, so point B was not saved. Try again in a moment.'); return; }
  store.update((s) => {
    const y = s.shots.find((q) => q.id === shotId);
    y.endLat = pos.lat; y.endLon = pos.lon; y.endAccuracy = pos.accuracy;
  });
  const est = gpsFeet(store.get().shots.find((y) => y.id === shotId));
  toast('Point B saved: ' + here(pos), 6000);
  const v = await form('End of ' + x.name, [
    { id: 'feet', label: 'Actual length (ft)', type: 'number', value: feetOf(x) || '', hint: 'Leave it empty if you will measure it later. The ' + KINDS[kindOf(x)].short.toLowerCase() + ' shows "needs length" until you type it in.' },
  ], { submit: KINDS[kindOf(x)].short + ' done', intro: 'Point B: ' + here(pos) + '. By GPS it is about ' + est + ' ft from point A' + ((x.points || []).length ? ' along the points you saved' : '') + '.' });
  const feet = v ? Number(v.feet) : 0;
  store.update((s) => {
    const y = s.shots.find((q) => q.id === shotId);
    y.estFeet = est;
    if (v) { y.status = 'done'; y.completedAt = nowIso(); y.startedAt = y.startedAt || y.completedAt; }
    if (Number.isFinite(feet) && feet > 0) y.feet = feet;
  });
  if (v) toast(x.name + ' done' + (feet > 0 ? ': ' + feet + ' ft.' : '. Type the actual length when you have it.'), 6000);
  ctx?.render?.();
}

/** Type in (or fix) the real measured length of a trench. */
export async function trenchLength(ctx, shotId) {
  const x = store.get().shots.find((y) => y.id === shotId);
  if (!x) return;
  const est = gpsFeet(x);
  const v = await form('Actual length · ' + x.name, [
    { id: 'feet', label: 'Actual length (ft)', type: 'number', value: feetOf(x) || '', required: true },
  ], { submit: 'Save length', intro: est ? 'By GPS it is about ' + est + ' ft.' : '' });
  if (!v) return;
  const feet = Number(v.feet);
  if (!Number.isFinite(feet) || feet <= 0) { toast('Length must be a number of feet.'); return; }
  store.update((s) => { const y = s.shots.find((q) => q.id === shotId); y.feet = feet; y.estFeet = est || y.estFeet || ''; });
  toast(x.name + ': ' + feet + ' ft saved.');
  ctx?.render?.();
}

/** Move a trench's point A or point B to where you are standing. */
export async function trenchEnd(ctx, shotId, which) {
  const pos = await gps();
  if (!pos) { toast('Could not get a GPS fix. Try again in a moment.'); return; }
  store.update((s) => {
    const y = s.shots.find((q) => q.id === shotId);
    if (which === 'end') { y.endLat = pos.lat; y.endLon = pos.lon; y.endAccuracy = pos.accuracy; } else { y.lat = pos.lat; y.lon = pos.lon; y.accuracy = pos.accuracy; }
  });
  const t = store.get().shots.find((q) => q.id === shotId);
  toast((isTrench(t) ? 'Point ' + (which === 'end' ? 'B' : 'A') : 'Spot') + ' saved: ' + here(pos), 6000);
  ctx?.render?.();
}

/** A box or handhole job: one spot, a size, to do / done. */
export async function addSpotJob(ctx, kind) {
  const fix = gps();
  const v = await form(KINDS[kind].name + ' job', [
    { id: 'name', label: 'Name', value: nextName(store.jobShots(), kind, { jobId: store.get().activeJobId }), required: true },
    { id: 'size', label: 'Size', value: '', placeholder: kind === 'box' ? 'e.g. 24x36, 17x30' : 'e.g. 13x24' },
    { id: 'address', label: 'Address or cross street', value: '' },
    { id: 'notes', label: 'Notes', type: 'textarea', value: '' },
  ], { intro: 'Saved where you are standing now.' });
  if (!v) return null;
  const pos = await fix;
  const id = uid();
  store.update((s) => { s.shots.push({ id, jobId: s.activeJobId, kind, ...v, feet: '', pipeSize: '', depth: '', lat: pos?.lat ?? '', lon: pos?.lon ?? '', accuracy: pos?.accuracy ?? null, endLat: '', endLon: '', status: 'todo', createdAt: nowIso(), startedAt: '', completedAt: '', scheduledDay: '' }); });
  toast(v.name + ' added' + (pos ? ' at ' + here(pos) : '. No GPS fix yet.'), 6000);
  ctx?.render?.({ select: { type: 'shot', id } });
  return id;
}

/** Edit a trench, box or handhole (bore shots use the bore shot form). */
async function editWork(ctx, x) {
  const k = kindOf(x);
  const fields = [
    { id: 'kind', label: 'Type', type: 'select', value: k, options: Object.entries(KINDS).map(([key, d]) => [key, d.name]) },
    { id: 'name', label: 'Name', value: x.name, required: true },
  ];
  if (KINDS[k].walked) fields.push(
    { id: 'feet', label: 'Actual length (ft)', type: 'number', value: feetOf(x) || '', hint: gpsFeet(x) ? 'By GPS about ' + gpsFeet(x) + ' ft.' : '' },
    { id: 'pipeSize', label: 'Pipe / conduit size', type: 'select', value: x.pipeSize || '', options: PIPE_SIZES.map((p) => [p, p || 'Not set']) },
    { id: 'depth', label: 'Depth', value: x.depth || '' });
  else fields.push({ id: 'size', label: 'Size', value: x.size || '' });
  fields.push({ id: 'address', label: 'Address or cross street', value: x.address || '' }, { id: 'notes', label: 'Notes', type: 'textarea', value: x.notes || '' });
  const v = await form('Edit ' + KINDS[k].name.toLowerCase(), fields);
  if (!v) return null;
  if (v.feet !== undefined) { const f = Number(v.feet); v.feet = Number.isFinite(f) && f > 0 ? f : ''; }
  if (v.kind === 'bore' && !(Number(v.feet ?? x.feet) > 0)) { toast('A bore shot needs a length. Add it with Make longer or shorter.'); }
  store.update((s) => Object.assign(s.shots.find((y) => y.id === x.id), v));
  toast('Saved.');
  ctx?.render?.();
  return x.id;
}
