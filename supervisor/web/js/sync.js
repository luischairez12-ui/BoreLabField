// Reads crews' data with the Field app's crew sync (same Firebase project, same crew codes).
// The Supervisor joins each crew it follows as a member named "<your name> (Supervisor)", so it
// shows in the Field app's crew list and the crew owner can remove it like anyone else.
// It only reads: it never sends jobs, shots or hours to a crew, and it never asks for anyone's location.
//
// Each crew's records are kept on this phone too, so the board opens with no signal.

import * as store from './store.js';
import { FIREBASE_CONFIG } from './shared/crew-config.js';
import { applyRemote, cleanCode } from './shared/crewmerge.js';
import { nowIso } from './shared/util.js';

export const SHARED_COLS = ['jobs', 'shots', 'markers', 'timeEntries', 'crew', 'gear', 'contacts', 'notes', 'breakdowns', 'manuals'];
export const emptyCrewData = () => ({ ...Object.fromEntries(SHARED_COLS.map((c) => [c, []])), tickets: {}, lastAt: '', name: '' });

const CACHE = 'borelabs-supervisor-crew-';
let fb = null, db = null, me = '';
const crews = new Map(); // code -> { data, status, error, stop }
const listeners = new Set();
let saveTimer = null;
const dirty = new Set();

export const configured = () => !!(FIREBASE_CONFIG && FIREBASE_CONFIG.projectId && FIREBASE_CONFIG.apiKey);
export const onChange = (fn) => (listeners.add(fn), () => listeners.delete(fn));
let changeTimer = null;
function changed() { clearTimeout(changeTimer); changeTimer = setTimeout(() => { for (const f of listeners) f(); }, 400); }

/** This crew's records (always an object, empty until the first sync). */
export function data(code) {
  if (!crews.has(code)) crews.set(code, { data: loadCache(code), status: 'off', error: '', stop: null });
  return crews.get(code).data;
}
export const status = (code) => crews.get(code) || { status: 'off', error: '' };

function loadCache(code) {
  try { const raw = localStorage.getItem(CACHE + code); if (raw) return { ...emptyCrewData(), ...JSON.parse(raw) }; } catch (_) { /* none */ }
  return emptyCrewData();
}
function saveSoon(code) {
  dirty.add(code);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    for (const c of dirty) { try { localStorage.setItem(CACHE + c, JSON.stringify(crews.get(c)?.data || emptyCrewData())); } catch (_) { /* phone storage full: still works online */ } }
    dirty.clear();
  }, 1500);
}

/**
 * Applies one batch of Firestore changes to a crew's records. Pure (tested in Node).
 * changes: [{ col, id, json (null = deleted), at }]
 */
export function applyChanges(d, changes) {
  const n = applyRemote(d, changes.map(({ col, id, json }) => ({ col, id, json })));
  for (const c of changes) { const at = Number(c.at) ? new Date(Number(c.at)).toISOString() : ''; if (at > (d.lastAt || '')) d.lastAt = at; }
  return n;
}

async function boot() {
  if (db) return;
  if (!configured()) throw new Error('Crew sync is not set up in this build.');
  fb = await import('../vendor/firebase/firebase.js');
  // Its own Firebase app name, so it never shares a sign-in with the Field app on the same phone or web address.
  const app = fb.initializeApp(FIREBASE_CONFIG, 'borelabs-supervisor');
  try { db = fb.initializeFirestore(app, { localCache: fb.persistentLocalCache({ tabManager: fb.persistentMultipleTabManager() }) }); }
  catch (_) { db = fb.initializeFirestore(app, {}); }
  const auth = fb.initializeAuth(app, { persistence: [fb.indexedDBLocalPersistence, fb.browserLocalPersistence] });
  if (FIREBASE_CONFIG.emulatorHost) {
    fb.connectFirestoreEmulator(db, FIREBASE_CONFIG.emulatorHost, 8080);
    fb.connectAuthEmulator(auth, 'http://' + FIREBASE_CONFIG.emulatorHost + ':9099', { disableWarnings: true });
  }
  me = await new Promise((resolve, reject) => {
    const off = fb.onAuthStateChanged(auth, (u) => {
      if (u) { off(); resolve(u.uid); return; }
      fb.signInAnonymously(auth).catch((e) => { off(); reject(new Error(navigator.onLine === false ? 'Needs signal the first time.' : (e.code || e.message))); });
    });
  });
}

/** Adds a crew by its code. Checks the code, joins as the supervisor, and starts reading. */
export async function addCrew(rawCode, label) {
  const code = cleanCode(rawCode);
  if (code.length !== 12) throw new Error('A crew code has 12 letters and numbers.');
  if (store.crewByCode(code)) throw new Error('You already follow that crew.');
  await boot();
  let snap;
  try { snap = await fb.getDoc(fb.doc(db, 'crews', code)); } catch (e) { throw new Error(e.code === 'unavailable' ? 'Needs signal to add a crew.' : 'Could not check that code.'); }
  if (!snap.exists()) throw new Error('No crew has that code. Check it with the crew.');
  if ((snap.data().banned || []).includes(me)) throw new Error('This phone was removed from that crew. Ask the crew owner.');
  const myName = store.get().settings.myName || 'Supervisor';
  await fb.setDoc(fb.doc(db, 'crews', code, 'members', me), { name: myName + ' (Supervisor)', joinedAt: nowIso(), role: 'supervisor' });
  const name = label || snap.data().name || 'Crew';
  store.update((s) => { s.crews.push({ code, label: name, color: store.nextColor(), hitchStart: '', hitchOn: 17, hitchOff: 7, addedAt: nowIso() }); });
  follow(code);
  return name;
}

/** Stops following a crew and forgets its records on this phone. */
export async function removeCrew(code) {
  const c = crews.get(code);
  if (c?.stop) c.stop();
  crews.delete(code);
  try { localStorage.removeItem(CACHE + code); } catch (_) { /* ignore */ }
  const wasSample = store.crewByCode(code)?.sample;
  store.update((s) => { s.crews = s.crews.filter((x) => x.code !== code); });
  if (!wasSample && db) { try { await fb.deleteDoc(fb.doc(db, 'crews', code, 'members', me)); } catch (_) { /* offline: the crew owner can remove it */ } }
  changed();
}

function setStatus(code, st, error = '') { const c = crews.get(code); if (c) { c.status = st; c.error = error; } changed(); }

function follow(code) {
  data(code);
  const c = crews.get(code);
  if (c.stop) return;
  setStatus(code, 'connecting');
  c.stop = fb.onSnapshot(fb.collection(db, 'crews', code, 'items'), { includeMetadataChanges: true }, (snap) => {
    const changes = snap.docChanges().map((ch) => { const d = ch.doc.data(); return { col: d.col, id: d.id, json: ch.type === 'removed' || d.del ? null : d.json, at: d.at }; });
    if (changes.length) { applyChanges(c.data, changes); saveSoon(code); }
    setStatus(code, snap.metadata.fromCache ? 'offline' : 'synced');
  }, (e) => setStatus(code, e.code === 'permission-denied' ? 'removed' : 'error', e.code === 'permission-denied' ? 'This phone is no longer in that crew. Ask the crew owner to add it back.' : (e.code || e.message)));
}

/** Starts reading every crew you follow. Safe to call more than once. */
export async function start() {
  const list = store.get().crews.filter((c) => !c.sample);
  for (const c of store.get().crews) data(c.code);
  if (!list.length || !configured()) { changed(); return; }
  try { await boot(); } catch (e) { for (const c of list) setStatus(c.code, 'error', e.message); return; }
  for (const c of list) follow(c.code);
}

const photoCache = new Map();
/** A crew's photos (loaded when asked for, since they are big). Resolves to [] with no signal. */
export async function photos(code, { refresh = false } = {}) {
  if (store.crewByCode(code)?.sample) return [];
  if (photoCache.has(code) && !refresh) return photoCache.get(code);
  try {
    await boot();
    const snap = await fb.getDocs(fb.collection(db, 'crews', code, 'photos'));
    const list = [];
    for (const d of snap.docs) { const x = d.data(); if (x.del || !x.json) continue; try { list.push(JSON.parse(x.json)); } catch (_) { /* bad record */ } }
    photoCache.set(code, list);
    return list;
  } catch (_) { return photoCache.get(code) || []; }
}

/** Sample crews so the app can be tried before any real crew is added. */
export function loadSamples(samples) {
  store.update((s) => {
    for (const x of samples) if (!s.crews.some((c) => c.code === x.code)) s.crews.push(x.crew);
  });
  for (const x of samples) { crews.set(x.code, { data: x.data, status: 'sample', error: '', stop: null }); try { localStorage.setItem(CACHE + x.code, JSON.stringify(x.data)); } catch (_) { /* ignore */ } }
  changed();
}
