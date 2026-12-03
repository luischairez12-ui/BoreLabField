// Small shared helpers. No DOM access here except esc(), so these run in Node tests too.

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const uid = () => {
  try { if (globalThis.crypto?.randomUUID) return crypto.randomUUID(); } catch (_) { /* fall through */ }
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
};

export const nowIso = () => new Date().toISOString();

/** Local calendar day for a date or ISO string, as YYYY-MM-DD. */
export function dayOf(value) {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}
export const today = () => dayOf(new Date());

export function clock(minutes) {
  let m = Math.round(minutes);
  let h = Math.floor(m / 60) % 24; m = ((m % 60) + 60) % 60;
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return h + ':' + String(m).padStart(2, '0') + ' ' + ap;
}
export const timeOf = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : clock(d.getHours() * 60 + d.getMinutes()); };
export const toMinutes = (hhmm) => { const [h, m] = String(hhmm || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };

export const num = (v, fallback = 0) => { const n = Number(v); return Number.isFinite(n) ? n : fallback; };
export const fmt = (v, digits = 0) => num(v).toLocaleString(undefined, { maximumFractionDigits: digits });
export const money = (v) => '$' + num(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const validLatLon = (lat, lon) => {
  if (lat === '' || lon === '' || lat == null || lon == null) return false;
  const a = Number(lat), b = Number(lon);
  return Number.isFinite(a) && Number.isFinite(b) && a >= -90 && a <= 90 && b >= -180 && b <= 180 && !(a === 0 && b === 0);
};

/** Straight-line distance in feet between two {lat, lon} points (haversine). */
export function feetBetween(a, b) {
  const R = 20902231; // Earth radius in feet
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
export const milesBetween = (a, b) => feetBetween(a, b) / 5280;

/**
 * Reads a depth the way crews say it and returns inches, or null.
 * "6" -> 72, "6.5" -> 78, "6'4" -> 76, "6' 4\"" -> 76, "6 4" -> 76, "6ft 4in" -> 76, "76in" -> 76, "40\"" -> 40
 */
export function parseDepth(text) {
  const t = String(text ?? '').trim().toLowerCase().replace(/feet|foot|ft/g, "'").replace(/inches|inch|in/g, '"').replace(/\s+/g, ' ');
  if (!t) return null;
  let m = t.match(/^(\d+(?:\.\d+)?)\s*"$/);
  if (m) return Math.round(Number(m[1]));
  m = t.match(/^(\d+(?:\.\d+)?)\s*'?\s*(?:(\d+(?:\.\d+)?)\s*"?)?$/);
  if (!m) return null;
  const ft = Number(m[1]), inch = m[2] ? Number(m[2]) : 0;
  if (!Number.isFinite(ft) || inch >= 12) return null;
  return Math.round(ft * 12 + inch);
}
export const depthText = (inches) => (inches == null ? '' : Math.floor(inches / 12) + "' " + (inches % 12) + '"');
