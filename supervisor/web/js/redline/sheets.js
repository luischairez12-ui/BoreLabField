// Redline sheets on this phone (IndexedDB). Two stores: 'sheets' holds the marks and a small
// preview; 'images' holds the full plan picture, which is only read when a sheet is opened.

import { uid, nowIso } from '../shared/util.js';

const DB = 'borelabs-supervisor-redlines';
function open() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('This phone cannot save sheets.'));
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      if (!r.result.objectStoreNames.contains('sheets')) r.result.createObjectStore('sheets', { keyPath: 'id' });
      if (!r.result.objectStoreNames.contains('images')) r.result.createObjectStore('images', { keyPath: 'id' });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function run(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode), req = fn(tx.objectStore(store));
    tx.oncomplete = () => { db.close(); resolve(req?.result); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

export const listSheets = () => run('sheets', 'readonly', (s) => s.getAll()).then((l) => (l || []).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))).catch(() => []);
export const getSheet = (id) => run('sheets', 'readonly', (s) => s.get(id));
export const getImage = (id) => run('images', 'readonly', (s) => s.get(id)).then((r) => r?.dataUrl || '');
// 'borelabs-sheets' tells the Drive backup that a sheet changed.
const changed = (r) => { try { window.dispatchEvent(new Event('borelabs-sheets')); } catch (_) { /* Node */ } return r; };
export const putSheet = (sheet) => run('sheets', 'readwrite', (s) => s.put({ ...sheet, updatedAt: nowIso() })).then(changed);
export const putImage = (id, dataUrl) => run('images', 'readwrite', (s) => s.put({ id, dataUrl }));
export async function deleteSheet(id) { await run('sheets', 'readwrite', (s) => s.delete(id)); await run('images', 'readwrite', (s) => s.delete(id)).catch(() => {}); }
export const allImages = () => run('images', 'readonly', (s) => s.getAll()).catch(() => []);

/** Saves a new sheet from a picture. meta: { title, source, crewCode, jobId, shotIds, page } */
export async function createSheet(dataUrl, w, h, meta) {
  const id = uid();
  await putImage(id, dataUrl);
  const sheet = { ...meta, id, w, h, marks: Array.isArray(meta.marks) ? meta.marks : [], createdAt: nowIso(), thumb: await thumbOf(dataUrl) };
  await putSheet(sheet);
  return sheet;
}

/** Small preview picture for the sheet list. */
export function thumbOf(src, max = 240) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', 0.7));
    };
    img.onerror = () => resolve('');
    img.src = src;
  });
}
