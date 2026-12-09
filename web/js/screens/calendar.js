import * as store from '../store.js';
import * as A from '../actions.js';
import { allPhotos, allReceipts, deletePhoto } from '../media.js';
import { photoViewer, toast } from '../ui.js';
import { esc, dayOf, today, fmt } from '../util.js';
import { money } from '../paylock.js';
import { isOnDay } from '../hitch.js';

const ICON = '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/><circle cx="12" cy="15" r="1.4" fill="currentColor"/>';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

let picked = today();
let month = picked.slice(0, 7); // YYYY-MM

function grid(days) {
  const [y, m] = month.split('-').map(Number);
  const first = new Date(y, m - 1, 1).getDay(), count = new Date(y, m, 0).getDate();
  const t = today();
  const st = store.get().settings;
  const rot = st.hitchStart ? { start: st.hitchStart, on: st.hitchOn, off: st.hitchOff } : null;
  let h = '<div class="cal">' + ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d) => '<span class="dow">' + d + '</span>').join('');
  for (let i = 0; i < first; i++) h += '<span></span>';
  for (let d = 1; d <= count; d++) {
    const key = month + '-' + String(d).padStart(2, '0');
    const cls = [days.has(key) ? 'has' : '', key === t ? 'today' : '', rot && isOnDay(key, rot) ? 'onhitch' : ''].join(' ');
    h += '<button data-day="' + key + '" class="' + cls + '" aria-pressed="' + (key === picked) + '"' + (key > t ? ' disabled' : '') + ' aria-label="' + key + (days.has(key) ? ', has records' : '') + '">' + d + '<i></i></button>';
  }
  return h + '</div>' + (rot ? '<div class="sub"><span class="key onhitch"></span> On hitch</div>' : '');
}

let rcCache = [];
async function dayDetail(el) {
  const rec = store.dayRecords(picked);
  const [photos, receipts] = await Promise.all([allPhotos(), allReceipts()]);
  const ph = photos.filter((p) => dayOf(p.addedAt) === picked).sort((a, b) => String(a.addedAt).localeCompare(String(b.addedAt)));
  const rc = receipts.filter((r) => (r.receiptDate || dayOf(r.addedAt)) === picked);
  const label = new Date(picked + 'T12:00').toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' }) + (picked === today() ? ' (today)' : '');
  let h = '<div class="card"><div class="between"><div><h3>' + esc(label) + '</h3></div>' + (rec.hours ? '<span class="pill acc">' + fmt(rec.hours, 1) + ' hrs</span>' : '') + '</div>';
  const isImg = (r) => String(r.dataUrl || '').startsWith('data:image/');
  rcCache = rc;
  // Receipts with a photo show as pictures; any without one stay as a line.
  const items = [...rec.items, ...rc.filter((r) => !isImg(r)).map((r) => ({ icon: '$', title: (r.vendor || 'Receipt') + ' · ' + money(r.amount), sub: r.category || r.notes || '' }))];
  const pics = rc.filter(isImg);
  if (pics.length) h += '<h3>Receipts (' + pics.length + ') · ' + money(pics.reduce((a, r) => a + (Number(r.amount) || 0), 0)) + '</h3><div class="photos receipts">' + pics.map((r) => '<button class="rthumb" data-receipt="' + esc(r.id) + '"><img src="' + r.dataUrl + '" alt="Receipt' + (r.vendor ? ' from ' + esc(r.vendor) : '') + '" loading="lazy"><span>' + esc(money(r.amount)) + '</span></button>').join('') + '</div>';
  if (!items.length && !ph.length && !pics.length) h += '<p class="sub">Nothing saved this day.' + (picked === today() ? ' Use the + to add a note, photo or receipt.' : '') + '</p>';
  else if (items.length) h += '<div>' + items.map((i) => '<div class="dayrow"><span class="ic">' + esc(i.icon) + '</span><span><b>' + esc(i.title) + '</b><small>' + esc(i.sub) + '</small></span></div>').join('') + '</div>';
  if (ph.length) h += '<h3>Pictures (' + ph.length + ')</h3><div class="photos">' + ph.map((p) => '<img src="' + p.dataUrl + '" alt="Photo" loading="lazy" data-photo="' + esc(p.id) + '">').join('') + '</div>';
  if (rec.items.some((i) => i.ref)) h += '<button class="btn ghost" data-mapday>See this day on the map</button>';
  if (rec.items.length || rec.hours) h += '<button class="btn ghost" data-textday>Text this day to the boss</button>';
  el.innerHTML = h + '</div>';
}

export default {
  id: 'calendar', title: 'Calendar', blurb: 'What we did each day', icon: ICON,
  fabTitle: 'Add to this day',
  render(el, ctx) {
    const [y, m] = month.split('-').map(Number);
    el.innerHTML = '<div class="card"><div class="between"><button class="menu" data-mon="-1" aria-label="Previous month">‹</button><h2>' + MONTHS[m - 1] + ' ' + y + '</h2><button class="menu" data-mon="1" aria-label="Next month">›</button></div>' + grid(store.activeDays()) + '</div><div id="dayDetail"></div>';
    dayDetail(document.getElementById('dayDetail'));
    el.onclick = async (e) => {
      const d = e.target.closest('[data-day]');
      if (d) { picked = d.dataset.day; ctx.render(); return; }
      const mo = e.target.closest('[data-mon]');
      if (mo) { const dt = new Date(y, m - 1 + Number(mo.dataset.mon), 1); month = dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0'); ctx.render(); return; }
      if (e.target.closest('[data-mapday]')) { ctx.go('map', { day: picked, fit: true }); return; }
      if (e.target.closest('[data-textday]')) { A.textDay(picked); return; }
      const rb = e.target.closest('[data-receipt]');
      if (rb) { const r = rcCache.find((x) => x.id === rb.dataset.receipt); if (r) photoViewer(r.dataUrl, [r.vendor, money(r.amount), r.category, r.notes].filter(Boolean).join(' · '), false); return; }
      const p = e.target.closest('[data-photo]');
      if (p && (await photoViewer(p.src)) === 'delete') { await deletePhoto(p.dataset.photo); toast('Photo deleted.'); ctx.render(); }
    };
  },
  fab: (ctx) => [
    { label: 'Note', icon: 'N', hot: true, run: () => A.addNote(ctx, picked) },
    { label: 'Photo', icon: 'P', hot: picked === today(), run: () => (picked === today() ? A.addPhoto(ctx) : toast('Photos are saved to the day they are taken. Pick today to add one.')) },
    { label: 'Receipt', icon: '$', run: () => A.addReceipt(ctx) },
  ],
};
