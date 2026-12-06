// Calendar: which crews worked each day and each crew's rotation. Tap a day for what every crew did.

import * as store from '../store.js';
import * as sync from '../sync.js';
import { workDays, crewDay } from '../summary.js';
import { dot } from '../common.js';
import { isOnDay } from '../shared/hitch.js';
import { photoViewer } from '../shared/ui.js';
import { esc, today, fmt, dayOf, timeOf } from '../shared/util.js';

const ICON = '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
let picked = today(), month = picked.slice(0, 7), only = 'all';
const shownPhotos = new Map();

function grid() {
  const [y, m] = month.split('-').map(Number);
  const first = new Date(y, m - 1, 1).getDay(), count = new Date(y, m, 0).getDate(), t = today();
  const list = store.get().crews.filter((c) => only === 'all' || c.code === only);
  const days = new Map(list.map((c) => [c.code, workDays(sync.data(c.code))]));
  const rot = only !== 'all' ? store.rotationOf(store.crewByCode(only)) : null;
  let h = '<div class="cal">' + ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d) => '<span class="dow">' + d + '</span>').join('');
  for (let i = 0; i < first; i++) h += '<span></span>';
  for (let d = 1; d <= count; d++) {
    const key = month + '-' + String(d).padStart(2, '0');
    const worked = list.filter((c) => days.get(c.code).has(key));
    const on = rot && isOnDay(key, rot);
    h += '<button data-day="' + key + '" class="' + [key === t ? 'today' : '', on ? 'onhitch' : ''].join(' ') + '" aria-pressed="' + (key === picked) + '" aria-label="' + key + (worked.length ? ', ' + worked.length + ' crews worked' : '') + '">' + d + '<span class="dots">' + worked.slice(0, 4).map((c) => '<i style="background:' + esc(c.color) + '"></i>').join('') + '</span></button>';
  }
  return h + '</div>' + (rot ? '<div class="sub"><span class="key onhitch"></span> ' + esc(store.crewByCode(only).label) + ' on hitch</div>' : (only === 'all' ? '<div class="sub">Pick one crew to shade its rotation days.</div>' : '<div class="sub">This crew\'s rotation is not set (crew page).</div>'));
}

function detail() {
  const label = new Date(picked + 'T12:00').toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' }) + (picked === today() ? ' (today)' : '');
  let h = '<div class="card"><h3>' + esc(label) + '</h3>';
  const list = store.get().crews.filter((c) => only === 'all' || c.code === only);
  let any = false;
  for (const c of list) {
    const d = crewDay(sync.data(c.code), picked);
    const onRot = store.rotationOf(c) ? isOnDay(picked, store.rotationOf(c)) : null;
    const has = d.done.length || d.started.length || d.people.length || d.notes.length || d.breakdowns.length || d.markers;
    if (!has && only === 'all') continue;
    any = true;
    h += '<div class="daycrew"><div class="between"><b>' + dot(c.code) + esc(c.label) + '</b><span class="pill ' + (d.feet ? 'good' : '') + '">' + fmt(d.feet) + ' ft</span></div>';
    if (onRot === false) h += '<small class="sub">Days off on their rotation</small>';
    const rows = [];
    for (const s of d.done) rows.push(['S', s.name + ' done · ' + fmt(s.feet) + ' ft' + (s.pipeSize ? ' · ' + s.pipeSize : ''), s.jobName + ' · ' + timeOf(s.completedAt)]);
    for (const s of d.started) rows.push(['S', s.name + ' started · ' + fmt(s.feet) + ' ft', s.jobName]);
    for (const p of d.people) rows.push(['⏱', p.name + ' · ' + fmt(p.hours, 1) + ' h' + (p.open ? ' (on the clock)' : ''), p.long.length ? 'Over 16 h in one clock-in, check it' : '']);
    for (const n of d.notes) rows.push(['N', n.text, n.jobName]);
    for (const b of d.breakdowns) rows.push(['!', 'Breakdown · ' + b.gearName, b.text]);
    if (d.markers) rows.push(['⌖', d.markers + ' map marker' + (d.markers > 1 ? 's' : '') + ' saved', '']);
    h += rows.length ? rows.map(([ic, t, s]) => '<div class="dayrow"><span class="ic">' + esc(ic) + '</span><span><b>' + esc(t) + '</b><small>' + esc(s) + '</small></span></div>').join('') : '<p class="sub">Nothing saved.</p>';
    if (!c.sample) {
      const ph = shownPhotos.get(c.code + picked);
      h += ph ? (ph.length ? '<div class="photos">' + ph.map((p) => '<img src="' + p.dataUrl + '" alt="Photo" loading="lazy" data-photo="' + esc(c.code) + '|' + esc(p.id) + '">').join('') + '</div>' : '<p class="sub">No photos this day.</p>') : '<button class="btn ghost small" data-photos="' + esc(c.code) + '">Show photos</button>';
    }
    h += '</div>';
  }
  if (!any) h += '<p class="sub">No crew saved any work this day.</p>';
  return h + '</div>';
}

export default {
  id: 'calendar', title: 'Calendar', blurb: 'Days worked, rotations', icon: ICON,
  render(el, ctx) {
    const [y, m] = month.split('-').map(Number);
    const list = store.get().crews;
    if (list.length === 1) only = list[0].code;
    else if (only !== 'all' && !store.crewByCode(only)) only = 'all';
    el.innerHTML = (list.length > 1 ? '<div class="chips">' + [['all', 'All crews'], ...list.map((c) => [c.code, c.label])].map(([k, n]) => '<button class="chip" data-only="' + esc(k) + '" aria-pressed="' + (only === k) + '">' + esc(n) + '</button>').join('') + '</div>' : '') +
      '<div class="card"><div class="between"><button class="menu" data-mon="-1" aria-label="Previous month">‹</button><h2>' + MONTHS[m - 1] + ' ' + y + '</h2><button class="menu" data-mon="1" aria-label="Next month">›</button></div>' + grid() + '</div>' + detail();
    el.onclick = async (e) => {
      const d = e.target.closest('[data-day]'); if (d) { picked = d.dataset.day; ctx.render({}); return; }
      const o = e.target.closest('[data-only]'); if (o) { only = o.dataset.only; ctx.render({}); return; }
      const mo = e.target.closest('[data-mon]'); if (mo) { const dt = new Date(y, m - 1 + Number(mo.dataset.mon), 1); month = dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0'); ctx.render({}); return; }
      const pb = e.target.closest('[data-photos]');
      if (pb) { pb.textContent = 'Loading photos…'; pb.disabled = true; const all = await sync.photos(pb.dataset.photos); shownPhotos.set(pb.dataset.photos + picked, all.filter((p) => dayOf(p.addedAt) === picked && String(p.dataUrl || '').startsWith('data:image/'))); ctx.render({}); return; }
      const p = e.target.closest('[data-photo]'); if (p) photoViewer(p.src, '', false);
    };
  },
};
