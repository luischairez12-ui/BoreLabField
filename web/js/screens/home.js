import * as store from '../store.js';
import * as A from '../actions.js';
import { planDay, pipeCheck, loadList, GOALS } from '../planner.js';
import { esc, clock, toMinutes, fmt, milesBetween, validLatLon, today } from '../util.js';
import { openVoice } from '../voicelog.js';
import { actionSheet, confirmSheet } from '../ui.js';
import { depthText } from '../util.js';
import { hitchTotals } from '../hitch.js';
import { allReceipts } from '../media.js';
import { hasDrive, daysSinceBackup } from '../backup.js';
import { money, locked, unlockChip } from '../paylock.js';
import { forecastFor, hoursFor, rainDuring, rainWindows } from '../weather.js';
import { isBore, isPlow, trenchOpen, needsLength, coordText, gpsFeet, lengthText, KINDS } from '../worktypes.js';

const ICON = '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>';

let receiptsCache = [];
/** How the pay estimate adds up, so it can be checked against a paycheck. */
function payLine(t) {
  const parts = [fmt(t.reg, 1) + ' h × ' + money(t.rate)];
  if (t.ot) parts.push(fmt(t.ot, 1) + ' h overtime × ' + money(t.otRate));
  if (t.perDiemDays && t.perDiem) parts.push(t.perDiemDays + ' days × ' + money(t.perDiem));
  let h = '<span class="sub">' + parts.join(' + ') + '. Hours match Money > Hours.</span>';
  if (t.taxes) {
    const x = t.taxes;
    h += '<div class="between"><span class="sub">Take-home after estimated taxes (single)</span><b>' + money(t.takeHome) + '</b></div>' +
      '<span class="sub">Federal ' + money(x.federal) + ' + Social Security ' + money(x.socialSecurity) + ' + Medicare ' + money(x.medicare) + (x.state ? ' + state ' + money(x.state) : '') + ' = ' + money(x.total) + ' off. Per diem not taxed. A rough guess, your paycheck can differ.</span>';
  }
  return h;
}

function hitchCard() {
  const h = A.currentHitch();
  if (!h) return '<div class="card hitch"><div class="between"><div><h3>Rotation</h3><span class="sub">Set your 17-day hitch to see what day you are on and your hitch totals.</span></div><button class="btn small" data-h="setup">Set up</button></div></div>';
  const t = hitchTotals(store.get(), h.hitchStart, h.hitchEnd, { receipts: receiptsCache });
  const fmtD = (d) => new Date(d + 'T12:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const head = h.offNow
    ? '<h3>Home</h3><div class="big">' + h.daysToNext + ' day' + (h.daysToNext === 1 ? '' : 's') + '</div><div class="sub">until the next hitch starts ' + fmtD(h.nextStart) + '</div>'
    : '<h3>Hitch · ' + fmtD(h.hitchStart) + ' to ' + fmtD(h.hitchEnd) + '</h3><div class="big">Day ' + h.dayNum + ' of ' + h.on + '</div><div class="sub">' + (h.daysLeft ? h.daysLeft + ' day' + (h.daysLeft === 1 ? '' : 's') + ' to home' : 'Last day. Going home tomorrow.') + '</div>';
  const pct = h.offNow ? 100 : Math.round(h.dayNum / h.on * 100);
  return '<div class="card hitch">' + head + '<div class="bar"><i style="width:' + pct + '%"></i></div>' +
    '<div class="stats"><div><b>' + fmt(t.hours, 1) + '</b><small>hours</small></div><div><b>' + fmt(t.ot, 1) + '</b><small>overtime</small></div><div><b>' + fmt(t.feet) + '</b><small>ft drilled</small></div></div>' +
    (t.pay != null && locked() ? unlockChip() : t.pay != null ? '<div class="between"><span class="sub">Pay estimate this hitch' + (t.perDiemDays ? ' (incl. ' + t.perDiemDays + ' days per diem)' : '') + '</span><b>' + money(t.pay) + '</b></div>' + payLine(t) : '<button class="chip" data-h="setup">Add your rate to see a pay estimate</button>') +
    '<button class="btn' + (h.offNow || h.daysLeft <= 1 ? '' : ' ghost') + '" data-h="report">End-of-hitch report</button><button class="chip" data-h="setup">Edit rotation or pay</button></div>';
}

function clockCard() {
  const open = A.clockedIn();
  if (!open.length) return '<div class="card"><div class="between"><div><h3>Clock</h3><div class="big">Off</div><div class="sub">Not clocked in</div></div><button class="btn" data-a="clock">Clock in</button></div></div>';
  const start = new Date(Math.min(...open.map((t) => new Date(t.start))));
  const mins = Math.max(0, (Date.now() - start) / 60000);
  return '<div class="card"><div class="between"><div><h3>On the clock</h3><div class="big">' + Math.floor(mins / 60) + ':' + String(Math.floor(mins % 60)).padStart(2, '0') + '</div><div class="sub">Since ' + clock(start.getHours() * 60 + start.getMinutes()) + ' · ' + open.length + (open.length === 1 ? ' person' : ' people') + '</div></div><button class="btn ghost" data-a="clock">Clock out</button></div></div>';
}

let lastPlan = null, rerender = null;

// Rain hours for a day, from the shop or the first shot with GPS. Null when there is no forecast yet.
function rainFor(day, shots) {
  const st = store.get().settings;
  if (st.rainCheck === false) return null;
  const pt = store.shop() || shots.find((x) => validLatLon(x.lat, x.lon));
  if (!pt) return null;
  const fc = forecastFor({ lat: Number(pt.lat), lon: Number(pt.lon) }, () => rerender?.());
  const hrs = fc ? hoursFor(fc, day) : [];
  return hrs.length ? hrs : null;
}
const hourText = (h) => clock(h * 60).replace(':00', '');
function rainLine(hours, startMin, endMin) {
  if (!hours) return '';
  const w = rainWindows(hours, startMin, endMin);
  if (!w.length) return '<div class="sub">☀ No rain expected during work hours.</div>';
  return '<div class="verdict warn">☔ Rain likely ' + w.map((x) => hourText(x.from) + ' to ' + hourText(x.to) + ' (' + x.prob + '%)').join(', ') + '. Shots that land in that time are marked.</div>';
}
const tomorrowDay = () => { const d = new Date(); d.setDate(d.getDate() + 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

function planCard() {
  lastPlan = null;
  const st = store.get().settings;
  // Only bore shots are planned: trenches have no length until they are dug, boxes have none at all.
  const shots = store.jobShots().filter((s) => s.status !== 'done' && isBore(s));
  let h = '<div class="card"><h3>Plan my day</h3>';
  if (!shots.length) return h + '<p class="sub">No shots left on this job. Tap + to add a bore shot.</p></div>';
  h += '<div class="row"><label class="f" for="planStart">Start<input id="planStart" type="time" value="' + esc(st.planStart) + '"></label><label class="f" for="planFinish">Finish by<input id="planFinish" type="time" value="' + esc(st.planFinish) + '"></label></div>' +
    '<label class="f" for="planGoal">What matters most<select id="planGoal">' + Object.entries(GOALS).map(([k, t]) => '<option value="' + k + '"' + (k === st.planGoal ? ' selected' : '') + '>' + esc(t) + '</option>').join('') + '</select></label>';
  const shop = store.shop();
  const p = planDay({ shots, shop, startMin: toMinutes(st.planStart), finishMin: toMinutes(st.planFinish), goal: st.planGoal, settings: st });
  lastPlan = p;
  if (!p.ok) return h + '<div class="verdict warn">Nothing fits before ' + clock(toMinutes(st.planFinish)) + '. Try a later finish time.</div></div>';
  const rain = rainFor(today(), shots);
  h += rainLine(rain, toMinutes(st.planStart), p.end);
  const wet = (x) => { const r = rain && rainDuring(rain, x.at, x.at + x.min); return r && r.prob >= 50 ? '<small class="wet">☔ ' + r.prob + '% chance of rain</small>' : ''; };
  h += '<div class="verdict ' + (p.leftover.length ? 'warn' : 'good') + '">' + (p.leftover.length
    ? 'You can do ' + p.order.length + ' of ' + p.todoCount + ' shots (' + fmt(p.feet) + ' ft), done by ' + clock(p.end) + '.'
    : 'All ' + p.todoCount + ' shots fit. Done by ' + clock(p.end) + '.') + '</div><ul class="plan">';
  for (const s of p.steps) {
    if (s.kind === 'drive') h += '<li class="drive"><span class="t">' + clock(s.at) + '</span><span class="what"><b>Drive to ' + esc(s.to.name) + '</b>' + (shop && validLatLon(s.to.lat, s.to.lon) ? '<small>' + milesBetween(shop, s.to).toFixed(1) + ' mi from shop</small>' : s.guessed ? '<small>No GPS on this shot, drive time guessed</small>' : '') + '</span><span class="sub">' + Math.round(s.min) + ' min</span></li>';
    else if (s.kind === 'shot') h += '<li><span class="t">' + clock(s.at) + '</span><span class="what"><b>' + esc(s.shot.name) + ' · ' + fmt(s.shot.feet) + ' ft</b><small>' + esc([s.shot.pipeSize, s.shot.notes].filter(Boolean).join(' · ')) + '</small>' + wet(s) + '</span><span class="pill acc">' + Math.round(s.min) + ' min</span></li>';
    else h += '<li class="drive"><span class="t">' + clock(s.at) + '</span><span class="what"><b>Back to shop</b><small>Arrive ' + clock(s.at + s.min) + '</small></span><span class="sub">' + Math.round(s.min) + ' min</span></li>';
  }
  h += '</ul>';
  const pipe = pipeCheck(p.order, store.pipeOnTruck(), st.allowance);
  h += '<div class="chips">' + pipe.map((x) => '<span class="pill ' + (x.short ? 'bad' : 'good') + '">' + esc(x.size) + ': need ' + fmt(x.need) + ' ft, truck has ' + fmt(x.have) + '</span>').join('') + '</div>';
  const why = [];
  why.push({ far: 'Starts with the shot farthest from the shop and works back toward it, so the drive home is short.', drive: 'Always goes to the closest shot next, which keeps driving lowest.', long: 'Gets the longest shots done first while the crew is fresh.', short: 'Does the short shots first to get the most shots done.' }[st.planGoal]);
  why.push('Counts ' + st.setupMin + ' min setup per shot and about ' + st.drillFtPerHr + ' ft per hour of drilling. Change these in Settings.');
  if (!p.usedShop) why.push('No shop location saved yet, so drive times start at the first shot. Add your shop in Settings.');
  if (p.missingGps.length) why.push(p.missingGps.length + ' shot' + (p.missingGps.length > 1 ? 's have' : ' has') + ' no GPS yet, so drive time is a guess (' + st.unknownDriveMin + ' min) for ' + (p.missingGps.length > 1 ? 'those' : 'it') + '.');
  if (p.leftover.length) why.push('Left for tomorrow: ' + p.leftover.map((x) => esc(x.name) + ' (' + fmt(x.feet) + ' ft)').join(', ') + '.');
  h += '<h3>Why this order</h3><ul class="why">' + why.map((w) => '<li>' + w + '</li>').join('') + '</ul></div>';
  return h;
}

function loadCard() {
  if (!lastPlan || !lastPlan.order.length) return '';
  const st = store.get().settings, ll = loadList(lastPlan.order, store.get().gear, st.allowance);
  const job = store.activeJob(), ticket = store.get().tickets[job?.id];
  let h = '<div class="card"><h3>Load the truck</h3><div class="list">';
  for (const r of ll.pipe) {
    h += '<div class="it"><span><b>' + esc(r.size) + ' pipe · need ' + fmt(r.need) + ' ft</b><small>' + (r.short
      ? 'Truck has ' + fmt(r.have) + ' ft. ' + (r.load.length ? 'Load ' + r.load.map((x) => esc(x.name) + ' (' + fmt(x.feet) + ' ft)').join(', ') + '.' : '') + (r.stillShort ? ' Still ' + fmt(r.stillShort) + ' ft short.' : '')
      : 'Truck has ' + fmt(r.have) + ' ft. Enough.') + '</small></span><span class="pill ' + (r.short ? (r.stillShort ? 'bad' : 'warn') : 'good') + '">' + (r.short ? (r.stillShort ? 'Short' : 'Load') : 'OK') + '</span></div>';
  }
  if (ll.tools.length) h += '<div class="it"><span><b>Tools not on the truck</b><small>' + ll.tools.map((t) => esc(t.name)).join(', ') + '</small></span><span class="pill acc">Check</span></div>';
  if (!ticket) h += '<div class="it"><span><b>No 811 locate ticket saved for this job</b><small>Add it under 811 & Safety.</small></span><span class="pill warn">Check</span></div>';
  return h + '</div></div>';
}

function tomorrowCard() {
  if (!lastPlan || !lastPlan.ok || !lastPlan.leftover.length) return '';
  const st = store.get().settings;
  const t = planDay({ shots: lastPlan.leftover, shop: store.shop(), startMin: toMinutes(st.planStart), finishMin: toMinutes(st.planFinish), goal: st.planGoal, settings: st });
  if (!t.ok) return '<div class="card"><h3>Tomorrow</h3><p class="sub">The shots left over do not fit in one day with these hours.</p></div>';
  const rain = rainFor(tomorrowDay(), lastPlan.leftover);
  return '<div class="card"><h3>Tomorrow</h3>' + rainLine(rain, toMinutes(st.planStart), t.end) + '<div class="verdict ' + (t.leftover.length ? 'warn' : 'good') + '">' + t.order.length + ' shot' + (t.order.length > 1 ? 's' : '') + ' (' + fmt(t.feet) + ' ft), done by ' + clock(t.end) + (t.leftover.length ? '. ' + t.leftover.length + ' more after that.' : '. That finishes the job.') + '</div>' +
    '<ul class="plan">' + t.steps.filter((x) => x.kind === 'shot').map((x) => { const r = rain && rainDuring(rain, x.at, x.at + x.min); return '<li><span class="t">' + clock(x.at) + '</span><span class="what"><b>' + esc(x.shot.name) + ' · ' + fmt(x.shot.feet) + ' ft</b>' + (r && r.prob >= 50 ? '<small class="wet">☔ ' + r.prob + '% chance of rain</small>' : '') + '</span><span class="pill acc">' + Math.round(x.min) + ' min</span></li>'; }).join('') + '</ul></div>';
}

// Drill mode: the three things you do in the field, one tap each.
function drillCard() {
  const shots = store.jobShots().filter(isBore);
  const cur = shots.find((x) => x.status === 'drilling');
  if (cur) {
    const rs = cur.readings || [];
    const next = rs.reduce((m, r) => Math.max(m, Number(r.rod) || 0), 0) + 1;
    const last = [...rs].sort((a, b) => (Number(b.rod) || 0) - (Number(a.rod) || 0))[0];
    return '<div class="card drill"><div class="between"><div><h3>Drilling now</h3><h2>' + esc(cur.name) + '</h2><div class="sub">' + fmt(cur.feet) + ' ft · ' + rs.length + ' rod' + (rs.length === 1 ? '' : 's') + ' logged' + (last ? ' · last rod ' + esc(last.rod) + ' at ' + depthText(last.depthIn) : '') + '</div></div></div>' +
      '<button class="btn big-btn" data-d="rod">Next rod · rod ' + next + '</button>' +
      '<div class="row"><button class="btn ghost" data-d="voice">🎙 Voice log</button><button class="btn ghost" data-d="adjust">Longer / shorter</button></div>' +
      '<button class="btn big-btn exit" data-d="exit">Exit pit here · shot done</button>' +
      '<p class="sub">' + esc(A.pipeLine(cur)) + '</p></div>';
  }
  const todo = shots.filter((x) => x.status === 'todo');
  return '<div class="card drill"><h3>At the entry pit?</h3>' +
    (todo.length ? '<button class="btn big-btn" data-d="start">Start a shot</button>' : '') +
    '<button class="btn ' + (todo.length ? 'ghost' : 'big-btn') + '" data-d="new">New shot · entry pit here</button>' +
    '<div class="row"><button class="btn ghost" data-t="start">Start a trench · point A here</button><button class="btn ghost" data-t="plow">Start plowing · point A here</button></div>' +
    '<p class="sub">Starting saves the entry pit where you stand. Then tap Next rod at each rod, and Exit pit at the end.</p></div>';
}

// Trench in progress: point A coordinates, length so far, and one tap for each step.
function trenchCards() {
  const all = store.jobShots();
  const open = all.filter(trenchOpen);
  const late = all.filter(needsLength);
  let h = '';
  for (const t of open) {
    const g = gpsFeet(t), boxes = store.get().markers.filter((m) => m.shotId === t.id).length;
    h += '<div class="card drill"><div class="between"><div><h3>' + (isPlow(t) ? 'Plowing now' : 'Trenching now') + '</h3><h2>' + esc(t.name) + '</h2><div class="sub">Point A: ' + esc(coordText(t.lat, t.lon) || 'no GPS yet') + (g ? ' · about ' + fmt(g) + ' ft so far' : '') + (boxes ? ' · ' + boxes + ' box' + (boxes === 1 ? '' : 'es') : '') + '</div></div></div>' +
      '<div class="row"><button class="btn" data-t="box" data-id="' + esc(t.id) + '">+ Box here</button><button class="btn ghost" data-t="point" data-id="' + esc(t.id) + '">+ Point (bend)</button></div>' +
      '<button class="btn big-btn exit" data-t="end" data-id="' + esc(t.id) + '">End here · point B</button>' +
      '<button class="chip" data-t="map" data-id="' + esc(t.id) + '">See it on the map</button></div>';
  }
  if (late.length) h += '<div class="card"><h3>Needs actual length</h3><div class="list">' + late.map((t) => '<button class="it" data-t="len" data-id="' + esc(t.id) + '"><span><b>' + esc(t.name) + '</b><small>' + esc(lengthText(t)) + '</small></span><span class="pill warn">Type it in</span></button>').join('') + '</div></div>';
  return h;
}

function trenchClick(t, id, ctx) {
  if (t === 'start') A.startTrench(ctx);
  if (t === 'plow') A.startTrench(ctx, 'plow');
  if (t === 'box') A.trenchPoint(ctx, id, 'box');
  if (t === 'point') A.trenchPoint(ctx, id, 'point');
  if (t === 'end') A.endTrench(ctx, id);
  if (t === 'len') A.trenchLength(ctx, id);
  if (t === 'map') ctx.go('map', { select: { type: 'shot', id }, fit: true });
}

async function drillClick(d, ctx) {
  const cur = store.jobShots().filter(isBore).find((x) => x.status === 'drilling');
  if (d === 'rod' && cur) A.addReading(ctx, cur.id);
  if (d === 'voice' && cur) openVoice(ctx, cur.id);
  if (d === 'adjust' && cur) A.adjustShot(ctx, cur.id);
  if (d === 'exit' && cur) A.finishShot(ctx, cur.id);
  if (d === 'new') { const id = await A.addShot(null); if (id) await A.startShot(ctx, id); }
  if (d === 'start') {
    const todo = store.jobShots().filter((x) => x.status === 'todo' && isBore(x));
    actionSheet('Which shot are you starting?', todo.map((x) => ({ label: x.name + ' · ' + fmt(x.feet) + ' ft', icon: 'S', run: async () => {
      const here = !validLatLon(x.lat, x.lon) || await confirmSheet('Are you at the entry pit?', 'Save the entry pit for ' + x.name + ' where you are standing now?', 'Yes, save it here');
      A.startShot(ctx, x.id, { moveEntry: here });
    } })));
  }
}

function progressCard() {
  const shots = store.jobShots();
  const total = shots.reduce((a, s) => a + (Number(s.feet) || 0), 0), done = shots.filter((s) => s.status === 'done').reduce((a, s) => a + (Number(s.feet) || 0), 0);
  if (!shots.length) return '';
  return '<div class="card"><div class="between"><h3>Job progress</h3><span class="sub">' + fmt(done) + ' of ' + fmt(total) + ' ft</span></div><div class="bar"><i style="width:' + (total ? Math.round(done / total * 100) : 0) + '%"></i></div></div>';
}

// iPhone / browser only (the Android app backs up to Drive by itself): a reminder when the
// last saved backup file is 3 or more days old, once there is something worth saving.
function backupNudge() {
  if (hasDrive()) return '';
  const s = store.get();
  if (!s.shots.length && !s.timeEntries.length) return '';
  const d = daysSinceBackup();
  if (d != null && d < 3) return '';
  return '<div class="card"><div class="verdict warn">' + (d == null ? 'Nothing is backed up yet.' : 'Last backup was ' + d + ' days ago.') + ' If this phone breaks, it is gone.</div><button class="btn" data-go="settings">Save a backup</button></div>';
}

export default {
  id: 'home', title: 'Home', blurb: 'Clock, plan my day', icon: ICON,
  fabTitle: 'What do you want to add?',
  render(el, ctx) {
    allReceipts().then((r) => { const changed = r.length !== receiptsCache.length; receiptsCache = r; if (changed && store.get().settings.hitchStart && el.isConnected && document.querySelector('.card.hitch')) ctx.render(); }).catch(() => {});
    rerender = () => { if (el.isConnected && document.getElementById('planStart')) ctx.render(); };
    el.innerHTML = backupNudge() + hitchCard() + clockCard() + trenchCards() + drillCard() + planCard() + loadCard() + tomorrowCard() + progressCard();
    el.onclick = (e) => {
      if (e.target.closest('[data-a="clock"]')) { A.clockInOut(ctx); return; }
      const hb = e.target.closest('[data-h]');
      if (hb) { if (hb.dataset.h === 'report') A.hitchReportFlow(ctx); else A.setupRotation(ctx); return; }
      const tb = e.target.closest('[data-t]');
      if (tb) { trenchClick(tb.dataset.t, tb.dataset.id, ctx); return; }
      const d = e.target.closest('[data-d]');
      if (d) drillClick(d.dataset.d, ctx);
    };
    el.onchange = (e) => {
      const map = { planStart: 'planStart', planFinish: 'planFinish', planGoal: 'planGoal' };
      if (map[e.target.id] && e.target.value) { store.update((s) => { s.settings[map[e.target.id]] = e.target.value; }); ctx.render(); }
    };
  },
  fab: (ctx) => [
    { label: 'Bore shot', icon: 'S', hot: true, run: () => A.addShot(ctx) },
    { label: 'Trench · start here', icon: KINDS.trench.letter, hot: true, run: () => A.startTrench(ctx) },
    { label: 'Plow · start here', icon: KINDS.plow.letter, hot: true, run: () => A.startTrench(ctx, 'plow') },
    { label: 'Box or handhole job', icon: KINDS.box.letter, run: () => A.addWork(ctx) },
    { label: 'Photo', icon: 'P', hot: true, run: () => A.addPhoto(ctx) },
    { label: A.clockedIn().length ? 'Clock out' : 'Clock in', icon: '⏱', run: () => A.clockInOut(ctx) },
    { label: 'Receipt', icon: '$', run: () => A.addReceipt(ctx) },
    { label: 'Coupling here', icon: 'C', run: () => A.dropMarker(ctx, 'coupling') },
    { label: 'Note', icon: 'N', run: () => A.addNote(ctx) },
  ],
};
