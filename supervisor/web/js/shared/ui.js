// Shared UI pieces: toast, bottom sheet with actions, simple forms, confirm, and GPS.

import { esc } from './util.js';

const $ = (id) => document.getElementById(id);

let toastTimer;
export function toast(msg, ms = 3400) {
  const t = $('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

/** Bottom sheet of big buttons. actions: [{label, icon, hot, run}] */
export function actionSheet(title, actions) {
  const sheet = $('sheet');
  sheet.innerHTML = '<div class="sheet-in" role="dialog" aria-modal="true" aria-label="' + esc(title) + '"><h3>' + esc(title) + '</h3><div class="acts">' +
    actions.map((a, i) => '<button class="act' + (a.hot ? ' hot' : '') + '" data-i="' + i + '"><span class="ic">' + esc(a.icon) + '</span>' + esc(a.label) + '</button>').join('') +
    '</div><button class="btn ghost" data-close>Cancel</button></div>';
  sheet.hidden = false;
  sheet.onclick = (e) => {
    const b = e.target.closest('[data-i]');
    if (b) { closeSheet(); actions[Number(b.dataset.i)].run(); return; }
    if (e.target === sheet || e.target.closest('[data-close]')) closeSheet();
  };
}
export function closeSheet() { const s = $('sheet'); s.hidden = true; s.innerHTML = ''; }

/**
 * Form in a bottom sheet. fields: [{id, label, type, value, options, placeholder, required, hint}]
 * Resolves with {id: value} or null when cancelled.
 */
export function form(title, fields, { submit = 'Save', intro = '' } = {}) {
  return new Promise((resolve) => {
    const sheet = $('sheet');
    const field = (f) => {
      const id = 'f_' + f.id, v = f.value ?? '';
      let input;
      if (f.type === 'select') input = '<select id="' + id + '">' + f.options.map((o) => { const [val, lab] = Array.isArray(o) ? o : [o, o]; return '<option value="' + esc(val) + '"' + (String(val) === String(v) ? ' selected' : '') + '>' + esc(lab) + '</option>'; }).join('') + '</select>';
      else if (f.type === 'textarea') input = '<textarea id="' + id + '" rows="3" placeholder="' + esc(f.placeholder || '') + '">' + esc(v) + '</textarea>';
      else input = '<input id="' + id + '" type="' + (f.type || 'text') + '" value="' + esc(v) + '" placeholder="' + esc(f.placeholder || '') + '"' + (f.type === 'number' ? ' inputmode="decimal" step="any"' : '') + '>';
      return '<label class="f" for="' + id + '">' + esc(f.label) + input + (f.hint ? '<small>' + esc(f.hint) + '</small>' : '') + '</label>';
    };
    sheet.innerHTML = '<form class="sheet-in" role="dialog" aria-modal="true" aria-label="' + esc(title) + '" novalidate><h3>' + esc(title) + '</h3>' + (intro ? '<p class="sub">' + esc(intro) + '</p>' : '') +
      '<div class="fields">' + fields.map(field).join('') + '</div><p class="err" hidden></p>' +
      '<div class="row"><button type="button" class="btn ghost" data-close>Cancel</button><button type="submit" class="btn">' + esc(submit) + '</button></div></form>';
    sheet.hidden = false;
    const f = sheet.querySelector('form');
    themeSelects(f);
    sheet.onclick = (e) => { if (e.target === sheet || e.target.closest('[data-close]')) { closeSheet(); resolve(null); } };
    f.onsubmit = (e) => {
      e.preventDefault();
      const out = {};
      for (const x of fields) out[x.id] = f.querySelector('#f_' + x.id).value.trim();
      const missing = fields.find((x) => x.required && !out[x.id]);
      if (missing) { const err = f.querySelector('.err'); err.textContent = missing.label + ' is needed.'; err.hidden = false; return; }
      closeSheet(); resolve(out);
    };
  });
}

/** Two-button confirmation built into the page (the WebView has no confirm dialog). */
export function confirmSheet(title, body, yes = 'Yes', danger = false) {
  return new Promise((resolve) => {
    const sheet = $('sheet');
    sheet.innerHTML = '<div class="sheet-in" role="dialog" aria-modal="true"><h3>' + esc(title) + '</h3><p>' + esc(body) + '</p><div class="row"><button class="btn ghost" data-no>Cancel</button><button class="btn' + (danger ? ' danger' : '') + '" data-yes>' + esc(yes) + '</button></div></div>';
    sheet.hidden = false;
    sheet.onclick = (e) => {
      if (e.target.closest('[data-yes]')) { closeSheet(); resolve(true); }
      else if (e.target === sheet || e.target.closest('[data-no]')) { closeSheet(); resolve(false); }
    };
  });
}

/** Current GPS position, or null. Shows a toast while waiting on a slow fix. */
let recentFix = null;
/** Other GPS watchers (map, too-close warning) share their fixes so buttons answer instantly. */
export function noteFix(lat, lon, accuracy) { recentFix = { lat, lon, accuracy: Math.round(accuracy), at: Date.now() }; }

export function gps({ timeout = 15000 } = {}) {
  return new Promise((resolve) => {
    if (recentFix && Date.now() - recentFix.at < 8000 && recentFix.accuracy <= 50) { const { lat, lon, accuracy } = recentFix; return resolve({ lat, lon, accuracy }); }
    if (!navigator.geolocation) return resolve(null);
    const slow = setTimeout(() => toast('Getting your GPS position…', 8000), 1200);
    navigator.geolocation.getCurrentPosition(
      (p) => { clearTimeout(slow); noteFix(p.coords.latitude, p.coords.longitude, p.coords.accuracy); resolve({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) }); },
      () => { clearTimeout(slow); resolve(null); },
      { enableHighAccuracy: true, timeout, maximumAge: 15000 },
    );
  });
}

export function openLink(url) {
  try {
    if (window.BoreLabNative?.openUserManualLink) { window.BoreLabNative.openUserManualLink(url); return; }
  } catch (_) { /* fall back to a normal link */ }
  window.open(url, '_blank', 'noopener');
}

/** Shows a photo full width. Resolves 'delete' if the user asks to delete it, otherwise null. */
export function photoViewer(src, caption = '', canDelete = true) {
  return new Promise((resolve) => {
    const sheet = $('sheet');
    sheet.innerHTML = '<div class="sheet-in" role="dialog" aria-modal="true" aria-label="Photo"><img class="bigphoto" src="' + esc(src) + '" alt="' + esc(caption || 'Photo') + '">' + (caption ? '<p class="sub">' + esc(caption) + '</p>' : '') +
      '<div class="row">' + (canDelete ? '<button class="btn ghost danger-text" data-del>Delete photo</button>' : '') + '<button class="btn" data-close>Close</button></div></div>';
    sheet.hidden = false;
    sheet.onclick = async (e) => {
      if (e.target.closest('[data-del]')) {
        closeSheet();
        resolve((await confirmSheet('Delete this photo?', 'It will be removed from the phone. This cannot be undone.', 'Delete', true)) ? 'delete' : null);
      } else if (e.target === sheet || e.target.closest('[data-close]')) { closeSheet(); resolve(null); }
    };
  });
}

// ---------- themed pickers ----------
// Android shows <select> lists in its own gray-and-teal style. Every <select> in the app is
// shown instead as a button that opens this list in the app's colors. The real <select>
// stays in the page (hidden) and keeps the value, so forms and settings work unchanged.
const labelOf = (sel) => sel.options[sel.selectedIndex]?.textContent || '';

export function upgradeSelect(sel) {
  if (sel.dataset.themed) return;
  sel.dataset.themed = '1';
  sel.hidden = true;
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'pick';
  btn.setAttribute('aria-haspopup', 'listbox');
  if (sel.id) btn.id = sel.id + '__pick';
  const sync = () => { btn.innerHTML = '<span>' + esc(labelOf(sel)) + '</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>'; };
  sync();
  sel.addEventListener('change', sync);
  btn.onclick = () => openPicker(sel, sync, btn);
  sel.after(btn);
  // A label pointing at the hidden select should open the picker instead.
  const lab = sel.id && document.querySelector('label[for="' + sel.id + '"]');
  if (lab) lab.htmlFor = btn.id;
}

function openPicker(sel, sync, btn) {
  const title = sel.closest('label')?.firstChild?.textContent?.trim() || 'Choose';
  const wrap = document.createElement('div');
  wrap.className = 'picker';
  wrap.innerHTML = '<div class="picker-in" role="listbox" aria-label="' + esc(title) + '"><h3>' + esc(title) + '</h3>' +
    [...sel.options].map((o, i) => '<button type="button" role="option" data-i="' + i + '" aria-selected="' + (i === sel.selectedIndex) + '"><span>' + esc(o.textContent) + '</span><i aria-hidden="true"></i></button>').join('') + '</div>';
  document.getElementById('app').appendChild(wrap);
  wrap.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'center' });
  const close = () => { wrap.remove(); btn.focus({ preventScroll: true }); };
  wrap.onclick = (e) => {
    const b = e.target.closest('[data-i]');
    if (b) {
      const i = Number(b.dataset.i);
      if (i !== sel.selectedIndex) { sel.selectedIndex = i; sel.dispatchEvent(new Event('change', { bubbles: true })); }
      sync(); close(); return;
    }
    if (e.target === wrap) close();
  };
}

/** Closes an open picker. True if there was one (used by the Back button). */
export function closePicker() { const p = document.querySelector('.picker'); if (p) { p.remove(); return true; } return false; }

export function themeSelects(root = document) { root.querySelectorAll('select:not([data-themed])').forEach(upgradeSelect); }
