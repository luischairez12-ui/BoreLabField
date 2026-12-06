// Map of every crew's jobs and bores. It shows the work (where bores are and how far along),
// never where people are.

import * as store from '../store.js';
import * as sync from '../sync.js';
import { SOURCES } from '../shared/tiles.js';
import { pathPoints } from '../shared/borepath.js';
import { esc, fmt, dayOf, depthText, validLatLon } from '../shared/util.js';
import { label } from '../common.js';
import { newAsBuilt } from './redlines.js';

const ICON = '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z"/><path d="M9 4v14M15 6v14"/>';
const L = () => window.L;
let map = null, layer = null, base = null, crewFilter = 'all', statusFilter = 'all', selected = null, lastView = null;

function cachedTileLayer(src) {
  const Layer = L().TileLayer.extend({
    createTile(coords, done) {
      const img = document.createElement('img');
      img.alt = '';
      const url = this.getTileUrl(coords);
      const show = (u) => { img.onload = () => done(null, img); img.onerror = () => done(new Error('tile'), img); img.src = u; };
      if (!('caches' in window)) { show(url); return img; }
      caches.open(src.cache).then(async (cache) => {
        const hit = await cache.match(url);
        if (hit) { show(URL.createObjectURL(await hit.blob())); return; }
        try { const res = await fetch(url, { mode: 'cors' }); if (!res.ok) throw new Error('tile'); cache.put(url, res.clone()).catch(() => {}); show(URL.createObjectURL(await res.blob())); }
        catch (_) { show(url); }
      }).catch(() => show(url));
      return img;
    },
  });
  return new Layer(src.url, { maxZoom: src.maxZoom, maxNativeZoom: src.maxZoom, attribution: src.attribution });
}

const STATUS = { done: '#2d8a4e', drilling: '#c98a12', todo: '#8a96a3' };

function draw(ctx, fit) {
  layer.clearLayers();
  const bounds = [];
  for (const c of store.get().crews) {
    if (crewFilter !== 'all' && crewFilter !== c.code) continue;
    const d = sync.data(c.code);
    const jobs = new Map((d.jobs || []).map((j) => [j.id, j]));
    for (const s of d.shots || []) {
      if (jobs.get(s.jobId)?.archived) continue;
      if (statusFilter === 'done' && s.status !== 'done') continue;
      if (statusFilter === 'left' && s.status === 'done') continue;
      const pts = pathPoints(s);
      if (!pts.length) continue;
      const ll = pts.map((p) => [p.lat, p.lon]);
      bounds.push(...ll);
      const isSel = selected && selected.shot === s.id;
      const pick = () => { selected = { crew: c.code, shot: s.id }; draw(ctx, false); details(ctx); };
      if (ll.length > 1) {
        L().polyline(ll, { color: '#fff', weight: isSel ? 11 : 8, opacity: 0.9 }).addTo(layer).on('click', pick);
        L().polyline(ll, { color: STATUS[s.status] || STATUS.todo, weight: isSel ? 7 : 5, dashArray: s.status === 'todo' ? '8 8' : null }).addTo(layer).on('click', pick);
      }
      L().marker(ll[0], { icon: L().divIcon({ className: '', html: '<span class="mk crewmk' + (isSel ? ' sel' : '') + '" style="background:' + esc(c.color) + '">' + esc(String(s.name || '').replace(/\D+/g, '').slice(-3) || '•') + '</span>', iconSize: [30, 30], iconAnchor: [15, 15] }) }).addTo(layer).on('click', pick);
    }
    for (const m of d.markers || []) {
      if (!validLatLon(m.lat, m.lon) || jobs.get(m.jobId)?.archived) continue;
      if (!['gas', 'power', 'comm', 'water', 'sewer', 'utility'].includes(m.kind)) continue;
      L().circleMarker([m.lat, m.lon], { radius: 6, color: '#fff', weight: 2, fillColor: { gas: '#e0b400', power: '#d32f2f', comm: '#ef6c00', water: '#1e63c4', sewer: '#2e7d32' }[m.kind] || '#6a1b9a', fillOpacity: 1 }).addTo(layer).bindTooltip(esc(m.name || m.kind));
    }
  }
  if (fit && bounds.length) map.fitBounds(bounds, { padding: [30, 30], maxZoom: 18 });
  else if (fit && !bounds.length) map.setView([39.5, -98.35], 4);
}

function details(ctx) {
  const box = document.getElementById('mapDetail');
  if (!box) return;
  if (!selected) { box.innerHTML = '<p class="sub">Tap a bore to see it and make an as-built redline. Green is done, gold is drilling, dashed gray is not started.</p>'; return; }
  const d = sync.data(selected.crew), s = (d.shots || []).find((x) => x.id === selected.shot);
  if (!s) { selected = null; details(ctx); return; }
  const job = (d.jobs || []).find((j) => j.id === s.jobId);
  const deep = Math.max(0, ...(s.readings || []).map((r) => Number(r.depthIn) || 0));
  box.innerHTML = '<div class="between"><div><b>' + esc(s.name) + ' · ' + fmt(s.feet) + ' ft' + (s.pipeSize ? ' · ' + esc(s.pipeSize) : '') + '</b><small class="sub" style="display:block">' + esc(label(selected.crew)) + ' · ' + esc(job?.name || '') + '</small></div><span class="pill ' + (s.status === 'done' ? 'good' : s.status === 'drilling' ? 'warn' : '') + '">' + (s.status === 'done' ? 'Done ' + esc(dayOf(s.completedAt).slice(5)) : s.status === 'drilling' ? 'Drilling' : 'Not started') + '</span></div>' +
    '<p class="sub">' + ((s.readings || []).length ? s.readings.length + ' rods logged' + (deep ? ', deepest ' + depthText(deep) : '') : 'No rod depths logged') + (s.notes ? ' · ' + esc(s.notes) : '') + '</p>' +
    '<div class="row"><button class="btn" data-asb>As-built redline</button><button class="btn ghost" data-crewpage>Crew page</button></div>';
}

export default {
  id: 'map', title: 'Map', blurb: 'Jobs and bores', icon: ICON,
  fabTitle: 'Map',
  render(el, ctx) {
    if (ctx.crew) { crewFilter = ctx.crew; selected = ctx.shot ? { crew: ctx.crew, shot: ctx.shot } : selected; }
    const st = store.get().settings, list = store.get().crews;
    el.innerHTML = '<div class="chips">' + [['all', 'All crews'], ...list.map((c) => [c.code, c.label])].map(([k, n]) => '<button class="chip" data-crewf="' + esc(k) + '" aria-pressed="' + (crewFilter === k) + '">' + esc(n) + '</button>').join('') + '</div>' +
      '<div class="seg three">' + [['all', 'All bores'], ['left', 'Not done'], ['done', 'Done']].map(([k, n]) => '<button data-stat="' + k + '" aria-pressed="' + (statusFilter === k) + '">' + n + '</button>').join('') + '</div>' +
      '<div class="mapbox"><div id="leaf"></div></div><div class="row tight"><button class="btn ghost small" data-layer>' + (st.mapLayer === 'satellite' ? 'Street map' : 'Satellite') + '</button><button class="btn ghost small" data-fit>Show all</button></div><div class="card" id="mapDetail"></div>';
    if (!L()) { el.querySelector('#leaf').innerHTML = '<p class="sub">The map could not load.</p>'; return; }
    map?.remove();
    map = L().map('leaf', { zoomControl: true, attributionControl: true });
    base = cachedTileLayer(SOURCES[st.mapLayer] || SOURCES.street).addTo(map);
    layer = L().layerGroup().addTo(map);
    const focus = ctx.shot && selected;
    if (lastView && !focus && !ctx.crew) { map.setView(lastView.c, lastView.z); draw(ctx, false); } else draw(ctx, true);
    if (focus) { const s = (sync.data(selected.crew).shots || []).find((x) => x.id === selected.shot); const p = s && pathPoints(s); if (p?.length) map.fitBounds(p.map((q) => [q.lat, q.lon]), { padding: [60, 60], maxZoom: 19 }); }
    map.on('moveend', () => { lastView = { c: map.getCenter(), z: map.getZoom() }; });
    setTimeout(() => map?.invalidateSize(), 50);
    details(ctx);
    el.onclick = (e) => {
      const cf = e.target.closest('[data-crewf]'); if (cf) { crewFilter = cf.dataset.crewf; selected = null; lastView = null; ctx.render({}); return; }
      const sf = e.target.closest('[data-stat]'); if (sf) { statusFilter = sf.dataset.stat; ctx.render({}); return; }
      if (e.target.closest('[data-layer]')) { store.update((s) => { s.settings.mapLayer = s.settings.mapLayer === 'satellite' ? 'street' : 'satellite'; }); ctx.render({}); return; }
      if (e.target.closest('[data-fit]')) { draw(ctx, true); return; }
      if (e.target.closest('[data-asb]') && selected) { const s = sync.data(selected.crew).shots.find((x) => x.id === selected.shot); newAsBuilt(ctx, { code: selected.crew, jobId: s.jobId, shotIds: [s.id] }); return; }
      if (e.target.closest('[data-crewpage]') && selected) ctx.go('crews', { crew: selected.crew });
    };
  },
  leave() { if (map) { lastView = { c: map.getCenter(), z: map.getZoom() }; map.remove(); map = null; } },
  fab: (ctx) => [{ label: 'Redline a plan', icon: '✎', hot: true, run: () => ctx.go('redlines', { start: true }) }],
};
