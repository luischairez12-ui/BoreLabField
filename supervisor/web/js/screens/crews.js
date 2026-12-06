// Crews board (home): every crew you follow, at a glance. Tap a crew for its full page.

import * as store from '../store.js';
import * as sync from '../sync.js';
import { crewBoard, jobProgress, peopleHours, weekStart, rigs, activeJobs, addDays } from '../summary.js';
import { dot, rotationText, syncPill, hrs, since, editRotation } from '../common.js';
import { form, toast, actionSheet } from '../shared/ui.js';
import { esc, fmt, today, dayOf, depthText } from '../shared/util.js';
import { hitchInfo } from '../shared/hitch.js';
import { sampleCrews } from '../sample.js';
import { showCode } from '../shared/crewmerge.js';
import { newAsBuilt } from './redlines.js';

const ICON = '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6M15 20c0-2.6 1-4.5 3-5 2 .4 3 2.4 3 5"/>';

export async function addCrew(ctx) {
  const st = store.get().settings;
  const v = await form('Add a crew', [
    { id: 'code', label: 'Crew code', required: true, placeholder: 'XXXX-XXXX-XXXX', hint: 'In the Field app: Settings > Crew sync > Send code.' },
    { id: 'label', label: 'What you call this crew', placeholder: 'e.g. Mike\'s crew' },
    ...(st.myName ? [] : [{ id: 'me', label: 'Your name', required: true, hint: 'The crew sees "<your name> (Supervisor)" in their crew list.' }]),
  ], { submit: 'Add crew', intro: 'Needs signal this one time. The Supervisor only reads the crew\'s records, it never changes them and never sees where anyone is.' });
  if (!v) return;
  if (v.me) store.update((s) => { s.settings.myName = v.me; });
  try { const name = await sync.addCrew(v.code, v.label); toast(name + ' added. Their records are coming in.'); ctx.render(); }
  catch (e) { toast(e.message, 6000); }
}

function card(c, now) {
  const d = sync.data(c.code), b = crewBoard(d, { today: today(), rotation: store.rotationOf(c), now, otAfter: store.get().settings.otAfter });
  const rot = rotationText(c);
  const p = b.jobProgress;
  let h = '<button class="card crewcard" data-crew="' + esc(c.code) + '" style="--c:' + esc(c.color) + '">';
  h += '<div class="between"><h2>' + dot(c.code) + esc(c.label) + '</h2>' + syncPill(c.code) + '</div>';
  h += '<div class="stats3"><div><b>' + fmt(b.today.feet) + '</b><small>ft today</small></div><div><b>' + fmt(b.week.feet) + '</b><small>ft this week</small></div><div><b>' + (b.hitch ? fmt(b.hitch.feet) : '–') + '</b><small>' + (b.hitchInfo?.onHitch === false ? 'ft last hitch' : 'ft this hitch') + '</small></div></div>';
  if (b.job) h += '<div><div class="between"><span class="sub"><b class="ink">' + esc(b.job.name) + '</b></span><span class="sub num">' + fmt(p.feetDone) + ' / ' + fmt(p.feetTotal) + ' ft · ' + p.done + '/' + p.shots + ' shots</span></div><div class="bar"><i style="width:' + p.pct + '%;background:' + esc(c.color) + '"></i></div></div>';
  const lines = [];
  for (const s of b.drilling) lines.push(['⛏', 'Drilling ' + s.name + (s.rods ? ' · rod ' + s.rods : '') + ' · ' + fmt(s.feet) + ' ft planned']);
  if (b.onClock.length) lines.push(['⏱', b.onClock.map((x) => x.name).join(', ') + ' on the clock ' + since(b.onClock[0].since)]);
  const rigLine = [...b.rigs.trucks, ...b.rigs.machines].map((g) => esc(g.name) + (g.status.level !== 'good' ? ' <span class="pill ' + g.status.level + '">' + esc(g.status.text) + '</span>' : '') + (g.breakdowns.length ? ' <span class="pill bad">Breakdown</span>' : '')).join(' · ');
  if (rigLine) lines.push(['🚚', rigLine, true]);
  lines.push(['📅', rot || 'Rotation not set: tap to set it']);
  h += '<div class="facts">' + lines.map(([ic, t, html]) => '<div><span>' + ic + '</span><span>' + (html ? t : esc(t)) + '</span></div>').join('') + '</div>';
  return h + '</button>';
}

function totals(list, now) {
  let td = 0, wk = 0, clock = 0;
  for (const c of list) { const b = crewBoard(sync.data(c.code), { today: today(), now }); td += b.today.feet; wk += b.week.feet; clock += b.onClock.length; }
  return '<div class="card"><div class="stats3"><div><b>' + fmt(td) + '</b><small>ft today, all crews</small></div><div><b>' + fmt(wk) + '</b><small>ft this week</small></div><div><b>' + clock + '</b><small>on the clock</small></div></div></div>';
}

function board(el, ctx) {
  const list = store.get().crews, now = new Date();
  if (!list.length) {
    el.innerHTML = '<div class="card"><h2>Welcome</h2><p>Add each crew with the crew code from their Field app (Settings > Crew sync > Send code). You will see their footage, hours, rigs and rotation here, and make redlines from their bores.</p>' +
      '<button class="btn" data-add>Add a crew</button><button class="btn ghost" data-sample>Try it with two sample crews</button></div>';
  } else {
    el.innerHTML = (list.length > 1 ? totals(list, now) : '') + list.map((c) => card(c, now)).join('') + '<button class="btn ghost" data-add>+ Add another crew</button>';
  }
  el.onclick = (e) => {
    if (e.target.closest('[data-add]')) { addCrew(ctx); return; }
    if (e.target.closest('[data-sample]')) { sync.loadSamples(sampleCrews()); toast('Two sample crews added. Remove them in Settings.'); ctx.render(); return; }
    const c = e.target.closest('[data-crew]');
    if (c) ctx.go('crews', { crew: c.dataset.crew });
  };
}

// ---------- one crew ----------
let openJob = '';
function crewPage(el, ctx, code) {
  const c = store.crewByCode(code);
  if (!c) { ctx.go('crews'); return; }
  const d = sync.data(code), t = today(), now = new Date(), st = store.get().settings;
  const rot = store.rotationOf(c), hi = rot ? hitchInfo(t, rot) : null;
  const wk = weekStart(t);
  let h = '<div class="between"><button class="btn ghost small" data-back>‹ All crews</button>' + syncPill(code) + '</div>';
  h += '<h2>' + dot(code) + esc(c.label) + '</h2>';
  // rotation
  h += '<div class="card"><div class="between"><h3>Rotation</h3><button class="btn ghost small" data-rot>' + (rot ? 'Change' : 'Set it') + '</button></div>';
  if (hi) {
    const pct = hi.onHitch ? Math.round((hi.dayNum / hi.on) * 100) : 0;
    h += '<p><b>' + esc(rotationText(c)) + '</b></p><p class="sub">' + (hi.onHitch ? 'This hitch ' + fmtD(hi.hitchStart) + ' to ' + fmtD(hi.hitchEnd) + '. Next hitch starts ' + fmtD(hi.nextStart) + '.' : 'Last hitch ended ' + fmtD(hi.hitchEnd) + '. Next starts ' + fmtD(hi.nextStart) + '.') + ' ' + rot.on + ' on, ' + rot.off + ' off.</p>' + (hi.onHitch ? '<div class="bar"><i style="width:' + pct + '%"></i></div>' : '');
  } else h += '<p class="sub">Set the first day of their hitch and the days on and off, and the calendar shades their days and totals each hitch.</p>';
  h += '</div>';
  // jobs
  const jobs = activeJobs(d);
  h += '<div class="card"><h3>Jobs</h3>' + (jobs.length ? '<div class="list">' + jobs.map((j) => {
    const p = jobProgress(d, j.id);
    let x = '<button class="it" data-job="' + esc(j.id) + '"><span><b>' + esc(j.name) + '</b><small>' + p.done + ' of ' + p.shots + ' shots · ' + fmt(p.feetDone) + ' of ' + fmt(p.feetTotal) + ' ft' + (p.drilling ? ' · ' + p.drilling + ' drilling' : '') + '</small><span class="bar thin"><i style="width:' + p.pct + '%;background:' + esc(c.color) + '"></i></span></span><span class="go">' + (openJob === j.id ? '▴' : '▾') + '</span></button>';
    if (openJob === j.id) {
      const shots = (d.shots || []).filter((s) => s.jobId === j.id).sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true }));
      x += '<div class="shots">' + shots.map((s) => {
        const deep = Math.max(0, ...(s.readings || []).map((r) => Number(r.depthIn) || 0));
        return '<button class="it" data-shot="' + esc(s.id) + '"><span><b>' + esc(s.name) + ' · ' + fmt(s.feet) + ' ft' + (s.pipeSize ? ' · ' + esc(s.pipeSize) : '') + '</b><small>' + (s.status === 'done' ? 'Done ' + fmtD(dayOf(s.completedAt)) : s.status === 'drilling' ? 'Drilling' : 'Not started') + ((s.readings || []).length ? ' · ' + s.readings.length + ' rods logged' : '') + (deep ? ' · deepest ' + depthText(deep) : '') + '</small></span><span class="pill ' + (s.status === 'done' ? 'good' : s.status === 'drilling' ? 'warn' : '') + '">Redline</span></button>';
      }).join('') + '</div><button class="btn small" data-jobsheet="' + esc(j.id) + '">As-built sheet for the whole job</button>';
    }
    return x;
  }).join('') + '</div>' : '<p class="sub">No jobs from this crew yet.</p>') + '</div>';
  // hours
  const week = peopleHours(d, wk, t, { now, otAfter: st.otAfter });
  const hitchHours = hi ? peopleHours(d, hi.hitchStart, hi.onHitch ? t : hi.hitchEnd, { now, otAfter: st.otAfter }) : null;
  h += '<div class="card"><div class="between"><h3>Hours this week</h3><button class="btn ghost small" data-go="hours">All crews</button></div>' + hoursTable(week, hitchHours) + '</div>';
  // rigs
  const r = rigs(d, t);
  h += '<div class="card"><h3>Trucks and machines</h3>' + ([...r.trucks, ...r.machines].length ? '<div class="list">' + [...r.trucks, ...r.machines].map((g) => '<div class="it"><span><b>' + esc(g.name) + '</b><small>' + esc([g.type === 'truck' ? (g.miles ? fmt(g.miles) + ' mi' : '') : (g.hours ? fmt(g.hours) + ' engine hrs' : ''), g.status.text].filter(Boolean).join(' · ')) + '</small>' + g.breakdowns.map((b) => '<small class="bad-text">Breakdown ' + fmtD(dayOf(b.at)) + ': ' + esc(b.text) + '</small>').join('') + '</span><span class="pill ' + g.status.level + '">' + (g.status.level === 'good' ? 'OK' : 'Check') + '</span></div>').join('') + '</div>' : '<p class="sub">The crew has not added trucks or machines in their Gear screen yet.</p>') + '</div>';
  // notes
  const notes = (d.notes || []).filter((n) => n.day >= addDays(t, -6)).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  if (notes.length) h += '<div class="card"><h3>Notes this week</h3>' + notes.map((n) => '<div class="dayrow"><span class="ic">N</span><span><b>' + esc(n.text) + '</b><small>' + fmtD(n.day) + '</small></span></div>').join('') + '</div>';
  // roster
  if ((d.crew || []).length) h += '<div class="card"><h3>Crew</h3><div class="chips">' + d.crew.map((p) => '<span class="chip">' + esc(p.name) + (p.title ? ' · ' + esc(p.title) : '') + '</span>').join('') + '</div></div>';
  h += '<p class="sub center">Crew code ' + esc(showCode(code)) + '</p>';
  el.innerHTML = h;
  el.onclick = async (e) => {
    if (e.target.closest('[data-back]')) { ctx.go('crews'); return; }
    if (e.target.closest('[data-rot]')) { if (await editRotation(code, form, toast)) ctx.render({ crew: code }); return; }
    const j = e.target.closest('[data-job]'); if (j) { openJob = openJob === j.dataset.job ? '' : j.dataset.job; ctx.render({ crew: code }); return; }
    const js = e.target.closest('[data-jobsheet]'); if (js) { newAsBuilt(ctx, { code, jobId: js.dataset.jobsheet }); return; }
    const s = e.target.closest('[data-shot]');
    if (s) {
      const shot = d.shots.find((x) => x.id === s.dataset.shot);
      actionSheet(shot.name, [
        { label: 'As-built redline', icon: '✎', hot: true, run: () => newAsBuilt(ctx, { code, jobId: shot.jobId, shotIds: [shot.id] }) },
        { label: 'See on map', icon: '⌖', run: () => ctx.go('map', { crew: code, shot: shot.id }) },
      ]);
    }
  };
}

export function hoursTable(week, hitch) {
  if (!week.length && !hitch?.length) return '<p class="sub">No hours saved this week.</p>';
  const hitchOf = (n) => hitch?.find((x) => x.name.toLowerCase() === n.toLowerCase());
  return '<table class="tbl"><thead><tr><th>Name</th><th>Week</th><th>OT</th>' + (hitch ? '<th>Hitch</th>' : '') + '</tr></thead><tbody>' + week.map((p) =>
    '<tr><td><b>' + esc(p.name) + '</b>' + (p.open ? ' <span class="pill good">On</span>' : '') + (p.long.length ? '<small class="bad-text">' + p.long.map((l) => fmtD(l.day) + ': ' + l.hours + ' h in one clock-in' + (l.open ? ', still open' : '') + '. Forgot to clock out?').join('<br>') + '</small>' : '') + '</td><td class="num">' + hrs(p.hours) + '<small>' + p.days + ' day' + (p.days === 1 ? '' : 's') + '</small></td><td class="num">' + (p.ot ? hrs(p.ot) : '–') + '</td>' + (hitch ? '<td class="num">' + (hitchOf(p.name) ? hrs(hitchOf(p.name).hours) : '–') + '</td>' : '') + '</tr>').join('') + '</tbody></table>';
}

export const fmtD = (s) => (s ? new Date(s + 'T12:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) : '');

export default {
  id: 'crews', title: 'Crews', blurb: 'Progress, rigs, rotation', icon: ICON,
  fabTitle: 'What do you want to do?',
  render(el, ctx) { if (ctx.crew) crewPage(el, ctx, ctx.crew); else board(el, ctx); },
  fab: (ctx) => [
    { label: 'Redline a plan', icon: '✎', hot: true, run: () => ctx.go('redlines', { start: true }) },
    { label: 'Add a crew', icon: '+', run: () => addCrew(ctx) },
    { label: 'Map', icon: '⌖', run: () => ctx.go('map') },
  ],
};
