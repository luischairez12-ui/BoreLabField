// PIN math for the pay privacy lock. No DOM here, so it runs in Node tests.
// This is a privacy screen against someone looking at your phone, not bank-grade security:
// the PIN is never stored, only a salted hash of it.

export const PIN_LENGTH = 4;
export const HIDDEN = '$ ••••';

export const validPin = (pin) => new RegExp('^\\d{' + PIN_LENGTH + '}$').test(String(pin ?? ''));

/** Salted, stretched hash of a PIN (two FNV-1a lanes, 2000 rounds). Same input always gives the same output. */
export function hashPin(pin, salt) {
  let a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995;
  const feed = (s) => {
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      a = Math.imul(a ^ c, 0x01000193) >>> 0;
      b = Math.imul(b ^ (c + 0x9e), 0x01000193) >>> 0;
    }
  };
  const base = String(salt) + ':' + String(pin);
  for (let r = 0; r < 2000; r++) feed(base + r + a.toString(16) + b.toString(16));
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}

export const makeSalt = () => Math.random().toString(36).slice(2, 12) + Date.now().toString(36);

/** Settings fields for a new PIN. */
export const newPinSettings = (pin) => { const pinSalt = makeSalt(); return { pinSalt, pinHash: hashPin(pin, pinSalt) }; };

export const checkPin = (settings, pin) => !!settings?.pinHash && validPin(pin) && hashPin(pin, settings.pinSalt) === settings.pinHash;

export const hasPin = (settings) => !!settings?.pinHash;

/** After 5 wrong tries, wait 30 seconds (doubling each further miss, up to 5 minutes). Returns ms to wait. */
export function lockoutMs(wrongTries) {
  if (wrongTries < 5) return 0;
  return Math.min(300000, 30000 * 2 ** (wrongTries - 5));
}
