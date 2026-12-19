import * as store from '../store.js';
import { pipeFor } from '../hours.js';
import * as A from '../actions.js';
import { form, toast, confirmSheet } from '../ui.js';
import { esc, fmt, uid, nowIso, validLatLon } from '../util.js';
import { isBore, isLinear, kindName, statusName, lengthText, needsLength, feetOf, KINDS, kindOf } from '../worktypes.js';

const ICON = '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 9h8M8 13h8M8 17h5"/>';
const STATUS = { todo: ['To do', 'acc'], drilling: ['Drilling', 'warn'], done: ['Done', 'good'] };
let showArchived = false;

/** "3 shots, 1 trench, 2 boxes" */
function countText(list) {
  const n = {};
  for (const x of list) n[kindOf(x)] = (n[kindOf(x)] || 0) + 1;
  const word = { bore: ['shot', 'shots'], trench: ['trench', 'trenches'], plow: ['plow', 'plows'], box: ['box', 'boxes'], handhole: ['handhole', 'handholes'] };
  const parts = Object.keys(word).filter((k) => n[k]).map((k) => n[k] + ' ' + word[k][n[k] === 1 ? 0 : 1]);
  return parts.length ? parts.join(', ') : '0 shots';
}

async function editJob(ctx, job) {
  const v = await form(job ? 'Edit job' : 'New job', [
    { id: 'name', label: 'Job name', value: job?.name || '', required: true },
    { id: 'address', label: 'Address or area', value: job?.address || '' },
    { id: 'notes', label: 'Notes', type: 'textarea', value: job?.notes || '' },
  ]);
  if (!v) return;
  store.update((s) => {
    if (job) Object.assign(s.jobs.find((j) => j.id === job.id), v);
    else { const id = uid(); s.jobs.push({ id, ...v, archived: false, createdAt: nowIso() }); s.activeJobId = id; }
  });
  toast(job ? 'Job saved.' : v.name + ' is now your active job.');
  ctx.render();
}

export default {
  id: 'jobs', title: 'Jobs', blurb: 'Jobs and shots', icon: ICON,
  fabTitle: 'Add',
  render(el, ctx) {
    const s = store.get(), job = store.activeJob();
    const shots = store.jobShots();
    const ft = (list) => list.reduce((a, x) => a + (Number(x.feet) || 0), 0);
    const others = s.jobs.filter((j) => j.id !== job?.id && (showArchived || !j.archived));
    let h = '<div class="card"><div class="between"><div><h3>Active job</h3><h2>' + esc(job?.name || 'No job') + '</h2><div class="sub">' + esc(job?.address || 'No address') + ' · ' + countText(shots) + ' · ' + fmt(ft(shots.filter((x) => x.status === 'done'))) + ' of ' + fmt(ft(shots)) + ' ft done</div></div><button class="btn ghost small" data-a="editjob">Edit</button></div>' + (job ? '<button class="btn ghost" data-a="pdf">End-of-job report (PDF)</button>' : '') + '</div>';
    const row = (x) => {
      const sub = isBore(x) || feetOf(x) && isLinear(x) ? pipeFor(x, s.settings.allowance) + ' ft pipe' + (x.pipeSize ? ' ' + x.pipeSize : '') : (isBore(x) ? '' : kindName(x));
      const pill = needsLength(x) ? ['Needs length', 'warn'] : [statusName(x), STATUS[x.status][1]];
      const len = lengthText(x);
      return '<button class="it" data-shot="' + esc(x.id) + '"><span><b>' + esc(x.name) + (len ? ' · ' + esc(len) : '') + '</b><small>' + esc([sub, validLatLon(x.lat, x.lon) ? '' : 'No GPS yet', x.notes].filter(Boolean).join(' · ')) + '</small></span><span class="pill ' + pill[1] + '">' + pill[0] + '</span></button>';
    };
    h += '<div class="card"><div class="between"><h3>Shots, trenches, boxes</h3><button class="btn small" data-a="addshot">+ Add</button></div>' +
      (shots.length ? '<div class="list">' + shots.map(row).join('') + '</div>' : '<p class="sub">Nothing yet. Tap + Add when you are standing at the start: a bore shot, a trench, a box or a handhole.</p>') + '</div>';
    h += '<div class="card"><div class="between"><h3>Other jobs</h3><button class="btn ghost small" data-a="newjob">+ New job</button></div>' +
      (others.length ? '<div class="list">' + others.map((j) => { const js = store.jobShots(j.id); return '<div class="it"><span><b>' + esc(j.name) + (j.archived ? ' (archived)' : '') + '</b><small>' + countText(js) + ' · ' + fmt(ft(js)) + ' ft</small></span><span class="row tight"><button class="btn ghost small" data-switch="' + esc(j.id) + '">Switch to</button></span></div>'; }).join('') + '</div>' : '<p class="sub">No other jobs.</p>') +
      '<div class="row"><button class="chip" data-a="archived" aria-pressed="' + showArchived + '">Show archived</button>' + (job ? '<button class="chip" data-a="archive">' + (job.archived ? 'Unarchive this job' : 'Archive this job') + '</button>' : '') + '</div></div>';
    el.innerHTML = h;
    el.onclick = async (e) => {
      const sh = e.target.closest('[data-shot]');
      if (sh) { ctx.go('map', { select: { type: 'shot', id: sh.dataset.shot }, fit: true }); return; }
      const sw = e.target.closest('[data-switch]');
      if (sw) { store.update((st) => { st.activeJobId = sw.dataset.switch; const j = st.jobs.find((x) => x.id === sw.dataset.switch); if (j) j.archived = false; }); toast('Switched job.'); ctx.render(); return; }
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === 'editjob') editJob(ctx, job);
      if (a === 'newjob') editJob(ctx, null);
      if (a === 'addshot') A.addWork(ctx);
      if (a === 'pdf') A.jobPdf(job.id);
      if (a === 'archived') { showArchived = !showArchived; ctx.render(); }
      if (a === 'archive' && job) {
        if (job.archived || await confirmSheet('Archive ' + job.name + '?', 'It stays saved, with its shots, photos and calendar history. It just moves out of the way.', 'Archive')) {
          store.update((st) => { st.jobs.find((x) => x.id === job.id).archived = !job.archived; });
          ctx.render();
        }
      }
    };
  },
  fab: (ctx) => [
    { label: 'Bore shot', icon: 'S', hot: true, run: () => A.addShot(ctx) },
    { label: 'Trench · start here', icon: KINDS.trench.letter, hot: true, run: () => A.startTrench(ctx) },
    { label: 'Plow · start here', icon: KINDS.plow.letter, hot: true, run: () => A.startTrench(ctx, 'plow') },
    { label: 'Box job here', icon: KINDS.box.letter, run: () => A.addSpotJob(ctx, 'box') },
    { label: 'Handhole job here', icon: KINDS.handhole.letter, run: () => A.addSpotJob(ctx, 'handhole') },
    { label: 'New job', icon: '+', run: () => editJob(ctx, null) },
    { label: 'Photo', icon: 'P', run: () => A.addPhoto(ctx) },
  ],
};
