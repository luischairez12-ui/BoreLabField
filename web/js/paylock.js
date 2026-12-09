// Pay privacy lock: hides pay, per diem, take-home and receipt amounts until the PIN is typed.
// Unlocking lasts until the app goes to the background or 10 minutes pass, then it locks again.

import * as store from './store.js';
import { money as plainMoney } from './util.js';
import { toast, closeSheet, confirmSheet } from './ui.js';
import { PIN_LENGTH, HIDDEN, validPin, checkPin, hasPin, newPinSettings, lockoutMs } from './pin.js';

const OPEN_FOR_MS = 10 * 60 * 1000;
let openUntil = 0, wrong = 0, waitUntil = 0;
const listeners = new Set();
const changed = () => listeners.forEach((f) => { try { f(); } catch (_) { /* ignore */ } });

export const pinSet = () => hasPin(store.get().settings);
/** True while money should be hidden. */
export const locked = () => pinSet() && Date.now() > openUntil;
export const onLockChange = (f) => { listeners.add(f); return () => listeners.delete(f); };

/** Dollar amount, or dots while locked. Use this anywhere a money figure is shown. */
export const money = (v) => (locked() ? HIDDEN : plainMoney(v));

export function lock() { if (!openUntil) return; openUntil = 0; changed(); }

let relockTimer = null;
function open() {
  wrong = 0; openUntil = Date.now() + OPEN_FOR_MS;
  clearTimeout(relockTimer); relockTimer = setTimeout(lock, OPEN_FOR_MS + 50);
  changed();
}

/** Number pad in the bottom sheet. Resolves with the 4 digits, or null when cancelled. */
function pinPad(title, { sub = '', forgot = false } = {}) {
  return new Promise((resolve) => {
    const sheet = document.getElementById('sheet');
    let digits = '';
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'back', '0', 'cancel'];
    sheet.innerHTML = '<div class="sheet-in pinpad" role="dialog" aria-modal="true" aria-label="' + title + '"><h3>' + title + '</h3>' +
      (sub ? '<p class="sub">' + sub + '</p>' : '') +
      '<div class="pindots" aria-live="polite">' + '<i></i>'.repeat(PIN_LENGTH) + '</div><p class="err" hidden></p>' +
      '<div class="pinkeys">' + keys.map((k) => '<button type="button" data-k="' + k + '"' + (k === 'back' ? ' aria-label="Delete"' : '') + '>' + (k === 'back' ? '⌫' : k === 'cancel' ? 'Cancel' : k) + '</button>').join('') + '</div>' +
      (forgot ? '<button type="button" class="btn ghost small" data-forgot>Forgot PIN?</button>' : '') + '</div>';
    sheet.hidden = false;
    const dots = sheet.querySelectorAll('.pindots i');
    const show = () => dots.forEach((d, i) => d.classList.toggle('on', i < digits.length));
    const done = (v) => { document.removeEventListener('keydown', onKey); closeSheet(); resolve(v); };
    const press = (k) => {
      if (k === 'cancel') { done(null); return; }
      if (k === 'back') { digits = digits.slice(0, -1); show(); return; }
      if (!/^\d$/.test(k) || digits.length >= PIN_LENGTH) return;
      digits += k; show();
      if (digits.length === PIN_LENGTH) setTimeout(() => done(digits), 120);
    };
    const onKey = (e) => { if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('back'); };
    document.addEventListener('keydown', onKey);
    sheet.onclick = (e) => {
      if (e.target.closest('[data-forgot]')) { done('forgot'); return; }
      const b = e.target.closest('[data-k]');
      if (b) press(b.dataset.k);
      else if (e.target === sheet) done(null);
    };
  });
}

/** Asks for the PIN. Resolves true when the money is showing (or there is no PIN). */
export async function unlock() {
  if (!locked()) return true;
  for (;;) {
    const wait = waitUntil - Date.now();
    if (wait > 0) { toast('Too many wrong tries. Try again in ' + Math.ceil(wait / 1000) + ' seconds.'); return false; }
    const pin = await pinPad('Enter your PIN', { sub: 'To show pay and money amounts.', forgot: true });
    if (pin == null) return false;
    if (pin === 'forgot') { await forgotPin(); return !locked(); }
    if (checkPin(store.get().settings, pin)) { open(); return true; }
    wrong++;
    const ms = lockoutMs(wrong);
    if (ms) { waitUntil = Date.now() + ms; toast('Wrong PIN. Wait ' + Math.round(ms / 1000) + ' seconds before trying again.'); return false; }
    toast('Wrong PIN. Try again.');
  }
}

async function forgotPin() {
  const ok = await confirmSheet('Forgot your PIN?', 'This takes the PIN off and also erases your saved hourly rate and per diem, so nobody can see your pay without it. Type them in again under Edit rotation or pay. Your hours and receipts stay.', 'Erase PIN and pay rate', true);
  if (!ok) return;
  store.update((s) => { delete s.settings.pinHash; delete s.settings.pinSalt; s.settings.payRate = ''; s.settings.perDiem = ''; });
  wrong = 0; waitUntil = 0; openUntil = 0;
  toast('PIN removed. Set a new one in Settings.');
  changed();
}

/** Set a new PIN (typed twice). */
export async function setPin() {
  if (pinSet() && !(await unlock())) return false;
  const a = await pinPad(pinSet() ? 'Type a new PIN' : 'Choose a 4-digit PIN', { sub: 'You will need it to see pay and money amounts.' });
  if (!validPin(a)) return false;
  const b = await pinPad('Type it again', { sub: 'To make sure.' });
  if (b == null) return false;
  if (a !== b) { toast('The two PINs did not match. Nothing changed.'); return false; }
  store.update((s) => Object.assign(s.settings, newPinSettings(a)));
  openUntil = 0; changed();
  toast('PIN set. Money amounts are hidden until you unlock.');
  return true;
}

/** Turn the lock off (needs the PIN). */
export async function removePin() {
  if (!pinSet()) return;
  openUntil = 0;
  if (!(await unlock())) return;
  store.update((s) => { delete s.settings.pinHash; delete s.settings.pinSalt; });
  toast('PIN turned off. Money amounts show all the time now.');
  changed();
}

/** A tap-to-show button used where a money block is hidden. */
export const unlockChip = (label = 'Pay hidden · tap to show') => '<button class="chip lockchip" data-unlock>🔒 ' + label + '</button>';

// Leaving the app locks it again.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') lock(); });
  document.addEventListener('click', (e) => { if (e.target.closest?.('[data-unlock]')) { e.preventDefault(); e.stopPropagation(); unlock(); } }, true);
}
