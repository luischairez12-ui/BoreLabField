// Crew sync: up to a whole crew sharing one set of jobs, shots, markers, hours and photos.
// Every phone keeps working with no signal. Changes wait on the phone and go up (and come down)
// by themselves when there is signal. Uses Google Firebase (free plan); the connection details
// are in crew-config.js and the setup steps in docs/crew-sync.md.
//
// Firestore layout:
//   crews/{CODE}                 { name, owner, createdAt, banned: [uid] }
//   crews/{CODE}/members/{uid}   { name, joinedAt }
//   crews/{CODE}/items/{key}     { col, id, json, del, at, by }   one per shared record
//   crews/{CODE}/photos/{key}    { id, json, del, at, by }        one per photo

import * as store from './store.js';
import { FIREBASE_CONFIG } from './crew-config.js';
import { localRecords, diff, applyRemote, untouchedStarterJob, keyOf, DEL, newCrewCode, cleanCode } from './crewmerge.js';
import { allPhotos, savePhoto, deletePhoto } from './media.js';
import { nowIso } from './util.js';

const PHOTO_MAX = 900000; // Firestore's limit per record is 1 MB

let fb = null, db = null, me = '';
let stops = [], ready = false, photosReady = false, timer = null, readyTimer = null;
const known = new Map(), knownPhotos = new Map(), skipped = new Set();
let status = { state: 'off', pending: false, error: '' };
const statusFns = new Set();
let onRemote = () => {};

export const configured = () => !!(FIREBASE_CONFIG && FIREBASE_CONFIG.projectId && FIREBASE_CONFIG.apiKey);
export const crewInfo = () => store.get().settings.crewSync || null;
export const myId = () => me;
export const getStatus = () => status;
export const onStatus = (fn) => (statusFns.add(fn), () => statusFns.delete(fn));
/** Called after changes from the crew land on this phone, so the screen can redraw. */
export const onRemoteChange = (fn) => { onRemote = fn; };

function setStatus(patch) { status = { ...status, ...patch }; for (const f of statusFns) f(status); }

async function boot() {
  if (db) return;
  if (!configured()) throw new Error('Crew sync is not set up in this build yet.');
  fb = await import('../vendor/firebase/firebase.js');
  const app = fb.initializeApp(FIREBASE_CONFIG);
  try { db = fb.initializeFirestore(app, { localCache: fb.persistentLocalCache({ tabManager: fb.persistentMultipleTabManager() }) }); }
  catch (_) { db = fb.initializeFirestore(app, {}); }
  // No sign-in popups (they would need Google's scripts): a silent, saved, per-phone sign-in only.
  const auth = fb.initializeAuth(app, { persistence: [fb.indexedDBLocalPersistence, fb.browserLocalPersistence] });
  if (FIREBASE_CONFIG.emulatorHost) { // only for testing on a computer
    fb.connectFirestoreEmulator(db, FIREBASE_CONFIG.emulatorHost, 8080);
    fb.connectAuthEmulator(auth, 'http://' + FIREBASE_CONFIG.emulatorHost + ':9099', { disableWarnings: true });
  }
  me = await new Promise((resolve, reject) => {
    const off = fb.onAuthStateChanged(auth, (u) => {
      if (u) { off(); resolve(u.uid); return; }
      fb.signInAnonymously(auth).catch((e) => { off(); reject(new Error(navigator.onLine === false ? 'Needs signal the first time.' : /configuration-not-found|operation-not-allowed|admin-restricted/.test(e.code || '') ? 'Firebase sign-in is not switched on yet: Authentication > Sign-in method > Anonymous.' : (e.code || e.message))); });
    });
  });
}

const crewRef = (code) => fb.doc(db, 'crews', code);
const memberRef = (code, uid) => fb.doc(db, 'crews', code, 'members', uid);

/** Starts a new crew with this phone as the owner. Returns the crew code. */
export async function createCrew(crewName, myName) {
  await boot();
  const code = newCrewCode();
  const b = fb.writeBatch(db);
  b.set(crewRef(code), { name: crewName, owner: me, createdAt: nowIso(), banned: [] });
  b.set(memberRef(code, me), { name: myName, joinedAt: nowIso() });
  try { await b.commit(); } catch (e) { throw new Error(e.code === 'permission-denied' ? 'Firebase said no. Check the database rules were pasted and published.' : e.code === 'not-found' || /not been used|disabled/.test(e.message || '') ? 'The Firebase database is not made yet: Firestore Database > Create database.' : (e.code || e.message)); }
  joined(code, crewName, myName, true);
  return code;
}

/** Joins an existing crew by its code. */
export async function joinCrew(rawCode, myName) {
  await boot();
  const code = cleanCode(rawCode);
  if (code.length !== 12) throw new Error('A crew code has 12 letters and numbers.');
  let snap;
  try { snap = await fb.getDoc(crewRef(code)); } catch (e) { throw new Error(e.code === 'unavailable' ? 'Needs signal to join.' : 'Could not check that code.'); }
  if (!snap.exists()) throw new Error('No crew has that code. Check it with whoever sent it.');
  if ((snap.data().banned || []).includes(me)) throw new Error('This phone was removed from that crew. Ask the crew owner.');
  await fb.setDoc(memberRef(code, me), { name: myName, joinedAt: nowIso() });
  joined(code, snap.data().name || 'Crew', myName, snap.data().owner === me);
}

function joined(code, crewName, myName, owner) {
  store.update((s) => {
    s.settings.crewSync = { code, crewName, myName, owner, joinedAt: nowIso() };
    if (!s.crew.some((c) => c.name.toLowerCase() === myName.toLowerCase())) s.crew.push({ id: 'm-' + me, name: myName, title: '', phone: '' });
  });
  start();
}

/** Stops syncing on this phone. Everything already here stays here. */
export async function leaveCrew() {
  const c = crewInfo();
  stop();
  if (c && db) { try { await fb.deleteDoc(memberRef(c.code, me)); } catch (_) { /* offline: the owner can remove it */ } }
  store.update((s) => { s.settings.crewSync = null; });
  setStatus({ state: 'off', pending: false, error: '' });
}

export async function members() {
  const c = crewInfo();
  if (!c) return [];
  await boot();
  const [crew, list] = await Promise.all([fb.getDoc(crewRef(c.code)), fb.getDocs(fb.collection(db, 'crews', c.code, 'members'))]);
  const owner = crew.data()?.owner;
  return list.docs.map((d) => ({ uid: d.id, name: d.data().name || 'Crew', owner: d.id === owner, me: d.id === me }));
}

/** Owner only: takes a phone out of the crew so it cannot get back in with the code. */
export async function removeMember(uid) {
  const c = crewInfo();
  await boot();
  const crew = await fb.getDoc(crewRef(c.code));
  const banned = [...new Set([...(crew.data()?.banned || []), uid])];
  const b = fb.writeBatch(db);
  b.set(crewRef(c.code), { banned }, { merge: true });
  b.delete(memberRef(c.code, uid));
  await b.commit();
}

function removed() { stop(); setStatus({ state: 'removed', pending: false, error: 'This phone is no longer in the crew. Your data is still here.' }); }

function stop() {
  for (const s of stops) try { s(); } catch (_) { /* ignore */ }
  stops = []; ready = false; photosReady = false; known.clear(); knownPhotos.clear();
  clearTimeout(timer); clearTimeout(readyTimer);
}

/** Starts syncing if this phone is in a crew. Safe to call more than once. */
export async function start() {
  const c = crewInfo();
  if (!c || !configured()) return;
  stop();
  setStatus({ state: 'connecting', error: '' });
  try { await boot(); } catch (e) { setStatus({ state: 'error', error: e.message }); return; }

  const failed = (e) => { if (e.code === 'permission-denied') removed(); else setStatus({ state: 'error', error: e.code || e.message }); };

  stops.push(fb.onSnapshot(fb.collection(db, 'crews', c.code, 'items'), { includeMetadataChanges: true }, (snap) => {
    const changes = [];
    const local = ready ? localRecords(store.get()) : null;
    for (const ch of snap.docChanges()) {
      const d = ch.doc.data();
      const json = ch.type === 'removed' || d.del ? null : d.json;
      if (known.get(ch.doc.id) === (json ?? DEL)) continue; // our own write coming back
      const was = known.get(ch.doc.id);
      known.set(ch.doc.id, json ?? DEL);
      // Changed on this phone in the last second or two and not sent yet (e.g. just tapped Done):
      // keep this phone's version. The next push sends it, so the crew ends up with it too.
      if (local && was !== undefined && json != null && local.get(ch.doc.id) && local.get(ch.doc.id).json !== was) continue;
      changes.push({ col: d.col, id: d.id, json });
    }
    const first = !ready;
    if (first && snap.metadata.fromCache && snap.empty) {
      // Nothing saved yet: wait a little for the crew's data before sending this phone's.
      clearTimeout(readyTimer);
      readyTimer = setTimeout(() => { if (!ready) { ready = true; push(); } }, 8000);
    } else if (first) ready = true;
    if (changes.length || (first && ready)) {
      store.update((s) => {
        applyRemote(s, changes);
        if (first && ready) {
          // Do not hand the crew this phone's empty starter job when the crew already has jobs.
          const starter = untouchedStarterJob(s);
          if (starter && s.jobs.length > 1 && !known.has(keyOf('jobs', starter.id))) s.jobs = s.jobs.filter((j) => j.id !== starter.id);
        }
        if (!s.jobs.some((j) => j.id === s.activeJobId)) s.activeJobId = s.jobs.find((j) => !j.archived)?.id || s.jobs[0]?.id || '';
      });
      if (changes.length) onRemote();
    }
    if (ready && first) push();
    setStatus({ state: snap.metadata.fromCache ? 'offline' : 'synced', pending: snap.metadata.hasPendingWrites });
  }, failed));

  stops.push(fb.onSnapshot(fb.collection(db, 'crews', c.code, 'photos'), async (snap) => {
    const have = new Set((await allPhotos()).map((p) => p.id));
    let n = 0;
    for (const ch of snap.docChanges()) {
      const d = ch.doc.data();
      const gone = ch.type === 'removed' || d.del;
      knownPhotos.set(d.id, !gone);
      if (gone && have.has(d.id)) { await deletePhoto(d.id); n++; }
      if (!gone && !have.has(d.id)) { try { await savePhoto(JSON.parse(d.json)); n++; } catch (_) { /* bad record */ } }
    }
    photosReady = true;
    if (n) onRemote();
    pushPhotos();
  }, failed));

  const unsub = store.subscribe(() => { clearTimeout(timer); timer = setTimeout(push, 1200); });
  const onPhotos = () => setTimeout(pushPhotos, 300);
  window.addEventListener('borelab-photos', onPhotos);
  stops.push(unsub, () => window.removeEventListener('borelab-photos', onPhotos));
}

/** Sends this phone's changes up. With no signal they wait on the phone and go later. */
function push() {
  const c = crewInfo();
  if (!ready || !c || !db) return;
  const { puts, dels } = diff(localRecords(store.get()), known);
  if (!puts.length && !dels.length) return;
  const items = fb.collection(db, 'crews', c.code, 'items');
  const at = Date.now();
  const writes = [
    ...puts.map((p) => [p.key, { col: p.col, id: p.id, json: p.json, del: false, at, by: me }, p.json]),
    ...dels.map((d) => [d.key, { col: d.col, id: d.id, json: '', del: true, at, by: me }, DEL]),
  ];
  for (let i = 0; i < writes.length; i += 400) {
    const b = fb.writeBatch(db);
    for (const [key, data, mark] of writes.slice(i, i + 400)) { b.set(fb.doc(items, key), data); known.set(key, mark); }
    b.commit().catch((e) => { if (e.code === 'permission-denied') removed(); });
  }
  setStatus({ pending: true });
}

async function pushPhotos() {
  const c = crewInfo();
  if (!photosReady || !c || !db) return;
  const all = await allPhotos();
  const ids = new Set(all.map((p) => p.id));
  const col = fb.collection(db, 'crews', c.code, 'photos');
  const at = Date.now();
  for (const p of all) {
    if (knownPhotos.has(p.id) || skipped.has(p.id)) continue;
    const json = JSON.stringify(p);
    if (json.length > PHOTO_MAX) { skipped.add(p.id); continue; }
    knownPhotos.set(p.id, true);
    fb.setDoc(fb.doc(col, keyOf('p', p.id)), { id: p.id, json, del: false, at, by: me }).catch(() => knownPhotos.delete(p.id));
  }
  for (const [id, live] of knownPhotos) {
    if (live && !ids.has(id)) { knownPhotos.set(id, false); fb.setDoc(fb.doc(col, keyOf('p', id)), { id, json: '', del: true, at, by: me }).catch(() => {}); }
  }
}
