// Opens a plan PDF on the phone (no internet) with Mozilla's PDF.js, and turns one page into a picture.

let lib = null;
async function pdfjs() {
  if (lib) return lib;
  lib = await import('../../vendor/pdfjs/pdf.min.mjs');
  lib.GlobalWorkerOptions.workerSrc = new URL('../../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
  return lib;
}

/** Opens a PDF from its bytes. Returns { pages, page(n, maxSide) -> {dataUrl, w, h}, thumb(n) }. */
export async function openPdf(bytes) {
  const p = await pdfjs();
  const doc = await p.getDocument({ data: bytes, isEvalSupported: false, disableFontFace: false }).promise;
  async function render(n, maxSide) {
    const page = await doc.getPage(n);
    const v1 = page.getViewport({ scale: 1 });
    const scale = maxSide / Math.max(v1.width, v1.height);
    const vp = page.getViewport({ scale });
    const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    page.cleanup();
    return c;
  }
  return {
    pages: doc.numPages,
    // 3000 px on the long side keeps small plan text readable when zoomed in, and the file reasonable.
    async page(n, maxSide = 3000) { const c = await render(n, maxSide); return { dataUrl: c.toDataURL('image/jpeg', 0.88), w: c.width, h: c.height }; },
    async thumb(n) { const c = await render(n, 260); return c.toDataURL('image/jpeg', 0.7); },
    close() { doc.destroy(); },
  };
}
