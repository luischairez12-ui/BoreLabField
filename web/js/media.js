// Photos and receipts, stored in IndexedDB on the phone.
// These are the same databases the old app used, so old photos and receipts show up as they are.

import { uid, nowIso } from './util.js';

function open(name, store) {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('Photo storage is not available on this device.'));
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(store)) r.result.createObjectStore(store, { keyPath: 'id' }); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function run(name, store, mode, fn) {
  const db = await open(name, store);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode), st = tx.objectStore(store);
    const req = fn(st);
    tx.oncomplete = () => { db.close(); resolve(req?.result); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

const P = ['borelab-photos-v1', 'photos'];
const R = ['borelab-receipts-v1', 'receipts'];

export const allPhotos = () => run(...P, 'readonly', (s) => s.getAll()).catch(() => []);
// 'borelab-photos' tells crew sync that photos changed on this phone.
const changed = (r) => { try { window.dispatchEvent(new Event('borelab-photos')); } catch (_) { /* Node tests */ } return r; };
export const savePhoto = (rec) => run(...P, 'readwrite', (s) => s.put(rec)).then(changed);
export const deletePhoto = (id) => run(...P, 'readwrite', (s) => s.delete(id)).then(changed);
export const allReceipts = () => run(...R, 'readonly', (s) => s.getAll()).catch(() => []);
export const saveReceipt = (rec) => run(...R, 'readwrite', (s) => s.put(rec));

/** Shrinks a picked image so phone storage and backups stay small. */
export function fileToDataUrl(file, maxSide = 1600, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      if (!String(file.type).startsWith('image/')) return resolve(reader.result);
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, maxSide / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => resolve(reader.result);
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/** Opens the camera (or gallery) and resolves with a data URL, or null if cancelled. */
export function pickImage({ camera = true, accept = 'image/*' } = {}) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = accept;
    if (camera) input.setAttribute('capture', 'environment');
    input.onchange = async () => {
      const f = input.files && input.files[0];
      if (!f) return resolve(null);
      try { resolve({ dataUrl: await fileToDataUrl(f), mime: f.type || 'image/jpeg', name: f.name }); } catch (_) { resolve(null); }
    };
    input.click();
  });
}

export function newPhoto({ dataUrl, jobId, shotId = '', markerId = '', pos = null, kind = 'field' }) {
  return { id: uid(), jobId, shotId, fieldPinId: markerId, kind, addedAt: nowIso(), lat: pos?.lat ?? null, lon: pos?.lon ?? null, accuracy: pos?.accuracy ?? null, dataUrl };
}
