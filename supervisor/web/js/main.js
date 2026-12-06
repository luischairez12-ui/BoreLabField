// App shell: the pull-out tab and tile menu (right edge by default), the + button, and switching screens.
// Same feel as BoreLab Field.

import * as store from './store.js';
import * as sync from './sync.js';
import { actionSheet, closeSheet, themeSelects, closePicker } from './shared/ui.js';
import { esc } from './shared/util.js';
import { scheduleAutoBackup } from './backup.js';
import { startPwa } from './pwa.js';
import { closeEditor } from './redline/editor.js';

import crews from './screens/crews.js';
import redlines from './screens/redlines.js';
import map from './screens/map.js';
import calendar from './screens/calendar.js';
import hours from './screens/hours.js';
import settings from './screens/settings.js';

const SCREENS = [crews, redlines, map, calendar, hours, settings];
const byId = Object.fromEntries(SCREENS.map((s) => [s.id, s]));
const $ = (id) => document.getElementById(id);

let current = 'crews', opts = {};
try { const h = location.hash.slice(1); if (byId[h]) current = h; } catch (_) { /* ignore */ }
const backStack = [];

export function go(id, o = {}, { back = false } = {}) {
  if (!byId[id]) return;
  if (!back && (current !== id || o.crew !== opts.crew)) { backStack.push([current, opts]); if (backStack.length > 30) backStack.shift(); }
  if (current !== id) byId[current].leave?.();
  current = id;
  try { history.replaceState(null, '', '#' + id); } catch (_) { /* ignore */ }
  setDrawer(false);
  render(o);
  $('view').scrollTop = 0;
}

/** Draws the current screen. With no argument it keeps the screen's last options (crew page stays open). */
export function render(o) {
  if (o) opts = o;
  const s = byId[current];
  $('screenName').textContent = s.title;
  $('crewName').textContent = opts.crew ? store.crewByCode(opts.crew)?.label || '' : (store.get().crews.length ? store.get().crews.length + ' crew' + (store.get().crews.length > 1 ? 's' : '') : '');
  $('tiles').innerHTML = SCREENS.map((x) => '<button class="tile" data-go="' + x.id + '"' + (x.id === current ? ' aria-current="page"' : '') + '><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + x.icon + '</svg><b>' + esc(x.title) + '</b><small>' + esc(x.blurb) + '</small></button>').join('');
  applySide();
  s.render($('view'), { go, render, current: () => current, ...opts });
}

function setDrawer(open) {
  const d = $('drawer');
  d.classList.toggle('open', open);
  d.setAttribute('aria-hidden', String(!open));
  d.inert = !open;
  $('scrim').hidden = !open;
}

function applySide() {
  const st = store.get().settings;
  $('app').classList.toggle('lefty', st.side === 'left');
  $('pullTab').style.top = Math.min(85, Math.max(12, Number(st.tabTop) || 45)) + '%';
  const n = window.BoreLabNative;
  if (n?.setTabArea) requestAnimationFrame(() => { const r = $('pullTab').getBoundingClientRect(); try { n.setTabArea(st.side === 'left' ? 'left' : 'right', r.top, r.height); } catch (_) { /* older app */ } });
}

// Android Back: close what is open, then go to the screen before, then the board. Leaves the app only from the board.
window.borelabHandleBack = () => {
  if (closePicker()) return true;
  if (!$('sheet').hidden) { closeSheet(); return true; }
  if (closeEditor()) return true;
  if ($('drawer').classList.contains('open')) { setDrawer(false); return true; }
  while (backStack.length) { const [prev, o] = backStack.pop(); if (byId[prev]) { go(prev, o, { back: true }); return true; } }
  if (current !== 'crews' || opts.crew) { go('crews', {}, { back: true }); return true; }
  return false;
};

// ---------- pull tab: tap to open, swipe in to open, drag up/down to move ----------
const tab = $('pullTab');
let drag = null, dragged = false, lastOpen = 0;
const openMenu = () => { if (Date.now() - lastOpen < 400) return; lastOpen = Date.now(); setDrawer(true); };
const pt = (e) => (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]) || e;
function dragStart(e) { const p = pt(e); drag = { y: p.clientY, x: p.clientX, top: Number(store.get().settings.tabTop) || 45 }; dragged = false; }
function dragMove(e) {
  if (!drag) return;
  const p = pt(e), dy = p.clientY - drag.y, dx = p.clientX - drag.x;
  const inward = store.get().settings.side === 'left' ? dx : -dx;
  if (!dragged && inward > 16 && Math.abs(dx) > Math.abs(dy)) { drag = null; openMenu(); return; }
  if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) { dragged = true; tab.classList.add('dragging'); }
  if (dragged) { tab.style.top = Math.min(85, Math.max(12, drag.top + (dy / $('app').clientHeight) * 100)) + '%'; if (e.cancelable) e.preventDefault(); }
}
function dragEnd() {
  if (!drag) return;
  tab.classList.remove('dragging');
  if (dragged) { const top = parseFloat(tab.style.top) || 45; store.update((s) => { s.settings.tabTop = Math.round(top); }); applySide(); } else openMenu();
  drag = null;
}
if ('ontouchstart' in window) {
  tab.addEventListener('touchstart', dragStart, { passive: true });
  tab.addEventListener('touchmove', dragMove, { passive: false });
  tab.addEventListener('touchend', (e) => { if (e.cancelable) e.preventDefault(); dragEnd(); });
  tab.addEventListener('touchcancel', dragEnd);
} else {
  tab.addEventListener('pointerdown', (e) => { dragStart(e); try { tab.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ } });
  tab.addEventListener('pointermove', dragMove);
  tab.addEventListener('pointerup', dragEnd);
  tab.addEventListener('pointercancel', dragEnd);
}
tab.addEventListener('click', () => { if (!dragged) openMenu(); });
tab.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setDrawer(true); } });

let swipeClose = null;
$('drawer').addEventListener('touchstart', (e) => { swipeClose = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }, { passive: true });
$('drawer').addEventListener('touchmove', (e) => {
  if (!swipeClose) return;
  const dx = e.touches[0].clientX - swipeClose.x, out = store.get().settings.side === 'left' ? -dx : dx;
  if (out > 60 && Math.abs(e.touches[0].clientY - swipeClose.y) < 50) { swipeClose = null; setDrawer(false); }
}, { passive: true });

document.addEventListener('click', (e) => {
  const g = e.target.closest('[data-go]');
  if (g && !e.target.closest('.editor')) { go(g.dataset.go); return; }
  if (e.target.closest('#menuBtn')) { setDrawer(true); return; }
  if (e.target.closest('#closeDrawer') || e.target.id === 'scrim') { setDrawer(false); return; }
  if (e.target.closest('#fab')) { const s = byId[current]; actionSheet(s.fabTitle || 'What do you want to do?', (s.fab || crews.fab)({ go, render })); }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { setDrawer(false); closeSheet(); } });

setDrawer(false);
render(opts);
startPwa();

// Crews' changes arrive in the background: redraw, but not while a form, the editor or the map is in use.
sync.onChange(function redraw() {
  const busy = !$('sheet').hidden || document.querySelector('.editor') || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) || current === 'map' || current === 'redlines';
  if (busy) return;
  render();
});
sync.start();
store.subscribe(() => scheduleAutoBackup());
window.addEventListener('borelabs-sheets', () => scheduleAutoBackup());

themeSelects();
new MutationObserver(() => themeSelects()).observe($('app'), { childList: true, subtree: true });
