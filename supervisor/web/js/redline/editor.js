// The redline editor: full screen, one finger draws, two fingers move and zoom.
// Tools sit along the bottom where a thumb reaches them. Every change saves by itself.

import { STAMPS, COLORS, WIDTHS, baseWidth, baseText, hit, moved, simplify, snapAngle, fitView, toSheet, pinchView, history } from './model.js';
import { drawAll, drawMark } from './draw.js';
import { getImage, putSheet, thumbOf } from './sheets.js';
import { imagesToPdf } from './pdf.js';
import { deliver, dataUrlBytes, safeName } from './files.js';
import { form, toast, actionSheet, confirmSheet } from '../shared/ui.js';
import { esc, dayOf } from '../shared/util.js';

const TOOLS = [
  ['pen', 'Pen', '<path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M14 6l3 3"/>'],
  ['line', 'Line', '<path d="M5 19 19 5"/>'],
  ['arrow', 'Arrow', '<path d="M5 19 19 5M10 5h9v9"/>'],
  ['stamp', 'Stamp', '<rect x="3" y="8" width="18" height="9" rx="2"/><path d="M7 12.5h10"/>'],
  ['text', 'Text', '<path d="M5 6h14M12 6v13"/>'],
  ['cloud', 'Cloud', '<path d="M7 18a3 3 0 0 1-1-6 4 4 0 0 1 7-3 3.5 3.5 0 0 1 6 2.5A3 3 0 0 1 18 18z"/>'],
  ['hi', 'Marker', '<path d="M4 20h7M9 16l-2 4M14 4l6 6-7 7-6-6z"/>'],
  ['box', 'Box', '<rect x="4" y="6" width="16" height="12"/>'],
  ['move', 'Move', '<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>'],
  ['erase', 'Erase', '<path d="M8 20h12M4 15l9-9 6 6-8 8H8z"/>'],
  ['hand', 'Pan', '<path d="M8 13V5a1.5 1.5 0 0 1 3 0v6M11 11V4a1.5 1.5 0 0 1 3 0v7M14 11V5.5a1.5 1.5 0 0 1 3 0V14a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-3l-2.5-4a1.5 1.5 0 0 1 2.5-1.5L8 14"/>'],
];

let open = null; // the editor that is showing, for the Back button

/** True if the editor was open and is now closing (used by Android Back). */
export function closeEditor() { if (!open) return false; open.close(); return true; }

/**
 * Opens a sheet. extra: { stamps: [text], onClose(sheet) } — job stamps such as "Shot 03 · 240' · 2\"".
 */
export async function openEditor(sheet, { stamps = [], onClose = () => {}, footer = '' } = {}) {
  const src = await getImage(sheet.id);
  if (!src) { toast('The plan picture for this sheet is missing.'); return; }
  const base = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  const app = document.getElementById('app');
  const el = document.createElement('div');
  el.className = 'editor';
  el.innerHTML =
    '<div class="ed-top"><button class="ed-b" data-a="close" aria-label="Done">✓ Done</button><button class="ed-title" data-a="rename"></button>' +
    '<button class="ed-b" data-a="undo" aria-label="Undo"><svg viewBox="0 0 24 24"><path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg></button>' +
    '<button class="ed-b" data-a="redo" aria-label="Redo"><svg viewBox="0 0 24 24"><path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/></svg></button>' +
    '<button class="ed-b hot" data-a="share" aria-label="Share or save">Send</button></div>' +
    '<div class="ed-canvas"><canvas></canvas><button class="ed-fit" data-a="fit" aria-label="Fit sheet to screen">Fit</button><div class="ed-hint" hidden></div></div>' +
    '<div class="ed-bottom"><div class="ed-opts"></div><div class="ed-tools">' +
    TOOLS.map(([id, name, svg]) => '<button class="ed-tool" data-tool="' + id + '" aria-pressed="false"><svg viewBox="0 0 24 24">' + svg + '</svg><span>' + name + '</span></button>').join('') + '</div></div>';
  app.appendChild(el);
  const canvas = el.querySelector('canvas'), wrap = el.querySelector('.ed-canvas'), ctx = canvas.getContext('2d');
  const hint = el.querySelector('.ed-hint');

  const H = history(sheet.marks || []);
  let marks = H.get();
  let tool = 'pen', color = COLORS[0][0], widthK = 1, stamp = 'HH';
  let view = null, dpr = 1, draft = null, sel = -1, raf = 0, saveTimer = null;
  const bw = baseWidth(sheet.w, sheet.h), bt = baseText(sheet.w, sheet.h);

  function size() {
    dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const r = wrap.getBoundingClientRect();
    canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
    canvas.style.width = r.width + 'px'; canvas.style.height = r.height + 'px';
    if (!view) view = fitView(sheet.w, sheet.h, r.width, r.height);
    paint();
  }
  function paint() {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#5b6670'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.translate(view.x, view.y); ctx.scale(view.k, view.k);
      ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 16 / view.k;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, sheet.w, sheet.h); ctx.shadowBlur = 0;
      ctx.drawImage(base, 0, 0, sheet.w, sheet.h);
      drawAll(ctx, marks, sel);
      if (draft) drawMark(ctx, draft);
    });
  }
  function setMarks(next) { marks = H.set(next); changed(); }
  function changed() {
    paint(); buttons();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 700);
  }
  async function save() { clearTimeout(saveTimer); sheet.marks = marks; await putSheet(sheet).catch(() => toast('Could not save on this phone.')); }

  function buttons() {
    el.querySelector('[data-a="undo"]').disabled = !H.canUndo();
    el.querySelector('[data-a="redo"]').disabled = !H.canRedo();
    el.querySelector('.ed-title').textContent = sheet.title || 'Redline';
    el.querySelectorAll('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === tool)));
    const st = el.querySelector('[data-tool="stamp"] span'); st.textContent = tool === 'stamp' ? short(stamp) : 'Stamp';
    const opts = el.querySelector('.ed-opts');
    const showWidth = ['pen', 'line', 'arrow', 'cloud', 'box', 'hi', 'text', 'stamp'].includes(tool);
    opts.innerHTML = COLORS.map(([c, n]) => '<button class="ed-color" data-color="' + c + '" style="--c:' + c + '" aria-label="' + n + '" aria-pressed="' + (c === color) + '"></button>').join('') +
      (showWidth ? '<span class="ed-sep"></span>' + WIDTHS.map(([n, k]) => '<button class="ed-w" data-w="' + k + '" aria-label="' + n + '" aria-pressed="' + (k === widthK) + '"><i style="height:' + Math.round(3 + k * 4) + 'px"></i></button>').join('') : '') +
      (tool === 'stamp' ? '<button class="ed-chip" data-a="stamps">' + esc(short(stamp)) + ' ▾</button>' : '');
  }
  const short = (s) => (s.length > 14 ? s.slice(0, 13) + '…' : s);
  function say(t) { hint.textContent = t; hint.hidden = !t; }
  function sayTool() {
    say({ pen: 'Draw with one finger. Two fingers move and zoom.', line: 'Drag to draw a straight line. It snaps level and square.', arrow: 'Drag from the note to the thing it points at.', cloud: 'Drag across what changed to cloud it.', box: 'Drag to draw a box.', hi: 'Drag to highlight.', text: 'Tap where the words go.', stamp: 'Tap the sheet to place ' + stamp + '. Tap again for another.', move: 'Drag a mark to move it.', erase: 'Tap or rub a mark to remove it.', hand: 'Drag to move around the sheet.' }[tool] || '');
    clearTimeout(sayTool.t); sayTool.t = setTimeout(() => say(''), 3500);
  }

  // ---------- touch ----------
  const pts = new Map();
  let gesture = null; // {mode: 'pinch'|'tool'|'pan', ...}
  const local = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const tol = () => 18 / view.k;

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture?.(e.pointerId);
    pts.set(e.pointerId, local(e));
    if (pts.size === 2) { // second finger: zoom and move, drop whatever the first finger started
      draft = null; sel = -1;
      const [a, b] = [...pts.values()];
      gesture = { mode: 'pinch', v: { ...view }, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], d: Math.hypot(a[0] - b[0], a[1] - b[1]) };
      paint(); return;
    }
    if (pts.size > 2) return;
    const s = local(e), p = toSheet(view, s[0], s[1]);
    const w = bw * widthK;
    if (tool === 'hand') gesture = { mode: 'pan', s, v: { ...view } };
    else if (tool === 'pen' || tool === 'hi') { draft = { t: tool, c: tool === 'hi' ? '#ffd400' : color, w: tool === 'hi' ? w * 6 : w, pts: [p] }; gesture = { mode: 'tool' }; }
    else if (['line', 'arrow', 'cloud', 'box'].includes(tool)) { draft = { t: tool, c: color, w, a: p, b: p }; gesture = { mode: 'tool' }; }
    else if (tool === 'move') { const i = hit(marks, p, tol()); if (i >= 0) { sel = i; gesture = { mode: 'move', i, p, orig: marks[i] }; } else gesture = { mode: 'pan', s, v: { ...view } }; }
    else if (tool === 'erase') { gesture = { mode: 'erase', removed: false }; eraseAt(p); }
    else gesture = { mode: 'tap', s, p }; // text, stamp: act on release if the finger did not move
    paint();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, local(e));
    if (!gesture) return;
    if (gesture.mode === 'pinch' && pts.size >= 2) {
      const [a, b] = [...pts.values()];
      view = pinchView(gesture.v, gesture.m, gesture.d, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], Math.hypot(a[0] - b[0], a[1] - b[1]));
      paint(); return;
    }
    const s = local(e), p = toSheet(view, s[0], s[1]);
    if (gesture.mode === 'pan') { view = { ...gesture.v, x: gesture.v.x + s[0] - gesture.s[0], y: gesture.v.y + s[1] - gesture.s[1] }; paint(); }
    else if (gesture.mode === 'tool' && draft) { if (draft.pts) draft.pts.push(p); else draft.b = draft.t === 'line' || draft.t === 'arrow' ? snapAngle(draft.a, p) : p; paint(); }
    else if (gesture.mode === 'move') { const next = marks.slice(); next[gesture.i] = moved(gesture.orig, p[0] - gesture.p[0], p[1] - gesture.p[1]); marks = next; paint(); }
    else if (gesture.mode === 'erase') eraseAt(p);
    else if (gesture.mode === 'tap' && Math.hypot(s[0] - gesture.s[0], s[1] - gesture.s[1]) > 12) gesture = { mode: 'pan', s: gesture.s, v: { ...view } };
  });
  const up = async (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    const g = gesture;
    if (g?.mode === 'pinch') { if (pts.size === 0) gesture = null; return; }
    gesture = null;
    if (!g) return;
    if (g.mode === 'tool' && draft) {
      const d = draft; draft = null;
      if (d.pts) { d.pts = simplify(d.pts, 1.2 / view.k); setMarks([...marks, d]); }
      else if (Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]) * view.k > 8) setMarks([...marks, d]);
      else paint();
    } else if (g.mode === 'move') {
      const now = marks; marks = H.get(); sel = -1; setMarks(now);
    } else if (g.mode === 'erase') {
      if (g.removed) { const now = marks; marks = H.get(); setMarks(now); }
    } else if (g.mode === 'tap') {
      if (tool === 'stamp') setMarks([...marks, { t: 'stamp', c: color, size: Math.round(bt * widthK), at: g.p, s: stamp }]);
      else if (tool === 'text') {
        const v = await form('Add words', [{ id: 's', label: 'Words', type: 'textarea', required: true, placeholder: 'e.g. Moved 6 ft east for gas' }], { submit: 'Place' });
        if (v) setMarks([...marks, { t: 'text', c: color, size: Math.round(bt * widthK), at: g.p, s: v.s }]);
      }
    }
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', (e) => { pts.delete(e.pointerId); draft = null; gesture = null; marks = H.get(); sel = -1; paint(); });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); const s = local(e); view = pinchView(view, s, 100, s, 100 * (e.deltaY < 0 ? 1.15 : 1 / 1.15)); paint(); }, { passive: false });

  function eraseAt(p) {
    const i = hit(marks, p, tol());
    if (i < 0) return;
    marks = marks.filter((_, k) => k !== i);
    gesture.removed = true;
    paint();
  }

  async function pickStamp() {
    const list = [...stamps, ...STAMPS];
    const acts = list.map((s) => ({ label: s, icon: '▭', hot: s === stamp, run: () => { stamp = s; tool = 'stamp'; buttons(); sayTool(); } }));
    acts.unshift(
      { label: 'Depth…', icon: '↧', hot: true, run: async () => { const v = await form('Depth stamp', [{ id: 'ft', label: 'Feet', type: 'number', required: true }, { id: 'in', label: 'Inches', type: 'number', value: '0' }], { submit: 'Use' }); if (v) { stamp = 'D ' + Number(v.ft) + "'" + (Number(v.in) ? ' ' + Number(v.in) + '"' : ''); tool = 'stamp'; buttons(); sayTool(); } } },
      { label: 'Today ' + new Date().toLocaleDateString(undefined, { month: 'numeric', day: 'numeric', year: '2-digit' }), icon: '📅', run: () => { stamp = new Date().toLocaleDateString(undefined, { month: 'numeric', day: 'numeric', year: '2-digit' }); tool = 'stamp'; buttons(); sayTool(); } },
      { label: 'Type my own…', icon: '✎', run: async () => { const v = await form('Your stamp', [{ id: 's', label: 'Stamp words', required: true, placeholder: 'e.g. 2-2" HDPE' }], { submit: 'Use' }); if (v) { stamp = v.s.toUpperCase(); tool = 'stamp'; buttons(); sayTool(); } } },
    );
    actionSheet('Pick a stamp, then tap the sheet', acts);
  }

  // ---------- buttons ----------
  el.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-tool]');
    if (t) {
      const was = tool; tool = t.dataset.tool; sel = -1;
      buttons(); paint();
      if (tool === 'stamp' && (was === 'stamp' || !pickStamp.used)) { pickStamp.used = true; pickStamp(); } else sayTool();
      return;
    }
    const c = e.target.closest('[data-color]'); if (c) { color = c.dataset.color; buttons(); return; }
    const w = e.target.closest('[data-w]'); if (w) { widthK = Number(w.dataset.w); buttons(); return; }
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'undo') { const m = H.undo(); if (m) { marks = m; changed(); } }
    else if (a === 'redo') { const m = H.redo(); if (m) { marks = m; changed(); } }
    else if (a === 'fit') { const r = wrap.getBoundingClientRect(); view = fitView(sheet.w, sheet.h, r.width, r.height); paint(); }
    else if (a === 'stamps') pickStamp();
    else if (a === 'rename') { const v = await form('Sheet name', [{ id: 'title', label: 'Name', value: sheet.title || '', required: true }]); if (v) { sheet.title = v.title; buttons(); save(); } }
    else if (a === 'share') shareSheet();
    else if (a === 'close') close();
  });

  function composite(maxSide = 3600) {
    const k = Math.min(1, maxSide / Math.max(sheet.w, sheet.h));
    const foot = footer ? Math.round(Math.max(36, sheet.h * k * 0.035)) : 0;
    const c = document.createElement('canvas');
    c.width = Math.round(sheet.w * k); c.height = Math.round(sheet.h * k) + foot;
    const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    x.save(); x.scale(k, k); x.drawImage(base, 0, 0, sheet.w, sheet.h); drawAll(x, marks); x.restore();
    if (foot) {
      x.fillStyle = '#d81b1b'; x.fillRect(0, c.height - foot, c.width, foot);
      x.fillStyle = '#fff'; x.font = '700 ' + Math.round(foot * 0.5) + 'px "Roboto Condensed", Arial, sans-serif'; x.textBaseline = 'middle';
      x.fillText(footer.replace('{title}', sheet.title || 'Redline'), foot * 0.4, c.height - foot / 2);
    }
    return c;
  }

  async function shareSheet() {
    await save();
    const name = safeName(sheet.title) + '_' + dayOf(new Date());
    const asPdf = async (how) => { toast('Making the PDF…'); const c = composite(); const jpeg = dataUrlBytes(c.toDataURL('image/jpeg', 0.9)); const pdf = imagesToPdf([{ jpeg, w: c.width, h: c.height }], { title: sheet.title || 'Redline' }); await deliver(pdf, name + '.pdf', 'application/pdf', how); };
    const asPic = async (how) => { const c = composite(); await deliver(dataUrlBytes(c.toDataURL('image/jpeg', 0.9)), name + '.jpg', 'image/jpeg', how); };
    const native = !!window.BoreLabNative;
    actionSheet('Send this redline', [
      { label: 'PDF', icon: 'P', hot: true, run: () => asPdf('share') },
      { label: 'Picture', icon: '▣', run: () => asPic('share') },
      ...(native ? [{ label: 'Save PDF to phone', icon: '↓', run: () => asPdf('save') }] : []),
      { label: 'Clear all marks', icon: '✕', run: async () => { if (marks.length && await confirmSheet('Clear every mark?', 'The plan stays. Undo brings the marks back.', 'Clear', true)) setMarks([]); } },
    ]);
  }

  async function close() {
    if (!open) return;
    open = null;
    window.removeEventListener('resize', size);
    sheet.marks = marks;
    try { sheet.thumb = await thumbOf(composite(900).toDataURL('image/jpeg', 0.8)); } catch (_) { /* keep the old preview */ }
    await save();
    el.remove();
    onClose(sheet);
  }

  open = { close };
  window.addEventListener('resize', size);
  buttons();
  requestAnimationFrame(() => { size(); sayTool(); });
}
