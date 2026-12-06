// Redlines: every marked-up plan and as-built sheet on this phone, and the fast ways to start one.

import * as store from '../store.js';
import * as sync from '../sync.js';
import { listSheets, createSheet, deleteSheet, putSheet, getImage } from '../redline/sheets.js';
import { openEditor } from '../redline/editor.js';
import { renderAsBuilt } from '../redline/asbuilt.js';
import { openPdf } from '../redline/pdfimport.js';
import { pickFile, imageFile } from '../redline/files.js';
import { form, toast, actionSheet, confirmSheet } from '../shared/ui.js';
import { esc, dayOf } from '../shared/util.js';
import { label, dot } from '../common.js';

const ICON = '<path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M14 6l3 3"/><path d="M3 4h7" stroke-dasharray="2 2"/>';

const footerFor = (code) => 'REDLINE · {title}' + (code ? ' · ' + label(code) : '') + (store.get().settings.myName ? ' · by ' + store.get().settings.myName : '') + ' · ' + new Date().toLocaleDateString();

/** Stamps that fit this crew's job: each shot with its length and pipe. */
export function stampsFor(code, jobId) {
  if (!code) return [];
  const d = sync.data(code);
  const shots = (d.shots || []).filter((s) => !jobId || s.jobId === jobId);
  const pipes = [...new Set(shots.map((s) => s.pipeSize).filter(Boolean))].map((p) => p + ' HDPE');
  return [...shots.map((s) => (s.name + ' · ' + (Number(s.feet) || 0) + "'" + (s.pipeSize ? ' · ' + s.pipeSize : '')).toUpperCase()), ...pipes];
}

async function edit(ctx, sheet) {
  await openEditor(sheet, { stamps: stampsFor(sheet.crewCode, sheet.jobId), footer: footerFor(sheet.crewCode), onClose: () => { if (ctx.current?.() === 'redlines') ctx.render(); } });
}

/** One tap: an as-built sheet drawn from a crew's GPS and rod depths, opened for markup. */
export async function newAsBuilt(ctx, { code, jobId, shotIds = null }) {
  const d = sync.data(code), job = (d.jobs || []).find((j) => j.id === jobId);
  const shots = (d.shots || []).filter((s) => s.jobId === jobId && (!shotIds || shotIds.includes(s.id))).sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true }));
  if (!shots.length) { toast('No shots on that job yet.'); return; }
  toast('Drawing the as-built sheet…', 8000);
  const st = store.get().settings;
  try {
    const canvas = await renderAsBuilt({
      shots, markers: (d.markers || []).filter((m) => m.jobId === jobId), jobName: job?.name || '', jobAddress: job?.address || '',
      crewLabel: label(code), drawnBy: st.myName, rodLengthFt: Number(st.rodLengthFt) || 10, background: st.sheetBackground || 'street',
    });
    const title = (job?.name || 'Job') + ' · ' + (shots.length === 1 ? shots[0].name : 'as-built');
    const sheet = await createSheet(canvas.toDataURL('image/jpeg', 0.9), canvas.width, canvas.height, { title, source: 'asbuilt', crewCode: code, jobId, shotIds: shots.map((s) => s.id) });
    toast('Ready. Mark it up, then tap Send.');
    await edit(ctx, sheet);
  } catch (e) { toast('Could not draw the sheet: ' + (e.message || e)); }
}

/** Which crew and job a plan belongs to (optional), so its stamps and footer fill in. */
async function pickCrewJob() {
  const list = store.get().crews;
  if (!list.length) return {};
  const options = [['', 'No crew'], ...list.flatMap((c) => (sync.data(c.code).jobs || []).filter((j) => !j.archived).map((j) => [c.code + '|' + j.id, c.label + ' · ' + j.name]))];
  if (options.length === 1) return {};
  const v = await form('Which job is this plan for?', [{ id: 'cj', label: 'Crew and job', type: 'select', value: options[1]?.[0] || '', options }], { submit: 'Next', intro: 'Optional. It puts that job\'s shots in the stamp list and on the sheet\'s footer.' });
  if (!v) return null;
  const [crewCode = '', jobId = ''] = v.cj.split('|');
  return { crewCode, jobId };
}

async function fromPhoto(ctx, camera) {
  const file = await new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = 'image/*';
    if (camera) input.setAttribute('capture', 'environment');
    input.onchange = () => resolve(input.files?.[0] || null);
    input.click();
  });
  if (!file) return;
  const where = await pickCrewJob(); if (where === null) return;
  try {
    const img = await imageFile(file);
    const sheet = await createSheet(img.dataUrl, img.w, img.h, { title: (file.name || 'Plan photo').replace(/\.[a-z]+$/i, ''), source: 'photo', ...where });
    await edit(ctx, sheet);
  } catch (e) { toast(e.message); }
}

async function fromPdf(ctx) {
  const file = await pickFile('application/pdf,.pdf');
  if (!file) return;
  toast('Opening the PDF…', 8000);
  let pdf;
  try { pdf = await openPdf(new Uint8Array(await file.arrayBuffer())); }
  catch (e) { toast('That PDF could not be opened' + (/password/i.test(e?.message || '') ? ' (it has a password).' : '.')); return; }
  let n = 1;
  if (pdf.pages > 1) { n = await pickPage(pdf); if (!n) { pdf.close(); return; } }
  const where = await pickCrewJob(); if (where === null) { pdf.close(); return; }
  toast('Getting page ' + n + ' ready…', 8000);
  try {
    const pg = await pdf.page(n);
    const sheet = await createSheet(pg.dataUrl, pg.w, pg.h, { title: file.name.replace(/\.pdf$/i, '') + (pdf.pages > 1 ? ' p' + n : ''), source: 'pdf', page: n, ...where });
    pdf.close();
    await edit(ctx, sheet);
  } catch (e) { pdf.close(); toast('Could not read that page.'); }
}

function pickPage(pdf) {
  return new Promise((resolve) => {
    const sheet = document.getElementById('sheet');
    sheet.innerHTML = '<div class="sheet-in" role="dialog" aria-modal="true"><h3>Pick the page to redline</h3><p class="sub">' + pdf.pages + ' pages</p><div class="pages">' +
      Array.from({ length: pdf.pages }, (_, i) => '<button data-page="' + (i + 1) + '"><img alt=""><span>' + (i + 1) + '</span></button>').join('') + '</div><button class="btn ghost" data-close>Cancel</button></div>';
    sheet.hidden = false;
    const done = (v) => { sheet.hidden = true; sheet.innerHTML = ''; resolve(v); };
    sheet.onclick = (e) => { const b = e.target.closest('[data-page]'); if (b) done(Number(b.dataset.page)); else if (e.target === sheet || e.target.closest('[data-close]')) done(0); };
    (async () => { for (let i = 1; i <= Math.min(pdf.pages, 60); i++) { if (sheet.hidden) return; const img = sheet.querySelector('[data-page="' + i + '"] img'); if (!img) return; try { img.src = await pdf.thumb(i); } catch (_) { /* leave blank */ } } })();
  });
}

async function fromCrew(ctx) {
  const list = store.get().crews;
  if (!list.length) { toast('Add a crew first (Crews screen).'); return; }
  const options = list.flatMap((c) => (sync.data(c.code).jobs || []).filter((j) => !j.archived).map((j) => [c.code + '|' + j.id, c.label + ' · ' + j.name]));
  if (!options.length) { toast('Your crews have no jobs yet.'); return; }
  const v = await form('As-built from a crew\'s bores', [{ id: 'cj', label: 'Crew and job', type: 'select', value: options[0][0], options }], { submit: 'Next' });
  if (!v) return;
  const [code, jobId] = v.cj.split('|');
  const shots = (sync.data(code).shots || []).filter((s) => s.jobId === jobId).sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true }));
  actionSheet('Which bore?', [
    { label: 'Whole job', icon: '▦', hot: true, run: () => newAsBuilt(ctx, { code, jobId }) },
    ...shots.map((s) => ({ label: s.name + (s.status === 'done' ? ' ✓' : ''), icon: '✎', run: () => newAsBuilt(ctx, { code, jobId, shotIds: [s.id] }) })),
  ]);
}

async function blank(ctx) {
  const c = document.createElement('canvas'); c.width = 2200; c.height = 1700;
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.strokeStyle = '#e6e6e6'; x.lineWidth = 1;
  for (let i = 50; i < c.width; i += 50) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, c.height); x.stroke(); }
  for (let i = 50; i < c.height; i += 50) { x.beginPath(); x.moveTo(0, i); x.lineTo(c.width, i); x.stroke(); }
  const where = await pickCrewJob(); if (where === null) return;
  const sheet = await createSheet(c.toDataURL('image/jpeg', 0.9), c.width, c.height, { title: 'Sketch ' + dayOf(new Date()), source: 'blank', ...where });
  await edit(ctx, sheet);
}

export function startMenu(ctx) {
  actionSheet('Start a redline', [
    { label: 'As-built from GPS', icon: '⌖', hot: true, run: () => fromCrew(ctx) },
    { label: 'Plan PDF', icon: 'P', hot: true, run: () => fromPdf(ctx) },
    { label: 'Photo of plan', icon: '📷', run: () => fromPhoto(ctx, true) },
    { label: 'Picture from phone', icon: '▣', run: () => fromPhoto(ctx, false) },
    { label: 'Blank sketch', icon: '▢', run: () => blank(ctx) },
  ]);
}

export default {
  id: 'redlines', title: 'Redlines', blurb: 'Mark up plans fast', icon: ICON,
  fabTitle: 'Start a redline',
  async render(el, ctx) {
    if (ctx.start) { ctx.start = false; startMenu(ctx); }
    el.innerHTML = '<div class="card"><div class="between"><h2>Redlines</h2><button class="btn small" data-new>+ New</button></div><p class="sub">Open a plan PDF or a photo of the plan, or let the app draw an as-built from a crew\'s GPS and rod depths. Mark it up and send it as a PDF.</p></div><div id="sheetList" class="sheetgrid"></div>';
    const sheets = await listSheets();
    const box = el.querySelector('#sheetList');
    if (!box) return;
    box.innerHTML = sheets.length ? sheets.map((s) => '<button class="sheetcard" data-sheet="' + esc(s.id) + '">' + (s.thumb ? '<img src="' + s.thumb + '" alt="">' : '<div class="noimg"></div>') + '<b>' + esc(s.title || 'Redline') + '</b><small>' + (s.crewCode ? dot(s.crewCode) + esc(label(s.crewCode)) + ' · ' : '') + (s.marks?.length || 0) + ' marks · ' + esc(new Date(s.updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })) + '</small></button>').join('') : '<p class="sub center">No redlines yet. Tap + New.</p>';
    el.onclick = async (e) => {
      if (e.target.closest('[data-new]')) { startMenu(ctx); return; }
      const b = e.target.closest('[data-sheet]');
      if (!b) return;
      const s = sheets.find((x) => x.id === b.dataset.sheet);
      actionSheet(s.title || 'Redline', [
        { label: 'Open', icon: '✎', hot: true, run: () => edit(ctx, s) },
        { label: 'Rename', icon: 'Aa', run: async () => { const v = await form('Sheet name', [{ id: 't', label: 'Name', value: s.title || '', required: true }]); if (v) { s.title = v.t; await putSheet(s); ctx.render(); } } },
        { label: 'Copy', icon: '⧉', run: async () => { const img = await getImage(s.id); const { id, createdAt, updatedAt, thumb, ...meta } = s; await createSheet(img, s.w, s.h, { ...meta, title: (s.title || 'Redline') + ' copy' }); ctx.render(); } },
        { label: 'Delete', icon: '✕', run: async () => { if (await confirmSheet('Delete ' + (s.title || 'this sheet') + '?', 'The sheet and its marks are removed from this phone.', 'Delete', true)) { await deleteSheet(s.id); ctx.render(); } } },
      ]);
    };
  },
  fab: (ctx) => [
    { label: 'As-built from GPS', icon: '⌖', hot: true, run: () => fromCrew(ctx) },
    { label: 'Plan PDF', icon: 'P', hot: true, run: () => fromPdf(ctx) },
    { label: 'Photo of plan', icon: '📷', run: () => fromPhoto(ctx, true) },
    { label: 'Picture from phone', icon: '▣', run: () => fromPhoto(ctx, false) },
    { label: 'Blank sketch', icon: '▢', run: () => blank(ctx) },
  ],
};
