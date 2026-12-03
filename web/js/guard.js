// Too-close warning. While it is on, the phone watches your GPS and buzzes when you walk
// within the set distance of a marked utility on this job (gas, power, fiber, water, sewer).
// Phone GPS is often off by 10 to 30 ft, so this is a heads-up, never a substitute for the
// paint, the flags and hand-digging to verify.

import { feetBetween, validLatLon } from './util.js';
import { noteFix } from './ui.js';

/** Utilities within `ft` of pos, closest first. Pure, tested in Node. */
export function nearUtilities(pos, markers, kinds, ft) {
  if (!pos || !validLatLon(pos.lat, pos.lon)) return [];
  return (markers || [])
    .filter((m) => kinds[m.kind]?.utility && validLatLon(m.lat, m.lon))
    .map((m) => ({ m, ft: feetBetween({ lat: +pos.lat, lon: +pos.lon }, { lat: +m.lat, lon: +m.lon }) }))
    .filter((x) => x.ft <= ft)
    .sort((a, b) => a.ft - b.ft);
}

/**
 * Which warnings to raise now. A marker warns once when you come inside `ft`, and can warn
 * again only after you have moved out past 1.5 × `ft`. `warned` is a Set of marker ids that the
 * caller keeps between fixes; this function updates it.
 */
export function newWarnings(pos, markers, kinds, ft, warned) {
  const near = nearUtilities(pos, markers, kinds, ft * 1.5);
  const ids = new Set(near.map((x) => x.m.id));
  for (const id of [...warned]) if (!ids.has(id)) warned.delete(id);
  const fresh = near.filter((x) => x.ft <= ft && !warned.has(x.m.id));
  for (const x of fresh) warned.add(x.m.id);
  return fresh;
}

// ---------- browser side ----------
let watchId = null, warned = new Set(), bar = null, deps = null;

export function startGuard(d) {
  deps = d; // { store, say? }
  const st = d.store.get().settings;
  stopGuard();
  if (!st.utilityWarn || !navigator.geolocation) return;
  watchId = navigator.geolocation.watchPosition((p) => {
    noteFix(p.coords.latitude, p.coords.longitude, p.coords.accuracy);
    const s = deps.store.get();
    const ft = Number(s.settings.utilityWarnFt) || 15;
    const markers = s.markers.filter((m) => m.jobId === s.activeJobId);
    const fresh = newWarnings({ lat: p.coords.latitude, lon: p.coords.longitude }, markers, deps.store.MARKERS, ft, warned);
    if (fresh.length) warn(fresh[0]);
  }, () => {}, { enableHighAccuracy: true, maximumAge: 5000 });
}

export function stopGuard() { if (watchId != null) navigator.geolocation.clearWatch(watchId); watchId = null; }

function warn(x) {
  const name = deps.store.markerName(x.m.kind) + (x.m.name ? ' (' + x.m.name + ')' : '');
  const text = name + ' about ' + Math.round(x.ft) + ' feet away';
  if (navigator.vibrate) navigator.vibrate([400, 150, 400, 150, 400]);
  deps.say?.(text + '.');
  bar?.remove();
  bar = document.createElement('div');
  bar.className = 'nearbar'; bar.setAttribute('role', 'alert');
  bar.innerHTML = '<span>⚠ ' + text.replace(/[<>&]/g, '') + '</span><button>OK</button>';
  bar.querySelector('button').onclick = () => { bar.remove(); bar = null; };
  document.getElementById('app').appendChild(bar);
  setTimeout(() => { bar?.remove(); bar = null; }, 15000);
}
