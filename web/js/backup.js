// Google Drive backup and restore.
//
// On the phone, the Android side (DriveBackupBridge) keeps one file, BoreLab-backup.json, in the
// Google Drive folder the user picked once, and this file rewrites it automatically after changes.
// In a plain browser (for previews) there is no Drive bridge, so only manual export works there.

import * as store from './store.js';
import { allPhotos, allReceipts, savePhoto, saveReceipt } from './media.js';
import { fromLegacy } from './migrate.js';
import { nowIso } from './util.js';

const drive = () => (typeof window !== 'undefined' ? window.BoreLabDrive : null);
export const hasDrive = () => !!drive();
export const driveConnected = () => { try { return !!drive()?.isConnected(); } catch (_) { return false; } };
export const driveName = () => { try { return drive()?.locationName() || ''; } catch (_) { return ''; } };

let onChange = () => {};
export const onBackupChange = (fn) => { onChange = fn; };

let pendingWrite = null, timer = null, lastFingerprint = '';

export async function buildBackup() {
  const [photos, receipts] = await Promise.all([allPhotos(), allReceipts()]);
  return { type: 'borelab-backup', version: 5, app: 'BoreLab Field', createdAt: nowIso(), state: store.get(), photos, receipts };
}

export function connectDrive() {
  if (!drive()) return Promise.resolve({ ok: false, error: 'Google Drive backup works in the phone app.' });
  return new Promise((resolve) => {
    window.BoreLabBackupNative.onConnected = (raw) => {
      const r = safeJson(raw);
      if (r.ok) backupNow();
      onChange(); resolve(r);
    };
    drive().connect();
  });
}

export function disconnectDrive() { try { drive()?.disconnect(); } catch (_) { /* ignore */ } onChange(); }

export async function backupNow() {
  if (!driveConnected()) return { ok: false, error: 'Google Drive is not connected yet.' };
  if (pendingWrite) return pendingWrite;
  pendingWrite = (async () => {
    const body = JSON.stringify(await buildBackup());
    return new Promise((resolve) => {
      window.BoreLabBackupNative.onWritten = (raw) => {
        const r = safeJson(raw);
        store.update((s) => { s.settings.backup.lastAt = r.ok ? nowIso() : s.settings.backup.lastAt; s.settings.backup.lastError = r.ok ? '' : (r.error || 'Backup failed'); });
        pendingWrite = null; onChange(); resolve(r);
      };
      drive().write(body);
    });
  })();
  return pendingWrite;
}

/** Called after every change. Waits for things to settle, then backs up once. */
export function scheduleAutoBackup() {
  if (!driveConnected() || !store.get().settings.backup.auto) return;
  const fp = store.get().updatedAt || '';
  if (fp === lastFingerprint) return;
  clearTimeout(timer);
  timer = setTimeout(() => { lastFingerprint = fp; backupNow(); }, 45000);
}

/** Restores a backup file from this app or from the old BoreLab Field app. */
export async function restoreFrom(text) {
  const obj = JSON.parse(text);
  if (!obj || obj.type !== 'borelab-backup' || !obj.state) throw new Error('This file is not a BoreLab backup.');
  const next = obj.state.version === 2 ? obj.state : fromLegacy(obj.state);
  let photos = 0, receipts = 0;
  for (const p of Array.isArray(obj.photos) ? obj.photos : []) {
    if (p && typeof p.id === 'string' && typeof p.dataUrl === 'string' && p.dataUrl.startsWith('data:image/')) { await savePhoto(p); photos++; }
  }
  for (const r of Array.isArray(obj.receipts) ? obj.receipts : []) {
    if (r && typeof r.id === 'string') { await saveReceipt(r); receipts++; }
  }
  store.replaceAll(next);
  return { shots: next.shots.length, jobs: next.jobs.length, photos, receipts };
}

function safeJson(raw) { try { return typeof raw === 'string' ? JSON.parse(raw) : raw || {}; } catch (_) { return {}; } }

if (typeof window !== 'undefined') window.BoreLabBackupNative = window.BoreLabBackupNative || { onConnected() {}, onWritten() {} };

/**
 * iPhone / browser backup, in two steps so the share sheet opens straight from a tap
 * (Safari only allows sharing right after a tap):
 *   1. prepareBackupFile() gathers everything into BoreLab-backup-<date>.json.
 *   2. shareBackupFile(file) hands it to the share sheet (Save to Files, Google Drive app,
 *      AirDrop, email), or downloads it where there is no share sheet.
 * The same file restores on either phone with "Restore from a backup file".
 */
export async function prepareBackupFile() {
  const body = JSON.stringify(await buildBackup());
  return new File([body], 'BoreLab-backup-' + nowIso().slice(0, 10) + '.json', { type: 'application/json' });
}

export async function shareBackupFile(file) {
  let how = 'download';
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'BoreLab backup' }); how = 'share'; }
    catch (e) { if (e?.name === 'AbortError') return { ok: false, cancelled: true }; }
  }
  if (how === 'download') {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a'); a.href = url; a.download = file.name; a.style.display = 'none';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  store.update((s) => { s.settings.backup.lastFileAt = nowIso(); });
  onChange();
  return { ok: true, how };
}

/** Days since the last backup of any kind, or null if never. */
export function daysSinceBackup() {
  const b = store.get().settings.backup;
  const last = [b.lastAt, b.lastFileAt].filter(Boolean).sort().pop();
  return last ? Math.floor((Date.now() - Date.parse(last)) / 864e5) : null;
}
