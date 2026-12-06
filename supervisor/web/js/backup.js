// Backup of what only lives on this phone: your settings, the crews you follow with their rotations,
// and every redline sheet. Crew records are not in it: they come back from crew sync.
// Android: one file kept up to date in Google Drive (same as the Field app). iPhone: Save backup file.

import * as store from './store.js';
import { listSheets, allImages, putSheet, putImage } from './redline/sheets.js';
import { nowIso } from './shared/util.js';

const drive = () => (typeof window !== 'undefined' ? window.BoreLabDrive : null);
export const hasDrive = () => !!drive();
export const driveConnected = () => { try { return !!drive()?.isConnected(); } catch (_) { return false; } };
export const driveName = () => { try { return drive()?.locationName() || ''; } catch (_) { return ''; } };

let pending = null, timer = null, lastFp = '';

export async function buildBackup() {
  const [sheets, images] = await Promise.all([listSheets(), allImages()]);
  return { type: 'borelabs-supervisor-backup', version: 1, app: 'BoreLabs Supervisor', createdAt: nowIso(), state: store.get(), sheets, images };
}

if (typeof window !== 'undefined') window.BoreLabBackupNative = window.BoreLabBackupNative || { onConnected() {}, onWritten() {} };
const parse = (raw) => { try { return typeof raw === 'string' ? JSON.parse(raw) : raw || {}; } catch (_) { return {}; } };

export function connectDrive() {
  if (!drive()) return Promise.resolve({ ok: false, error: 'Google Drive backup works in the Android app.' });
  return new Promise((resolve) => { window.BoreLabBackupNative.onConnected = (raw) => { const r = parse(raw); if (r.ok) backupNow(); resolve(r); }; drive().connect(); });
}
export function disconnectDrive() { try { drive()?.disconnect(); } catch (_) { /* ignore */ } }

export async function backupNow() {
  if (!driveConnected()) return { ok: false, error: 'Google Drive is not connected yet.' };
  if (pending) return pending;
  pending = (async () => {
    const body = JSON.stringify(await buildBackup());
    return new Promise((resolve) => {
      window.BoreLabBackupNative.onWritten = (raw) => {
        const r = parse(raw);
        store.update((s) => { if (r.ok) s.settings.backup.lastAt = nowIso(); s.settings.backup.lastError = r.ok ? '' : r.error || 'Backup failed'; });
        pending = null; resolve(r);
      };
      drive().write(body);
    });
  })();
  return pending;
}

/** After changes settle (settings or a sheet saved), back up once. */
export function scheduleAutoBackup() {
  if (!driveConnected() || !store.get().settings.backup.auto) return;
  const fp = String(Date.now());
  clearTimeout(timer);
  timer = setTimeout(() => { if (fp !== lastFp) { lastFp = fp; backupNow(); } }, 60000);
}

export async function backupFile() {
  const body = JSON.stringify(await buildBackup());
  return new File([body], 'BoreLabs-Supervisor-backup-' + nowIso().slice(0, 10) + '.json', { type: 'application/json' });
}

export async function restoreFrom(text) {
  const obj = JSON.parse(text);
  if (!obj || obj.type !== 'borelabs-supervisor-backup' || !obj.state) throw new Error('This file is not a BoreLabs Supervisor backup.');
  let n = 0;
  for (const im of Array.isArray(obj.images) ? obj.images : []) if (im && typeof im.id === 'string' && String(im.dataUrl).startsWith('data:image/')) await putImage(im.id, im.dataUrl);
  for (const s of Array.isArray(obj.sheets) ? obj.sheets : []) if (s && typeof s.id === 'string') { await putSheet(s); n++; }
  const keepSide = store.get().settings;
  store.replaceAll({ ...obj.state, settings: { ...obj.state.settings, side: keepSide.side, tabTop: keepSide.tabTop } });
  return { crews: store.get().crews.length, sheets: n };
}
