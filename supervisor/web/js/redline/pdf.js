// Builds a PDF from JPEG pictures, one picture per page. No library needed: a PDF that only holds
// images is a short text file around the JPEG bytes. Pure (Uint8Array in, Uint8Array out), tested in Node.

const enc = (s) => new TextEncoder().encode(s);

/**
 * pages: [{ jpeg: Uint8Array, w, h }] where w, h are the picture's pixel size.
 * The page is sized so the picture prints at `dpi` (150 by default), capped at 36 inches on its long side.
 */
export function imagesToPdf(pages, { dpi = 150, title = 'BoreLabs redline' } = {}) {
  const parts = [], offsets = [];
  let len = 0;
  const push = (x) => { const b = typeof x === 'string' ? enc(x) : x; parts.push(b); len += b.length; };
  const obj = (n, body) => { offsets[n] = len; push(n + ' 0 obj\n'); for (const b of [].concat(body)) push(b); push('\nendobj\n'); };
  push('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n');
  const n = pages.length, kids = [];
  // 1 catalog, 2 pages, 3 info, then per page: page, image, content
  const pageObj = (i) => 4 + i * 3;
  for (let i = 0; i < n; i++) kids.push(pageObj(i) + ' 0 R');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + n + ' >>');
  obj(3, '<< /Title (' + String(title).replace(/[()\\]/g, '\\$&').replace(/[^\x20-\x7e]/g, '') + ') /Producer (BoreLabs Supervisor) >>');
  pages.forEach((p, i) => {
    let pw = (p.w / dpi) * 72, ph = (p.h / dpi) * 72;
    const cap = 36 * 72, k = Math.min(1, cap / Math.max(pw, ph));
    pw = Math.round(pw * k * 100) / 100; ph = Math.round(ph * k * 100) / 100;
    const content = 'q ' + pw + ' 0 0 ' + ph + ' 0 0 cm /Im0 Do Q';
    obj(pageObj(i), '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pw + ' ' + ph + '] /Resources << /XObject << /Im0 ' + (pageObj(i) + 1) + ' 0 R >> >> /Contents ' + (pageObj(i) + 2) + ' 0 R >>');
    obj(pageObj(i) + 1, ['<< /Type /XObject /Subtype /Image /Width ' + p.w + ' /Height ' + p.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + p.jpeg.length + ' >>\nstream\n', p.jpeg, '\nendstream']);
    obj(pageObj(i) + 2, '<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream');
  });
  const count = 4 + n * 3;
  const xref = len;
  let x = 'xref\n0 ' + count + '\n0000000000 65535 f \n';
  for (let i = 1; i < count; i++) x += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  push(x + 'trailer\n<< /Size ' + count + ' /Root 1 0 R /Info 3 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
  const out = new Uint8Array(len);
  let o = 0;
  for (const b of parts) { out.set(b, o); o += b.length; }
  return out;
}
