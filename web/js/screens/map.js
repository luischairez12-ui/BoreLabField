// Jobsite map. Street tiles come from OpenStreetMap when there is signal, and every tile you
// have looked at is kept on the phone so the same area still shows with no signal. Shots and
// markers are saved on the phone and always show, even when no street tiles are available.

import * as store from '../store.js';
import * as A from '../actions.js';
import { allPhotos, deletePhoto } from '../media.js';
import { form, toast, confirmSheet, photoViewer, gps, noteFix } from '../ui.js';
import { esc, fmt, dayOf, timeOf, validLatLon, milesBetween, feetBetween, depthText } from '../util.js';
import { STATUSES, GROUPS, groupOf, boardCounts, matches, rowLine, clusterPoints, groupStatus, distanceText } from '../mapboard.js';
import { SOURCES, tilesForBounds, boundsAround, saveTiles, MAX_SAVE_TILES } from '../tiles.js';
import { pathPoints, profile, orderedReadings, deepest, pathFeet } from '../borepath.js';
import { openVoice } from '../voicelog.js';
import { kindOf, isBore, isTrench, isLinear, kindName, statusName, lengthText, coordText, gpsFeet, feetOf, needsLength, pinLabel, KINDS } from '../worktypes.js';

const ICON = '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z"/><path d="M9 4v14M15 6v14"/>';
const L = () => window.L;

let map = null, layer = null, youMarker = null, watchId = null, lastView = null, lastFix = null;
let filter = 'all', scope = 'job', selected = null, dayFilter = '', query = '', tiles = null, routeLine = null;

function cachedTileLayer(src) {
  const Layer = L().TileLayer.extend({
    createTile(coords, done) {
      const img = document.createElement('img');
      img.alt = ''; img.setAttribute('role', 'presentation');
      const url = this.getTileUrl(coords);
      const show = (src) => { img.onload = () => done(null, img); img.onerror = () => done(new Error('tile'), img); img.src = src; };
      if (!('caches' in window)) { show(url); return img; }
      caches.open(src.cache).then(async (cache) => {
        const hit = await cache.match(url);
        if (hit) { show(URL.createObjectURL(await hit.blob())); return; }
        try {
          const res = await fetch(url, { mode: 'cors' });
          if (!res.ok) throw new Error('tile');
          cache.put(url, res.clone()).catch(() => {});
          show(URL.createObjectURL(await res.blob()));
        } catch (_) { show(url); }
      }).catch(() => show(url));
      return img;
    },
  });
  return new Layer(src.url, { maxZoom: src.maxZoom, maxNativeZoom: src.maxZoom, attribution: src.attribution });
}

const letterIcon = (letter, cls) => L().divIcon({ className: '', html: '<span class="mk ' + cls + '">' + esc(letter) + '</span>', iconSize: [28, 28], iconAnchor: [14, 14] });
// Numbered bubble with a soft ring, for pins that sit on top of each other at this zoom.
const groupIcon = (n, st) => L().divIcon({ className: '', html: '<span class="grp ' + st + '"><b>' + n + '</b></span>', iconSize: [56, 56], iconAnchor: [28, 28] });

const inGroup = (x, isMarker) => filter === 'all' || groupOf(x, isMarker) === filter;

// Everything on the board before the status filter, so the counts always add up.
function boardItems() {
  const s = store.get();
  const inScope = (x) => scope === 'all' || x.jobId === s.activeJobId;
  const onDay = (dates) => !dayFilter || dates.some((d) => dayOf(d) === dayFilter);
  const jobName = (id) => s.jobs?.find((j) => j.id === id)?.name || '';
  const shots = s.shots.filter(inScope).filter((x) => onDay([x.createdAt, x.startedAt, x.completedAt])).filter((x) => matches(x, query, jobName(x.jobId)));
  const markers = s.markers.filter(inScope).filter((x) => onDay([x.at])).filter((m) => !query || matches({ name: m.name || store.markerName(m.kind), kind: 'bore', notes: m.notes, address: store.markerName(m.kind) }, query, jobName(m.jobId)));
  return { shots, markers };
}

function records() {
  const { shots, markers } = boardItems();
  return { shots: shots.filter((x) => inGroup(x)), markers: markers.filter((m) => inGroup(m, true)) };
}

// All the spots the map should fit into view.
function boundsPoints() {
  const { shots, markers } = records();
  const pts = [];
  const shop = store.shop();
  if (shop && !query) pts.push([shop.lat, shop.lon]);
  for (const s of shots) if (validLatLon(s.lat, s.lon)) { pts.push([+s.lat, +s.lon]); pathPoints(s).forEach((p) => pts.push([p.lat, p.lon])); }
  for (const m of markers) pts.push([m.lat, m.lon]);
  return pts;
}

// Sets the view (only when asked), then draws.
function draw(ctx, opts = {}) {
  if (!map) return;
  const focus = opts.focusMarker ? store.get().markers.find((m) => m.id === opts.focusMarker) : null;
  const pts = boundsPoints();
  if (focus) map.setView([focus.lat, focus.lon], Math.max(lastView?.zoom || 0, 18));
  else if (lastView && !opts.fit) map.setView(lastView.center, lastView.zoom);
  else if (pts.length) map.fitBounds(pts, { padding: [50, 50], maxZoom: 18 });
  else map.setView([39.5, -98.35], 4);
  drawLayers(ctx);
}

// Draws lines, pins, bubbles and labels for the current view. Runs again after every zoom.
function drawLayers(ctx) {
  if (!map) return;
  layer.clearLayers();
  routeLine = null;
  const { shots, markers } = records();
  const shop = store.shop();
  if (shop) L().marker([shop.lat, shop.lon], { icon: letterIcon('⌂', 'shop'), title: 'Shop' }).addTo(layer).bindTooltip('Shop');
  const pins = [];
  for (const s of shots) {
    if (!validLatLon(s.lat, s.lon)) continue;
    const cls = s.status === 'done' ? 'done' : s.status === 'drilling' ? 'drilling' : 'todo';
    // Path: entry, then each locator reading with GPS, then exit.
    const path = pathPoints(s).map((p) => [p.lat, p.lon]);
    if (path.length > 1) {
      L().polyline(path, { className: 'shotline ' + cls + (isTrench(s) ? ' trench' : ''), weight: s.id === selected?.id ? 8 : 6, dashArray: s.status === 'done' ? null : '2 10', lineCap: 'round', lineJoin: 'round' }).addTo(layer).on('click', () => select(ctx, { type: 'shot', id: s.id }));
    }
    if (map.getZoom() >= 17) for (const r of orderedReadings(s)) {
      if (!validLatLon(r.lat, r.lon)) continue;
      L().circleMarker([Number(r.lat), Number(r.lon)], { radius: 4, className: 'reading' }).addTo(layer)
        .bindTooltip((r.rod !== '' ? 'Rod ' + esc(r.rod) + ' · ' : '') + (r.depthIn != null ? depthText(r.depthIn) : ''))
        .on('click', () => select(ctx, { type: 'shot', id: s.id }));
    }
    if (validLatLon(s.endLat, s.endLon)) {
      const end = L().circleMarker([Number(s.endLat), Number(s.endLon)], { radius: 6, className: 'shotend ' + cls }).addTo(layer).on('click', () => select(ctx, { type: 'shot', id: s.id }));
      if (isTrench(s)) end.bindTooltip(s.name + ' · point B');
    }
    pins.push({ type: 'shot', id: s.id, lat: +s.lat, lon: +s.lon, status: s.status, rec: s });
  }
  for (const m of markers) pins.push({ type: 'marker', id: m.id, lat: +m.lat, lon: +m.lon, rec: m });
  // Pins closer than a finger's width on screen become one numbered bubble; the picked one always stays a pin.
  const pinned = pins.filter((p) => p.id === selected?.id);
  const loose = pins.filter((p) => p.id !== selected?.id).map((p) => Object.assign(p, map.latLngToLayerPoint([p.lat, p.lon])));
  const groups = map.getZoom() >= map.getMaxZoom() ? loose.map((p) => ({ items: [p] })) : clusterPoints(loose, 38);
  const labels = map.getZoom() >= 15;
  for (const g of groups) {
    if (g.items.length > 1) {
      const ll = map.layerPointToLatLng([g.x, g.y]);
      L().marker(ll, { icon: groupIcon(g.items.length, groupStatus(g.items)), title: g.items.length + ' items here, tap to zoom in', zIndexOffset: 500 }).addTo(layer)
        .on('click', () => map.fitBounds(g.items.map((p) => [p.lat, p.lon]), { padding: [60, 60], maxZoom: map.getMaxZoom() }));
    } else pinned.push(g.items[0]);
  }
  for (const p of pinned) {
    const sel = p.id === selected?.id;
    if (p.type === 'shot') {
      const s = p.rec, cls = s.status === 'done' ? 'done' : s.status === 'drilling' ? 'drilling' : 'todo';
      const mk = L().marker([p.lat, p.lon], { icon: letterIcon(pinLabel(s), 'shot k-' + kindOf(s) + ' ' + cls + (sel ? ' sel' : '')), title: s.name + (isTrench(s) ? ' · point A' : ''), zIndexOffset: sel ? 1000 : 0 }).addTo(layer).on('click', () => select(ctx, { type: 'shot', id: s.id }));
      if (labels || sel) mk.bindTooltip(esc(s.address || s.name), { permanent: true, direction: 'right', offset: [14, 0], className: 'tag ' + cls + (sel ? ' sel' : '') });
    } else {
      const m = p.rec;
      L().marker([p.lat, p.lon], { icon: letterIcon(store.markerLetter(m.kind), 'marker k-' + m.kind + (sel ? ' sel' : '')), zIndexOffset: sel ? 1000 : 0 }).addTo(layer).on('click', () => select(ctx, { type: 'marker', id: m.id }));
    }
  }
  drawRoute();
  const missing = shots.filter((s) => !validLatLon(s.lat, s.lon)).length;
  const note = document.getElementById('mapNote');
  if (note) note.textContent = missing ? missing + ' item' + (missing > 1 ? 's have' : ' has') + ' no GPS yet. Open it from Jobs and save its spot when you are standing on it.' : '';
}

// Dotted line from you (blue dot) to the picked item, with how far it is.
function selectedSpot() {
  if (!selected) return null;
  const r = records();
  const x = selected.type === 'shot' ? r.shots.find((y) => y.id === selected.id) : r.markers.find((y) => y.id === selected.id);
  return x && validLatLon(x.lat, x.lon) ? [+x.lat, +x.lon] : null;
}
function drawRoute() {
  if (!map || !layer) return;
  if (routeLine) { layer.removeLayer(routeLine); routeLine = null; }
  const to = selectedSpot();
  if (!to || !lastFix) return;
  const ft = feetBetween({ lat: lastFix[0], lon: lastFix[1] }, { lat: to[0], lon: to[1] });
  if (ft < 30) return;
  routeLine = L().polyline([lastFix, to], { className: 'route', weight: 3, dashArray: '4 8', interactive: false }).addTo(layer)
    .bindTooltip(distanceText(ft), { permanent: true, direction: 'center', className: 'tag dist' });
}

// The board: a tile per kind of work (tap to show only that), then one row per item.
function renderBoard(ctx) {
  const all = boardItems();
  const c = boardCounts(all.shots, all.markers);
  if (filter !== 'all' && !c.tiles.some((t) => t.key === filter)) filter = 'all';
  const tilesEl = document.getElementById('boardTiles');
  if (tilesEl) tilesEl.innerHTML = '<button class="stat g-all" data-filter="all" aria-pressed="' + (filter === 'all') + '"><b>' + c.all + '</b><small>All</small></button>' +
    c.tiles.map((t) => '<button class="stat g-' + t.key + '" data-filter="' + t.key + '" aria-pressed="' + (filter === t.key) + '"><b>' + t.count + '</b><small>' + esc(t.name) + '</small></button>').join('');
  const list = document.getElementById('boardList');
  if (!list) return;
  const { shots, markers } = records();
  const order = { drilling: 0, todo: 1, done: 2 };
  const jobName = (id) => (scope === 'all' ? store.get().jobs?.find((j) => j.id === id)?.name || '' : '');
  const rows = [
    ...shots.slice().sort((a, b) => (order[a.status] ?? 1) - (order[b.status] ?? 1) || String(a.name).localeCompare(String(b.name), undefined, { numeric: true }))
      .map((x) => ({ id: x.id, type: 'shot', av: pinLabel(x), cls: 'k-' + kindOf(x), name: x.name, line: [rowLine(x), jobName(x.jobId), validLatLon(x.lat, x.lon) ? '' : 'no GPS'], st: STATUSES.includes(x.status) ? x.status : 'todo', stName: statusName(x) })),
    ...markers.slice().sort((a, b) => String(b.at).localeCompare(String(a.at)))
      .map((m) => ({ id: m.id, type: 'marker', av: store.markerLetter(m.kind), cls: 'marker k-' + m.kind, name: m.name || store.markerName(m.kind), line: [m.name ? store.markerName(m.kind) : '', 'Saved ' + dayOf(m.at) + ' ' + timeOf(m.at), jobName(m.jobId)], st: 'pin', stName: 'Marker' })),
  ];
  const title = filter === 'all' ? 'All work' : GROUPS.find((g) => g.key === filter)?.name;
  const head = '<div class="between boardhead"><b>' + esc(title) + ' · ' + rows.length + '</b>' + (c.work && filter === 'all' ? '<small>' + c.done + ' of ' + c.work + ' done</small>' : '') + '</div>';
  list.innerHTML = head + (rows.length ? rows.map((r) =>
    '<button class="brow' + (r.id === selected?.id ? ' sel' : '') + '" data-pick="' + esc(r.type + ':' + r.id) + '"><span class="av ' + esc(r.cls) + '">' + esc(r.av) + '</span><span class="bt"><b>' + esc(r.name) + '</b><small>' + esc(r.line.filter(Boolean).join(' · ')) + '</small></span><span class="dot st-' + r.st + '" title="' + esc(r.stName) + '" aria-label="' + esc(r.stName) + '"></span></button>').join('')
    : '<p class="sub">' + (query ? 'Nothing matches "' + esc(query) + '".' : 'Nothing here yet. Tap the orange + to add work at your spot.') + '</p>');
}

function select(ctx, sel, opts = {}) {
  selected = sel;
  renderDetail(ctx); drawLayers(ctx); renderBoard(ctx);
  const to = selectedSpot();
  if (opts.pan && to && map) map.setView(to, Math.max(map.getZoom(), 17));
}

// Photos are read from phone storage, which gets slow once there are many of them. The card is
// drawn straight away with the photos it showed last time, then again once the fresh list is in.
const photoCache = new Map();
const photoKey = (key, id) => key + ':' + id;
async function photosFor(key, id) {
  const all = await allPhotos();
  const list = all.filter((p) => p[key] === id).sort((a, b) => String(b.addedAt).localeCompare(String(a.addedAt)));
  photoCache.set(photoKey(key, id), list);
  return list;
}
const sameIds = (a, b) => !!a && a.length === b.length && a.every((p, i) => p.id === b[i].id);

let detailRun = 0;
async function renderDetail(ctx) {
  const run = ++detailRun;
  const el = document.getElementById('mapDetail');
  if (!el) return;
  draftDetail(ctx, el, null);
  if (!selected) return;
  const field = selected.type === 'shot' ? 'shotId' : 'fieldPinId', id = selected.id;
  const before = photoCache.get(photoKey(field, id));
  const fresh = await photosFor(field, id);
  if (!selected || selected.id !== id) return;
  // Only the newest call redraws, and only when the photos changed, so taps never land on a stale card.
  if (run === detailRun && el.isConnected && !sameIds(before, fresh)) draftDetail(ctx, el, fresh);
}

function draftDetail(ctx, el, freshPhotos) {
  if (!selected) { el.innerHTML = '<p class="sub">Tap a shot or marker to see its photos and notes. The blue dot is you, and the target button under the zoom buttons jumps the map to it. Tap the orange + to drop a coupling, box or other marker where you are standing.</p>'; return; }
  const s = store.get();
  const shop = store.shop();
  if (selected.type === 'shot') {
    const x = s.shots.find((y) => y.id === selected.id);
    if (!x) { selected = null; return draftDetail(ctx, el, null); }
    const photos = freshPhotos || photoCache.get(photoKey('shotId', x.id)) || [];
    if (!isBore(x)) { el.innerHTML = workCard(x, photos, shop); return; }
    const dist = shop && validLatLon(x.lat, x.lon) ? ' · ' + milesBetween(shop, { lat: +x.lat, lon: +x.lon }).toFixed(1) + ' mi from shop' : '';
    el.innerHTML = '<div class="card"><div class="between"><div><h2>' + esc(x.name) + '</h2><div class="sub">' + fmt(x.feet) + ' ft' + (x.pipeSize ? ' · ' + esc(x.pipeSize) : '') + (x.depth ? ' · ' + esc(x.depth) + ' deep' : '') + dist + '</div></div></div>' +
      '<div class="seg three">' + [['todo', 'To do'], ['drilling', 'Drilling'], ['done', 'Done']].map(([k, t]) => '<button data-status="' + k + '" aria-pressed="' + (x.status === k) + '">' + t + '</button>').join('') + '</div>' +
      (x.notes ? '<p>' + esc(x.notes) + '</p>' : '') +
      boreLog(x) +
      photoStrip(photos) +
      '<p class="sub">' + esc(A.pipeLine(x)) + (x.plannedFeet != null && Number(x.plannedFeet) !== Number(x.feet) ? ' Planned ' + fmt(x.plannedFeet) + ' ft.' : '') + '</p>' +
      '<div class="row"><button class="btn" data-a="reading">+ Locator reading here</button><button class="btn" data-a="voice">🎙 Voice log</button></div>' +
      '<div class="row"><button class="btn ghost" data-a="entry">Entry here</button><button class="btn ghost" data-a="exit">Exit here</button><button class="btn ghost" data-a="photo">+ Photo</button></div>' +
      '<div class="row">' + (validLatLon(x.lat, x.lon) ? '<a class="btn" href="https://www.google.com/maps/dir/?api=1&destination=' + x.lat + ',' + x.lon + '" target="_blank" rel="noopener noreferrer">Navigate here</a>' : '') + '<button class="btn ghost" data-a="adjust">Make longer or shorter</button></div>' +
      '<div class="row"><button class="btn ghost" data-a="edit">Edit shot</button><button class="btn ghost danger-text" data-a="delshot">Delete shot</button></div></div>';
  } else {
    const m = s.markers.find((y) => y.id === selected.id);
    if (!m) { selected = null; return draftDetail(ctx, el, null); }
    const photos = freshPhotos || photoCache.get(photoKey('fieldPinId', m.id)) || [];
    el.innerHTML = '<div class="card"><div class="between"><div><h2>' + esc(store.markerName(m.kind)) + (m.name ? ' · ' + esc(m.name) : '') + '</h2><div class="sub">Saved ' + esc(dayOf(m.at)) + ' ' + esc(timeOf(m.at)) + (m.accuracy ? ' · GPS ±' + m.accuracy + ' ft' : '') + '</div></div></div>' +
      (m.notes ? '<p>' + esc(m.notes) + '</p>' : '') + photoStrip(photos) +
      '<div class="row"><button class="btn ghost" data-a="mphoto">+ Photo</button><button class="btn ghost" data-a="medit">Edit notes</button></div>' +
      '<div class="row"><a class="btn" href="https://www.google.com/maps/dir/?api=1&destination=' + m.lat + ',' + m.lon + '" target="_blank" rel="noopener noreferrer">Navigate here</a><button class="btn ghost danger-text" data-a="mdel">Delete</button></div></div>';
  }
}

const coordRow = (label, lat, lon, acc) => '<div class="between coord"><span><small>' + esc(label) + '</small><b>' + (coordText(lat, lon) ? esc(coordText(lat, lon)) : 'Not saved yet') + '</b>' + (acc ? '<small> ±' + esc(acc) + ' ft</small>' : '') + '</span>' + (coordText(lat, lon) ? '<button class="chip" data-copy="' + esc(coordText(lat, lon)) + '">Copy</button>' : '') + '</div>';
const seg = (x) => '<div class="seg three">' + ['todo', 'drilling', 'done'].map((k) => '<button data-status="' + k + '" aria-pressed="' + (x.status === k) + '">' + statusName(x, k) + '</button>').join('') + '</div>';
const navBtn = (x) => (validLatLon(x.lat, x.lon) ? '<a class="btn" href="https://www.google.com/maps/dir/?api=1&destination=' + x.lat + ',' + x.lon + '" target="_blank" rel="noopener noreferrer">Navigate here</a>' : '');

// Trench, box or handhole: GPS spots, length or size, and the buttons for each step.
function workCard(x, photos, shop) {
  const dist = shop && validLatLon(x.lat, x.lon) ? milesBetween(shop, { lat: +x.lat, lon: +x.lon }).toFixed(1) + ' mi from shop' : '';
  let h = '<div class="card"><div class="between"><div><small class="kind">' + esc(kindName(x)) + '</small><h2>' + esc(x.name) + '</h2><div class="sub">' + esc([lengthText(x), x.pipeSize, x.depth ? x.depth + ' deep' : '', dist].filter(Boolean).join(' · ')) + '</div></div></div>' + seg(x);
  if (isTrench(x)) {
    const g = gpsFeet(x), boxes = store.get().markers.filter((m) => m.shotId === x.id);
    const hasB = validLatLon(x.endLat, x.endLon);
    h += coordRow('Point A (start)', x.lat, x.lon, x.accuracy) + coordRow('Point B (end)', x.endLat, x.endLon, x.endAccuracy) +
      '<div class="stats work"><div><b>' + (g ? fmt(g) : '–') + '</b><small>ft by GPS</small></div><div><b>' + (feetOf(x) ? fmt(feetOf(x)) : '–') + '</b><small>actual ft</small></div><div><b>' + boxes.length + '</b><small>box' + (boxes.length === 1 ? '' : 'es') + ' / HH</small></div></div>' +
      (needsLength(x) ? '<div class="verdict warn">Type in the actual length when you have measured it.</div>' : '') +
      (x.notes ? '<p>' + esc(x.notes) + '</p>' : '') + photoStrip(photos);
    if (!hasB && x.status !== 'done') h += '<div class="row"><button class="btn" data-a="tbox">+ Box here</button><button class="btn" data-a="thh">+ Handhole here</button></div>' +
      '<div class="row"><button class="btn ghost" data-a="tpoint">+ Point here (bend)</button><button class="btn ghost" data-a="photo">+ Photo</button></div>' +
      '<button class="btn big-btn exit" data-a="tend">End here · point B</button>';
    else h += '<div class="row"><button class="btn' + (needsLength(x) ? '' : ' ghost') + '" data-a="tlen">' + (feetOf(x) ? 'Fix actual length' : 'Enter actual length') + '</button><button class="btn ghost" data-a="photo">+ Photo</button></div>';
    h += '<div class="row">' + navBtn(x) + (validLatLon(x.lat, x.lon) ? '' : '<button class="btn ghost" data-a="ta">Point A here</button>') + (hasB ? '<button class="btn ghost" data-a="tb">Move point B here</button>' : '') + '</div>';
  } else {
    h += coordRow('Spot', x.lat, x.lon, x.accuracy) + (x.address ? '<p class="sub">' + esc(x.address) + '</p>' : '') + (x.notes ? '<p>' + esc(x.notes) + '</p>' : '') + photoStrip(photos) +
      '<div class="row"><button class="btn ghost" data-a="photo">+ Photo</button><button class="btn ghost" data-a="ta">Move spot here</button></div><div class="row">' + navBtn(x) + '</div>';
  }
  return h + '<div class="row"><button class="btn ghost" data-a="edit">Edit</button><button class="btn ghost danger-text" data-a="delshot">Delete</button></div></div>';
}

// Depth profile drawn as a simple side view: ground line on top, bore below it.
function profileSvg(prof) {
  if (prof.length < 2) return '';
  const W = 320, H = 130, padL = 34, padR = 10, padT = 12, padB = 22;
  const maxX = Math.max(...prof.map((p) => p.x)) || 1, maxD = Math.max(12, deepest(prof));
  const X = (x) => padL + (x / maxX) * (W - padL - padR), Y = (d) => padT + (d / maxD) * (H - padT - padB);
  const line = prof.map((p, i) => (i ? 'L' : 'M') + X(p.x).toFixed(1) + ' ' + Y(p.depthIn).toFixed(1)).join(' ');
  const ticks = [0, Math.round(maxD / 2), maxD].map((d) => '<text x="' + (padL - 4) + '" y="' + (Y(d) + 4) + '" text-anchor="end">' + Math.round(d / 12) + "'</text>").join('');
  const dots = prof.filter((p) => p.label && p.label.startsWith('Rod')).map((p) => '<circle cx="' + X(p.x) + '" cy="' + Y(p.depthIn) + '" r="3.5"/>').join('');
  return '<svg class="profile" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Depth profile of the bore">' +
    '<line class="ground" x1="' + padL + '" y1="' + Y(0) + '" x2="' + (W - padR) + '" y2="' + Y(0) + '"/>' + ticks +
    '<path d="' + line + '"/>' + dots +
    '<text x="' + padL + '" y="' + (H - 6) + '">0 ft</text><text x="' + (W - padR) + '" y="' + (H - 6) + '" text-anchor="end">' + fmt(maxX) + ' ft</text></svg>';
}

function boreLog(x) {
  const rods = orderedReadings(x);
  if (!rods.length) return '<p class="sub">Walk the bore with the locator: tap "+ Locator reading here" at each rod to save its depth and spot. The map then shows the real path and the depth profile.</p>';
  const rodLen = store.get().settings.rodLengthFt || 10;
  const prof = profile(x, rodLen), walked = pathFeet(x);
  return '<h3>Bore log</h3>' + profileSvg(prof) +
    '<div class="sub">Deepest ' + depthText(deepest(prof)) + (walked ? ' · walked path ' + fmt(walked) + ' ft' : '') + ' · ' + rodLen + ' ft rods</div>' +
    '<div class="list">' + rods.map((r) => '<button class="it" data-reading="' + esc(r.id) + '"><span><b>' + (r.rod !== '' ? 'Rod ' + esc(r.rod) : 'Reading') + (r.depthIn != null ? ' · ' + depthText(r.depthIn) : '') + (r.pitch !== '' && r.pitch != null ? ' · pitch ' + esc(r.pitch) + '%' : '') + '</b><small>' + esc([timeOf(r.at), validLatLon(r.lat, r.lon) ? 'GPS ±' + (r.accuracy || '?') + ' ft' : 'No GPS', r.note].filter(Boolean).join(' · ')) + '</small></span></button>').join('') + '</div>';
}

const photoStrip = (photos) => (photos.length ? '<div class="photos">' + photos.slice(0, 9).map((p) => '<img src="' + p.dataUrl + '" alt="Photo from ' + esc(dayOf(p.addedAt)) + '" loading="lazy" data-photo="' + esc(p.id) + '">').join('') + '</div>' : '');

async function onDetailClick(e, ctx) {
  const st = e.target.closest('[data-status]');
  if (st) {
    // Show the tap right away, then save.
    st.parentElement.querySelectorAll('[data-status]').forEach((b) => b.setAttribute('aria-pressed', String(b === st)));
    const x = store.get().shots.find((y) => y.id === selected.id);
    await A.setShotStatus(null, selected.id, st.dataset.status);
    if (x) toast(x.name + ': ' + statusName(x).toLowerCase() + '.');
    renderDetail(ctx); drawLayers(ctx); renderBoard(ctx); return;
  }
  const rd = e.target.closest('[data-reading]');
  if (rd) { A.addReading({ render: () => { renderDetail(ctx); drawLayers(ctx); renderBoard(ctx); } }, selected.id, rd.dataset.reading); return; }
  const ph = e.target.closest('[data-photo]');
  if (ph) { viewPhoto(ph.dataset.photo, ph.src, ctx); return; }
  const cp = e.target.closest('[data-copy]');
  if (cp) { try { await navigator.clipboard.writeText(cp.dataset.copy); toast('Copied ' + cp.dataset.copy); } catch (_) { toast(cp.dataset.copy, 8000); } return; }
  const a = e.target.closest('[data-a]')?.dataset.a;
  if (!a) return;
  const rerender = { render: () => { renderDetail(ctx); drawLayers(ctx); renderBoard(ctx); } };
  if (a === 'entry') A.setShotPoint(rerender, selected.id, 'start');
  if (a === 'exit') A.setShotPoint(rerender, selected.id, 'end');
  if (a === 'photo') A.addPhoto(rerender, { shotId: selected.id });
  if (a === 'edit') A.addShot(rerender, store.get().shots.find((x) => x.id === selected.id));
  if (a === 'reading') A.addReading(rerender, selected.id);
  if (a === 'voice') openVoice(rerender, selected.id);
  if (a === 'adjust') A.adjustShot(rerender, selected.id);
  if (a === 'tpoint') A.trenchPoint(rerender, selected.id, 'point');
  if (a === 'tbox') A.trenchPoint(rerender, selected.id, 'box');
  if (a === 'thh') A.trenchPoint(rerender, selected.id, 'handhole');
  if (a === 'tend') A.endTrench(rerender, selected.id);
  if (a === 'tlen') A.trenchLength(rerender, selected.id);
  if (a === 'ta') A.trenchEnd(rerender, selected.id, 'start');
  if (a === 'tb') A.trenchEnd(rerender, selected.id, 'end');
  if (a === 'delshot') { if (await A.deleteShot(null, selected.id)) { selected = null; rerender.render(); } }
  if (a === 'mphoto') A.addPhoto(rerender, { markerId: selected.id });
  if (a === 'medit') {
    const m = store.get().markers.find((x) => x.id === selected.id);
    const v = await form('Edit marker', [
      { id: 'kind', label: 'Type', type: 'select', value: m.kind, options: Object.entries(store.MARKERS).map(([k, x]) => [k, x.name]) },
      { id: 'name', label: 'Label', value: m.name, placeholder: 'e.g. 2x3 box at exit pit' },
      { id: 'notes', label: 'Notes', type: 'textarea', value: m.notes },
    ]);
    if (v) { store.update((s) => Object.assign(s.markers.find((x) => x.id === m.id), v)); rerender.render(); }
  }
  if (a === 'mdel') {
    if (await confirmSheet('Delete this marker?', 'It will be removed from the map and the calendar. Photos stay in the photo list.', 'Delete', true)) {
      store.update((s) => { s.markers = s.markers.filter((x) => x.id !== selected.id); });
      selected = null; rerender.render();
    }
  }
}

async function viewPhoto(id, src, ctx) {
  if ((await photoViewer(src)) === 'delete') { await deletePhoto(id); toast('Photo deleted.'); renderDetail(ctx); }
}

// "Find me" button under the zoom buttons: jumps the map to where you are standing.
async function findMe() {
  if (!map) return;
  let ll = lastFix;
  if (!ll) { const p = await gps(); if (p) ll = lastFix = [p.lat, p.lon]; }
  if (!ll || !map) { toast('Could not get your GPS position. Check that location is on for BoreLab.'); return; }
  map.setView(ll, Math.max(map.getZoom() || 0, 18));
  if (!youMarker) youMarker = L().circleMarker(ll, { radius: 8, className: 'you', weight: 3 }).addTo(map).bindTooltip('You');
  drawRoute();
}
function findMeControl() {
  const C = L().Control.extend({
    options: { position: 'topright' },
    onAdd() {
      const box = L().DomUtil.create('div', 'leaflet-bar findme');
      const b = L().DomUtil.create('a', '', box);
      b.href = '#'; b.title = 'Find me'; b.setAttribute('role', 'button'); b.setAttribute('aria-label', 'Find me on the map');
      b.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>';
      L().DomEvent.disableClickPropagation(box);
      L().DomEvent.on(b, 'click', (e) => { L().DomEvent.preventDefault(e); findMe(); });
      return box;
    },
  });
  return new C();
}

// Saves the street map around this job (zoom 13 to 16) so it shows with no signal.
async function saveArea() {
  if (!('caches' in window)) { toast('This phone cannot save map tiles.'); return; }
  const s = store.get();
  const pts = [];
  for (const x of s.shots.filter((y) => y.jobId === s.activeJobId)) pathPoints(x).forEach((p) => pts.push(p));
  for (const m of s.markers.filter((y) => y.jobId === s.activeJobId)) pts.push({ lat: m.lat, lon: m.lon });
  if (!pts.length && map) { const c = map.getCenter(); pts.push({ lat: c.lat, lon: c.lng }); }
  const b = boundsAround(pts, 1500);
  const [z0, z1] = SOURCES.street.saveZooms;
  let tiles = tilesForBounds(b, z0, z1);
  if (tiles.length > MAX_SAVE_TILES) tiles = tilesForBounds(b, z0, z1 - 1);
  if (tiles.length > MAX_SAVE_TILES) { toast('This job is spread too far to save in one go. Zoom the map to one part and use the street map there to keep it.'); return; }
  const ok = await confirmSheet('Save this job area?', 'Downloads about ' + tiles.length + ' street map pieces (roughly ' + Math.max(1, Math.round(tiles.length * 15 / 1024)) + ' MB) around ' + (store.activeJob()?.name || 'this job') + '. Use Wi-Fi if you can. Closer zoom and satellite are saved as you look at them.', 'Save');
  if (!ok) return;
  const r = await saveTiles(SOURCES.street, tiles, (d, t) => { if (d % 25 === 0 || d === t) toast('Saving map… ' + d + ' of ' + t, 4000); });
  toast(r.failed ? 'Saved ' + (r.saved + r.skipped) + ' of ' + tiles.length + '. ' + r.failed + ' could not download, try again with signal.' : 'Job area saved. The street map works here with no signal.');
}

function startWatch() {
  if (!navigator.geolocation || watchId != null) return;
  watchId = navigator.geolocation.watchPosition((p) => {
    if (!map) return;
    const ll = [p.coords.latitude, p.coords.longitude];
    lastFix = ll;
    noteFix(p.coords.latitude, p.coords.longitude, p.coords.accuracy);
    if (!youMarker) youMarker = L().circleMarker(ll, { radius: 8, className: 'you', weight: 3 }).addTo(map).bindTooltip('You');
    else youMarker.setLatLng(ll);
    if (selected) drawRoute();
  }, () => {}, { enableHighAccuracy: true, maximumAge: 10000 });
}

export default {
  id: 'map', title: 'Map', blurb: 'Shots and markers', icon: ICON,
  fabTitle: 'Drop at your GPS spot',
  render(el, ctx) {
    if (ctx.day !== undefined) dayFilter = ctx.day || '';
    if (ctx.select) selected = ctx.select;
    const sat = store.get().settings.mapLayer === 'satellite';
    const job = store.activeJob();
    el.innerHTML =
      (dayFilter ? '<div class="verdict good between">Showing ' + esc(dayFilter) + ' only<button class="chip" data-clearday>Show all days</button></div>' : '') +
      '<section class="board">' +
        '<div class="between boardtop"><div><small class="kind">Job board</small><h2>' + esc(scope === 'all' ? 'All jobs' : job?.name || 'This job') + '</h2></div>' +
        '<button class="chip" data-scope aria-pressed="' + (scope === 'all') + '">' + (scope === 'all' ? 'Show this job' : 'Show all jobs') + '</button></div>' +
        '<div class="stats board-tiles" id="boardTiles"></div>' +
        '<div class="mapbox">' +
          '<div class="mapbar"><label class="msearch"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>' +
            '<input type="search" id="mapq" placeholder="Search shot, plow, box…" value="' + esc(query) + '" aria-label="Search the map" enterkeyhint="search"></label>' +
            '<div class="seg two mlayer"><button data-layer="street" aria-pressed="' + !sat + '">Map</button><button data-layer="satellite" aria-pressed="' + sat + '">Satellite</button></div></div>' +
          '<div id="leaf" class="' + (sat ? 'sat' : 'street') + '" role="application" aria-label="Jobsite map"></div>' +
          '<button class="chip msave" data-saveoffline>Save area offline</button>' +
        '</div>' +
        '<div class="boardlist" id="boardList"></div>' +
      '</section>' +
      '<p class="sub" id="mapNote"></p><div id="mapDetail"></div>';
    renderBoard(ctx);
    if (!L()) { document.getElementById('leaf').innerHTML = '<p class="sub" style="padding:16px">The map could not load.</p>'; return; }
    if (map) { lastView = { center: map.getCenter(), zoom: map.getZoom() }; map.remove(); map = null; youMarker = null; }
    map = L().map('leaf', { zoomControl: false, attributionControl: true });
    L().control.zoom({ position: 'topright' }).addTo(map);
    tiles = cachedTileLayer(SOURCES[store.get().settings.mapLayer] || SOURCES.street).addTo(map);
    findMeControl().addTo(map);
    layer = L().layerGroup().addTo(map);
    if (lastFix) youMarker = L().circleMarker(lastFix, { radius: 8, className: 'you', weight: 3 }).addTo(map).bindTooltip('You');
    draw(ctx, { fit: !lastView || ctx.fit, focusMarker: ctx.focusMarker });
    map.on('zoomend', () => drawLayers(ctx));
    renderDetail(ctx);
    startWatch();
    const refit = () => { lastView = null; renderBoard(ctx); draw(ctx, { fit: true }); };
    el.oninput = (e) => { if (e.target.id === 'mapq') { query = e.target.value.trim(); refit(); } };
    el.onclick = (e) => {
      const f = e.target.closest('[data-filter]');
      if (f) { filter = filter === f.dataset.filter ? 'all' : f.dataset.filter; refit(); return; }
      const pk = e.target.closest('[data-pick]');
      if (pk) { const [type, id] = pk.dataset.pick.split(/:(.*)/s); select(ctx, { type, id }, { pan: true }); document.getElementById('mapDetail')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
      if (e.target.closest('[data-scope]')) { scope = scope === 'all' ? 'job' : 'all'; lastView = null; ctx.render({ fit: true }); return; }
      const ly = e.target.closest('[data-layer]');
      if (ly) {
        if (store.get().settings.mapLayer === ly.dataset.layer || (!store.get().settings.mapLayer && ly.dataset.layer === 'street')) return;
        store.update((x) => { x.settings.mapLayer = ly.dataset.layer; });
        if (map && tiles) { map.removeLayer(tiles); tiles = cachedTileLayer(SOURCES[ly.dataset.layer] || SOURCES.street).addTo(map); tiles.bringToBack(); }
        document.getElementById('leaf').className = ly.dataset.layer === 'satellite' ? 'sat' : 'street';
        ly.parentElement.querySelectorAll('[data-layer]').forEach((b) => b.setAttribute('aria-pressed', String(b === ly)));
        return;
      }
      if (e.target.closest('[data-saveoffline]')) { saveArea(); return; }
      if (e.target.closest('[data-clearday]')) { dayFilter = ''; lastView = null; ctx.render({ fit: true }); return; }
      if (e.target.closest('#mapDetail')) onDetailClick(e, ctx);
    };
  },
  leave() {
    if (watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
    if (map) { lastView = { center: map.getCenter(), zoom: map.getZoom() }; map.remove(); map = null; youMarker = null; }
  },
  fab: (ctx) => [
    ...['coupling', 'box', 'handhole', 'tie-in'].map((k, i) => ({ label: store.markerName(k), icon: store.markerLetter(k), hot: i < 2, run: () => A.dropMarker(ctx, k) })),
    { label: 'Marked utility (paint/flag)', icon: '⚠', run: () => A.pickUtility(ctx) },
    { label: 'Bore shot here', icon: 'S', run: () => A.addShot(ctx) },
    { label: 'Start trench here (point A)', icon: KINDS.trench.letter, run: () => A.startTrench(ctx) },
    { label: 'Start plow here (point A)', icon: KINDS.plow.letter, run: () => A.startTrench(ctx, 'plow') },
    { label: 'Box job here', icon: KINDS.box.letter, run: () => A.addSpotJob(ctx, 'box') },
    { label: 'Handhole job here', icon: KINDS.handhole.letter, run: () => A.addSpotJob(ctx, 'handhole') },
    { label: 'Photo', icon: 'P', run: () => A.addPhoto(ctx) },
    { label: 'Other marker', icon: '★', run: () => A.dropMarker(ctx, 'custom') },
  ],
};
