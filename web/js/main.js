// App shell: the pull-out tab and tile menu, the smart + button, and switching screens.

import * as store from './store.js';
import { actionSheet, closeSheet, themeSelects, closePicker } from './ui.js';
import { scheduleAutoBackup } from './backup.js';
import { esc } from './util.js';
import { startGuard } from './guard.js';
import { startPwa } from './pwa.js';
import * as crewSync from './crewsync.js';
import * as payLock from './paylock.js';

import home from './screens/home.js';
import map from './screens/map.js';
import calendar from './screens/calendar.js';
import jobs from './screens/jobs.js';
import gear from './screens/gear.js';
import money from './screens/money.js';
import safety from './screens/safety.js';
import manuals from './screens/manuals.js';
import settings from './screens/settings.js';

const SCREENS = [home, map, calendar, jobs, gear, money, safety, manuals, settings];
const byId = Object.fromEntries(SCREENS.map((s) => [s.id, s]));
const $ = (id) => document.getElementById(id);

let current = 'home';
try { const h = location.hash.slice(1); if (byId[h]) current = h; } catch (_) { /* ignore */ }

const backStack = [];

export function go(id, opts = {}, { back = false } = {}) {
  if (!byId[id]) return;
  if (current !== id && !back) { backStack.push(current); if (backStack.length > 30) backStack.shift(); }
  if (current !== id) byId[current].leave?.();
  current = id;
  try { history.replaceState(null, '', '#' + id); } catch (_) { /* ignore */ }
  setDrawer(false);
  render(opts);
  $('view').scrollTop = 0;
}

export function render(opts = {}) {
  const s = byId[current];
  $('screenName').textContent = s.title;
  $('jobName').textContent = store.activeJob()?.name || '';
  renderTiles();
  applySide();
  renderLockBtn();
  s.render($('view'), { go, render, ...opts });
}

// Lock button in the header, only when a pay PIN is set.
function renderLockBtn() {
  const b = $('lockBtn'), on = payLock.pinSet(), shut = payLock.locked();
  b.hidden = !on;
  b.classList.toggle('open', on && !shut);
  b.setAttribute('aria-label', shut ? 'Show pay and money amounts' : 'Hide pay and money amounts');
  b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/>' + (shut ? '<path d="M8 11V7a4 4 0 0 1 8 0v4"/>' : '<path d="M8 11V7a4 4 0 0 1 7.5-2"/>') + '</svg>';
}
$('lockBtn').addEventListener('click', () => { if (payLock.locked()) payLock.unlock(); else payLock.lock(); });
payLock.onLockChange(() => render());

function renderTiles() {
  $('tiles').innerHTML = SCREENS.map((s) => '<button class="tile" data-go="' + s.id + '"' + (s.id === current ? ' aria-current="page"' : '') + '><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + s.icon + '</svg><b>' + esc(s.title) + '</b><small>' + esc(s.blurb) + '</small></button>').join('');
}

function setDrawer(open) {
  const d = $('drawer');
  d.classList.toggle('open', open);
  d.setAttribute('aria-hidden', String(!open));
  d.inert = !open;
  $('scrim').hidden = !open;
  $('app').scrollLeft = 0; document.documentElement.scrollLeft = 0; // never leave the page slid sideways
}

function applySide() {
  const st = store.get().settings;
  $('app').classList.toggle('lefty', st.side === 'left');
  $('pullTab').style.top = Math.min(85, Math.max(12, Number(st.tabTop) || 45)) + '%';
  reportTabArea();
}

// Tell Android where the tab is, so its edge-swipe Back gesture leaves the tab alone.
function reportTabArea() {
  const n = window.BoreLabNative;
  if (!n?.setTabArea) return;
  requestAnimationFrame(() => { const r = $('pullTab').getBoundingClientRect(); try { n.setTabArea(store.get().settings.side === 'left' ? 'left' : 'right', r.top, r.height); } catch (_) { /* older app */ } });
}
window.addEventListener('resize', reportTabArea);

// Android Back button: close whatever is open, then go to the screen before, then Home. Leaves the app only from Home.
window.borelabHandleBack = () => {
  if (closePicker()) return true;
  const voice = document.querySelector('.voice');
  if (voice) { voice.querySelector('[data-v="close"]')?.click(); return true; }
  const sheet = $('sheet');
  if (!sheet.hidden) { sheet.click(); if (!sheet.hidden) closeSheet(); return true; }
  if ($('drawer').classList.contains('open')) { setDrawer(false); return true; }
  const near = document.querySelector('.nearbar');
  if (near) { near.remove(); return true; }
  while (backStack.length) { const prev = backStack.pop(); if (prev !== current && byId[prev]) { go(prev, {}, { back: true }); return true; } }
  if (current !== 'home') { go('home', {}, { back: true }); return true; }
  return false;
};

// ---------- pull tab: tap to open, drag up/down to move, swipe in to open ----------
const tab = $('pullTab');
// Tap the tab: opens the menu. Swipe the tab inward: opens the menu. Drag it up or down: moves it.
// Touch events are used directly (not only pointer events) because some Android WebViews drop
// pointer events on the screen edge.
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
  if (dragged) { const top = parseFloat(tab.style.top) || 45; store.update((s) => { s.settings.tabTop = Math.round(top); }); reportTabArea(); }
  else openMenu(); // a plain tap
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
tab.addEventListener('click', () => { if (!dragged) openMenu(); }); // backup for any tap the handlers above missed

// Swipe in from the tab's edge of the screen (anywhere along it) also opens the menu.
let edge = null;
document.addEventListener('touchstart', (e) => {
  const t = e.touches[0], w = $('app').clientWidth, left = store.get().settings.side === 'left';
  edge = (left ? t.clientX < 24 : t.clientX > w - 24) && !$('drawer').classList.contains('open') && $('sheet').hidden ? { x: t.clientX, y: t.clientY } : null;
}, { passive: true });
document.addEventListener('touchmove', (e) => {
  if (!edge) return;
  const t = e.touches[0], dx = t.clientX - edge.x, inward = store.get().settings.side === 'left' ? dx : -dx;
  if (inward > 40 && Math.abs(t.clientY - edge.y) < 50) { edge = null; openMenu(); }
}, { passive: true });

// Swipe the open menu back toward its edge to close it.
let swipeClose = null;
$('drawer').addEventListener('touchstart', (e) => { swipeClose = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }, { passive: true });
$('drawer').addEventListener('touchmove', (e) => {
  if (!swipeClose) return;
  const dx = e.touches[0].clientX - swipeClose.x, out = store.get().settings.side === 'left' ? -dx : dx;
  if (out > 60 && Math.abs(e.touches[0].clientY - swipeClose.y) < 50) { swipeClose = null; setDrawer(false); }
}, { passive: true });
tab.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setDrawer(true); } });

document.addEventListener('click', (e) => {
  const g = e.target.closest('[data-go]');
  if (g) { go(g.dataset.go); return; }
  if (e.target.closest('#menuBtn')) { setDrawer(true); return; }
  if (e.target.closest('#closeDrawer') || e.target.id === 'scrim') { setDrawer(false); return; }
  if (e.target.closest('#fab')) {
    const s = byId[current];
    const acts = s.fab ? s.fab({ go, render }) : home.fab({ go, render });
    actionSheet(s.fabTitle || 'What do you want to add?', acts);
  }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { setDrawer(false); closeSheet(); } });

// Android back button arrives as a popstate in the WebView; close overlays first.
window.addEventListener('hashchange', () => { const h = location.hash.slice(1); if (byId[h] && h !== current) go(h); });

store.subscribe(() => scheduleAutoBackup());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') scheduleAutoBackup(); });

setDrawer(false);
render();
startPwa();

// Crew sync: redraw when the crew's changes arrive, but never while someone is typing or has a form open.
let remoteTimer = null;
crewSync.onRemoteChange(function redraw() {
  clearTimeout(remoteTimer);
  remoteTimer = setTimeout(() => {
    const busy = !$('sheet').hidden || document.querySelector('.voice') || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
    if (busy) redraw(); else render();
  }, 700);
});
crewSync.start();

// Every dropdown in the app uses the themed picker, including ones screens draw later.
themeSelects();
new MutationObserver(() => themeSelects()).observe($('app'), { childList: true, subtree: true });

// Too-close warning runs on every screen while it is turned on in Settings.
const say = (t) => { if (window.BoreLabVoice?.speak) window.BoreLabVoice.speak(t, 'warn'); else if (window.speechSynthesis) speechSynthesis.speak(new SpeechSynthesisUtterance(t)); };
let guardKey = '';
const syncGuard = () => { const st = store.get().settings, k = st.utilityWarn + ':' + st.utilityWarnFt; if (k !== guardKey) { guardKey = k; startGuard({ store, say }); } };
syncGuard();
store.subscribe(syncGuard);
