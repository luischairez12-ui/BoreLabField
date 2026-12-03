// Rain check for the day plan. Free Open-Meteo forecast, no account or key. Location is rounded
// to about a mile before it is sent. Works offline with the last forecast it got (up to 12 h old).

const KEY = 'borelab-weather-v1';
const MAX_AGE = 12 * 3600e3, REFRESH = 60 * 60e3;
let mem = null, inflight = null;

/** Hourly rain chance for one day: [{h, prob, mm}] for the hours of `day` (YYYY-MM-DD). Pure. */
export function hoursFor(forecast, day) {
  const t = forecast?.hourly?.time || [], p = forecast?.hourly?.precipitation_probability || [], mm = forecast?.hourly?.precipitation || [];
  const out = [];
  t.forEach((x, i) => { if (String(x).startsWith(day)) out.push({ h: Number(String(x).slice(11, 13)), prob: Number(p[i]) || 0, mm: Number(mm[i]) || 0 }); });
  return out;
}

/** Highest rain chance during [startMin, endMin). Pure. */
export function rainDuring(hours, startMin, endMin) {
  let best = null;
  for (const x of hours) {
    const a = x.h * 60, b = a + 60;
    if (b > startMin && a < endMin && (!best || x.prob > best.prob)) best = x;
  }
  return best;
}

/** Stretches of hours with rain chance ≥ threshold inside the work day, e.g. [{from: 13, to: 15, prob: 70}]. Pure. */
export function rainWindows(hours, startMin, endMin, threshold = 50) {
  const out = [];
  for (const x of hours) {
    if (x.h * 60 + 60 <= startMin || x.h * 60 >= endMin || x.prob < threshold) continue;
    const last = out[out.length - 1];
    if (last && last.to === x.h) { last.to = x.h + 1; last.prob = Math.max(last.prob, x.prob); }
    else out.push({ from: x.h, to: x.h + 1, prob: x.prob });
  }
  return out;
}

function saved() {
  if (mem) return mem;
  try { mem = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { mem = null; }
  return mem;
}

/** The forecast now if we have a fresh enough one; starts a refresh in the background. */
export function forecastFor(pt, onNew) {
  const lat = Math.round(pt.lat * 50) / 50, lon = Math.round(pt.lon * 50) / 50; // about 1 mile grid
  const have = saved();
  const same = have && have.lat === lat && have.lon === lon;
  const fresh = same && Date.now() - have.at < MAX_AGE;
  if ((!same || Date.now() - have.at > REFRESH) && !inflight && navigator.onLine !== false) {
    const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + lat + '&longitude=' + lon + '&hourly=precipitation_probability,precipitation&timezone=auto&forecast_days=3';
    inflight = fetch(url).then((r) => (r.ok ? r.json() : null)).then((j) => {
      if (!j?.hourly) return;
      mem = { lat, lon, at: Date.now(), data: { hourly: j.hourly } };
      try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch { /* full */ }
      onNew?.();
    }).catch(() => {}).finally(() => { inflight = null; });
  }
  return fresh ? have.data : null;
}
