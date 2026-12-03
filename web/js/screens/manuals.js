// Drill and equipment manuals. Only real manufacturer or dealer documents: the app never
// writes its own repair steps. Saved PDFs are searched on the phone, page by page.

import * as store from '../store.js';
import { form, toast, openLink, confirmSheet, actionSheet } from '../ui.js';
import { esc, uid } from '../util.js';

const ICON = '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5M9 7h6M9 11h6"/>';
const native = () => window.BoreLabNative;
let saved = {}, query = '', results = [], searching = 0, ctxRef = null;

window.borelabOnManuals = (found, message) => { saved = found || {}; if (message) toast(message); ctxRef?.rerender?.(); };
window.borelabOnManualSearch = (slot, q, req, result) => {
  if (q !== query) return;
  searching = Math.max(0, searching - 1);
  for (const r of result?.results || []) results.push({ slot, page: r.page, snippet: r.snippet });
  ctxRef?.rerender?.();
};

function search(q) {
  query = q.trim(); results = [];
  const slots = Object.keys(saved);
  if (!query) { ctxRef?.rerender?.(); return; }
  if (!native()?.searchManual || !slots.length) { ctxRef?.rerender?.(); return; }
  searching = slots.length;
  slots.forEach((slot, i) => native().searchManual(slot, query, String(Date.now() % 1e9 + i)));
  ctxRef?.rerender?.();
}

async function addManual(ctx) {
  const v = await form('Add a manual', [
    { id: 'machine', label: 'Machine', placeholder: 'e.g. Ditch Witch JT20', required: true },
    { id: 'title', label: 'What it is', placeholder: "e.g. Operator's manual", required: true },
    { id: 'url', label: 'Link (optional)', type: 'url', placeholder: 'https://…', hint: 'Use the manufacturer or your dealer. You can also save a PDF to the phone after adding.' },
  ]);
  if (!v) return;
  if (v.url && !/^https:\/\//i.test(v.url)) { toast('Links need to start with https://'); return; }
  store.update((s) => { s.manuals.push({ id: 'm-' + uid().replace(/[^a-z0-9]/gi, '').slice(0, 20).toLowerCase(), ...v }); });
  ctx.render();
}

function slotOf(m) { return String(m.id).toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 70).padEnd(2, '-'); }

export default {
  id: 'manuals', title: 'Manuals', blurb: 'Drill manuals', icon: ICON,
  fabTitle: 'Manuals',
  render(el, ctx) {
    ctxRef = { rerender: () => paint() };
    try { native()?.listManuals?.(); } catch (_) { /* browser preview */ }
    const paint = () => {
      const s = store.get();
      const machines = {};
      for (const m of s.manuals) (machines[m.machine] = machines[m.machine] || []).push(m);
      const titleOf = (slot) => s.manuals.find((m) => slotOf(m) === slot);
      let h = '<label class="f" for="msearch">What broke, or what are you looking for?<input id="msearch" type="search" value="' + esc(query) + '" placeholder="e.g. rod loader, hydraulic pressure, error code"></label>';
      if (query) {
        h += '<div class="card"><h3>Found in your saved manuals</h3>';
        if (!Object.keys(saved).length) h += '<p class="sub">No manuals are saved on this phone yet. Open a manual below, download the PDF, then tap "Save PDF to phone" so it can be searched with no signal.</p>';
        else if (searching) h += '<p class="sub">Searching…</p>';
        else if (!results.length) h += '<p class="sub">No matches for "' + esc(query) + '". Try a shorter word.</p>';
        h += results.slice(0, 40).map((r) => '<button class="it" data-page="' + esc(r.slot) + '|' + r.page + '"><span><b>' + esc(titleOf(r.slot)?.machine || r.slot) + ' · page ' + r.page + '</b><small>' + esc(r.snippet) + '</small></span><span class="go">Open</span></button>').join('') + '</div>';
      }
      for (const [machine, list] of Object.entries(machines)) {
        h += '<div class="card"><h2>' + esc(machine) + '</h2><div class="list">' + list.map((m) => {
          const has = saved[slotOf(m)];
          return '<button class="it" data-m="' + esc(m.id) + '"><span><b>' + esc(m.title) + '</b><small>' + (has ? 'Saved on this phone · works offline' : m.url ? 'Online link' : 'No link yet') + '</small></span><span class="pill ' + (has ? 'good' : 'acc') + '">' + (has ? 'Offline' : 'Open') + '</span></button>';
        }).join('') + '</div></div>';
      }
      h += '<div class="card"><h3>When something breaks</h3><ul class="why"><li>Search above looks through every manual saved on this phone and jumps to the page.</li><li>The app only shows what the manufacturer\'s or dealer\'s manual says. It never makes up repair steps.</li><li>Log the breakdown from Gear so it shows on today in the calendar.</li></ul></div>';
      el.innerHTML = h;
    };
    paint();
    el.onchange = (e) => { if (e.target.id === 'msearch') search(e.target.value); };
    el.onkeydown = (e) => { if (e.target.id === 'msearch' && e.key === 'Enter') { e.preventDefault(); search(e.target.value); } };
    el.onclick = (e) => {
      const pg = e.target.closest('[data-page]');
      if (pg) { const [slot, page] = pg.dataset.page.split('|'); try { native().openManualPage(slot, Number(page)); } catch (_) { toast('Searching inside manuals works in the Android app. On iPhone, open the manual and use Find on Page.'); } return; }
      const it = e.target.closest('[data-m]');
      if (!it) return;
      const m = store.get().manuals.find((x) => x.id === it.dataset.m), slot = slotOf(m), has = saved[slot];
      actionSheet(m.title, [
        ...(has ? [{ label: 'Open saved PDF', icon: '▤', hot: true, run: () => native().openManual(slot) }] : []),
        ...(m.url ? [{ label: 'Open online', icon: '↗', hot: !has, run: () => openLink(m.url) }] : []),
        { label: has ? 'Replace saved PDF' : 'Save PDF to phone', icon: '⤓', run: () => { try { native().importManual(slot); } catch (_) { toast('On iPhone, open the manual, tap Share, then Save to Files to keep it for no signal.'); } } },
        ...(has ? [{ label: 'Remove saved PDF', icon: '✕', run: async () => { if (await confirmSheet('Remove the saved PDF?', 'The link stays. You can save it again later.', 'Remove', true)) native().removeManual(slot); } }] : []),
        { label: 'Remove from list', icon: '–', run: async () => { if (await confirmSheet('Remove ' + m.title + '?', 'This removes it from the list.', 'Remove', true)) { store.update((s) => { s.manuals = s.manuals.filter((x) => x.id !== m.id); }); ctx.render(); } } },
      ]);
    };
  },
  leave() { ctxRef = null; },
  fab: (ctx) => [
    { label: 'Add manual', icon: '+', hot: true, run: () => addManual(ctx) },
    { label: 'Log breakdown', icon: '!', run: () => ctx.go('gear') },
  ],
};
