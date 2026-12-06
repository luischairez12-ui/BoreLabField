// Redline marks and the geometry behind the editor. Pure functions, tested in Node.
// All points are in sheet pixels (the size of the plan image), so marks stay put at any zoom.
//
// Mark kinds:
//   pen     { t, c, w, pts: [[x,y]...] }            freehand
//   hi      { t, c, w, pts }                        highlighter (wide, see-through)
//   line    { t, c, w, a: [x,y], b: [x,y] }         straight line
//   arrow   { t, c, w, a, b }                       line with an arrow head at b
//   cloud   { t, c, w, a, b }                       revision cloud around the box a-b
//   box     { t, c, w, a, b }                       plain rectangle
//   text    { t, c, size, at: [x,y], s }            words
//   stamp   { t, c, size, at, s }                   words in a box (HH, BOX, depth...)

export const COLORS = [['#d81b1b', 'Red'], ['#1e63c4', 'Blue'], ['#1f8a3d', 'Green'], ['#111111', 'Black']];
export const WIDTHS = [['thin', 0.6], ['medium', 1], ['thick', 1.8]];

/** Quick stamps every HDD redline uses. */
export const STAMPS = ['HH', 'BOX', 'PED', 'TIE-IN', 'COUPLING', 'VAULT', 'NOT INSTALLED', 'RELOCATED', 'AS BUILT', 'DELETE', 'ADD', 'FIELD CHANGE', 'ROCK', 'BORE', 'TRENCH', 'CONDUIT ONLY'];

/** Base line width in sheet pixels for a sheet of this size (about 1/450 of the long side). */
export const baseWidth = (w, h) => Math.max(2, Math.round(Math.max(w, h) / 450));
/** Base text size in sheet pixels. */
export const baseText = (w, h) => Math.max(14, Math.round(Math.max(w, h) / 70));

const dist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
function segDist(p, a, b) {
  const l2 = dist2(a, b);
  if (!l2) return Math.sqrt(dist2(p, a));
  let t = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.sqrt(dist2(p, [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]));
}

/** Rough box of a text mark: width from character count. */
export function textBox(m) {
  const size = m.size || 20, lines = String(m.s || '').split('\n');
  const w = Math.max(...lines.map((l) => l.length)) * size * 0.62 + (m.t === 'stamp' ? size * 0.8 : 0);
  const h = lines.length * size * 1.2 + (m.t === 'stamp' ? size * 0.5 : 0);
  return { x: m.at[0], y: m.at[1] - size, w, h };
}

/** Box around any mark: {x, y, w, h}. */
export function bounds(m) {
  if (m.t === 'text' || m.t === 'stamp') return textBox(m);
  const pts = m.pts || [m.a, m.b];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** How far point p is from a mark (0 when inside a box-like mark). */
export function distanceTo(m, p) {
  if (m.t === 'text' || m.t === 'stamp' || m.t === 'cloud' || m.t === 'box') {
    const b = bounds(m);
    const dx = Math.max(b.x - p[0], 0, p[0] - (b.x + b.w)), dy = Math.max(b.y - p[1], 0, p[1] - (b.y + b.h));
    if (m.t === 'text' || m.t === 'stamp') return Math.hypot(dx, dy);
    // clouds and boxes: near the outline, or inside
    return Math.hypot(dx, dy);
  }
  if (m.pts) {
    if (m.pts.length === 1) return Math.sqrt(dist2(p, m.pts[0]));
    let best = Infinity;
    for (let i = 1; i < m.pts.length; i++) best = Math.min(best, segDist(p, m.pts[i - 1], m.pts[i]));
    return best;
  }
  return segDist(p, m.a, m.b);
}

/** Index of the top-most mark within `tol` sheet pixels of p, or -1. */
export function hit(marks, p, tol) {
  for (let i = marks.length - 1; i >= 0; i--) if (distanceTo(marks[i], p) <= tol + (marks[i].w || 0) / 2) return i;
  return -1;
}

/** A copy of a mark moved by dx, dy. */
export function moved(m, dx, dy) {
  const mv = ([x, y]) => [x + dx, y + dy];
  const out = { ...m };
  if (m.pts) out.pts = m.pts.map(mv);
  if (m.a) out.a = mv(m.a);
  if (m.b) out.b = mv(m.b);
  if (m.at) out.at = mv(m.at);
  return out;
}

/** Drops points closer than `min` to the last kept one, so long pen strokes stay small. */
export function simplify(pts, min = 1.5) {
  if (pts.length < 3) return pts;
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) if (dist2(pts[i], out[out.length - 1]) >= min * min) out.push(pts[i]);
  out.push(pts[pts.length - 1]);
  return out.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
}

/** A straight line snapped to the nearest 15 degrees when within 4 degrees of it (level, plumb, 45s). */
export function snapAngle(a, b, within = 4) {
  const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
  if (!len) return b;
  const ang = Math.atan2(dy, dx), step = Math.PI / 12, near = Math.round(ang / step) * step;
  if (Math.abs(ang - near) > (within * Math.PI) / 180) return b;
  return [a[0] + Math.cos(near) * len, a[1] + Math.sin(near) * len];
}

/** Arc bumps for a revision cloud around the box a-b: [{cx, cy, r, start, end}]. */
export function cloudArcs(a, b, bump) {
  const x0 = Math.min(a[0], b[0]), y0 = Math.min(a[1], b[1]), x1 = Math.max(a[0], b[0]), y1 = Math.max(a[1], b[1]);
  const arcs = [];
  const side = (ax, ay, bx, by, outAng) => {
    const len = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.round(len / (bump * 2)));
    const r = len / n / 2;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      arcs.push({ cx: ax + (bx - ax) * t, cy: ay + (by - ay) * t, r, start: outAng - Math.PI / 2, end: outAng + Math.PI / 2 });
    }
  };
  side(x0, y0, x1, y0, -Math.PI / 2); // top, bumps up
  side(x1, y0, x1, y1, 0); // right
  side(x1, y1, x0, y1, Math.PI / 2); // bottom
  side(x0, y1, x0, y0, Math.PI); // left
  return arcs;
}

/** The view transform that fits a w x h sheet inside a vw x vh screen with a margin. */
export function fitView(w, h, vw, vh, margin = 12) {
  const k = Math.min((vw - margin * 2) / w, (vh - margin * 2) / h);
  return { k, x: (vw - w * k) / 2, y: (vh - h * k) / 2 };
}
/** Screen point to sheet point. */
export const toSheet = (v, sx, sy) => [(sx - v.x) / v.k, (sy - v.y) / v.k];

/** Pinch: new view so the sheet point under the old midpoint stays under the new one. */
export function pinchView(v, m0, d0, m1, d1, kMin = 0.05, kMax = 12) {
  const k = Math.min(kMax, Math.max(kMin, v.k * (d1 / (d0 || 1))));
  const p = toSheet(v, m0[0], m0[1]);
  return { k, x: m1[0] - p[0] * k, y: m1[1] - p[1] * k };
}

/** Undo / redo history of whole mark lists. */
export function history(initial = []) {
  let past = [], future = [], cur = initial;
  return {
    get: () => cur,
    set(next) { past.push(cur); if (past.length > 200) past.shift(); future = []; cur = next; return cur; },
    undo() { if (!past.length) return null; future.push(cur); cur = past.pop(); return cur; },
    redo() { if (!future.length) return null; past.push(cur); cur = future.pop(); return cur; },
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
  };
}
