// Draws redline marks on a canvas. The canvas transform maps sheet pixels to the screen (or 1:1 when exporting).

import { cloudArcs } from './model.js';

const FONT = '700 {s}px "Roboto Condensed", "Arial Narrow", Arial, sans-serif';

export function drawMark(ctx, m, { selected = false } = {}) {
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.strokeStyle = m.c; ctx.fillStyle = m.c; ctx.lineWidth = m.w || 3;
  if (selected) { ctx.shadowColor = 'rgba(255,140,0,.9)'; ctx.shadowBlur = 12; }
  switch (m.t) {
    case 'pen': case 'hi': {
      if (m.t === 'hi') { ctx.globalAlpha = 0.35; ctx.lineCap = 'butt'; }
      const p = m.pts;
      ctx.beginPath(); ctx.moveTo(p[0][0], p[0][1]);
      if (p.length === 1) ctx.lineTo(p[0][0] + 0.1, p[0][1]);
      for (let i = 1; i < p.length - 1; i++) { const mx = (p[i][0] + p[i + 1][0]) / 2, my = (p[i][1] + p[i + 1][1]) / 2; ctx.quadraticCurveTo(p[i][0], p[i][1], mx, my); }
      if (p.length > 1) ctx.lineTo(p[p.length - 1][0], p[p.length - 1][1]);
      ctx.stroke();
      break;
    }
    case 'line': case 'arrow': {
      ctx.beginPath(); ctx.moveTo(m.a[0], m.a[1]); ctx.lineTo(m.b[0], m.b[1]); ctx.stroke();
      if (m.t === 'arrow') {
        const ang = Math.atan2(m.b[1] - m.a[1], m.b[0] - m.a[0]), L = Math.max(14, m.w * 5);
        ctx.beginPath(); ctx.moveTo(m.b[0], m.b[1]);
        ctx.lineTo(m.b[0] - L * Math.cos(ang - 0.45), m.b[1] - L * Math.sin(ang - 0.45));
        ctx.lineTo(m.b[0] - L * Math.cos(ang + 0.45), m.b[1] - L * Math.sin(ang + 0.45));
        ctx.closePath(); ctx.fill();
      }
      break;
    }
    case 'box': {
      ctx.strokeRect(Math.min(m.a[0], m.b[0]), Math.min(m.a[1], m.b[1]), Math.abs(m.b[0] - m.a[0]), Math.abs(m.b[1] - m.a[1]));
      break;
    }
    case 'cloud': {
      const bump = Math.max(10, m.w * 6);
      ctx.beginPath();
      for (const a of cloudArcs(m.a, m.b, bump)) { ctx.moveTo(a.cx + a.r * Math.cos(a.start), a.cy + a.r * Math.sin(a.start)); ctx.arc(a.cx, a.cy, a.r, a.start, a.end); }
      ctx.stroke();
      break;
    }
    case 'text': case 'stamp': {
      const size = m.size || 20;
      ctx.font = FONT.replace('{s}', size);
      ctx.textBaseline = 'alphabetic';
      const lines = String(m.s || '').split('\n');
      const w = Math.max(...lines.map((l) => ctx.measureText(l).width));
      if (m.t === 'stamp') {
        const pad = size * 0.35;
        ctx.fillStyle = 'rgba(255,255,255,.85)';
        ctx.fillRect(m.at[0] - pad, m.at[1] - size - pad * 0.4, w + pad * 2, lines.length * size * 1.2 + pad * 0.9);
        ctx.lineWidth = Math.max(2, size / 9);
        ctx.strokeRect(m.at[0] - pad, m.at[1] - size - pad * 0.4, w + pad * 2, lines.length * size * 1.2 + pad * 0.9);
        ctx.fillStyle = m.c;
      } else {
        // a light halo so words read over busy plan lines
        ctx.lineWidth = Math.max(3, size / 5); ctx.strokeStyle = 'rgba(255,255,255,.85)';
        lines.forEach((l, i) => ctx.strokeText(l, m.at[0], m.at[1] + i * size * 1.2));
      }
      lines.forEach((l, i) => ctx.fillText(l, m.at[0], m.at[1] + i * size * 1.2));
      break;
    }
    default: break;
  }
  ctx.restore();
}

export function drawAll(ctx, marks, sel = -1) { marks.forEach((m, i) => drawMark(ctx, m, { selected: i === sel })); }
